import React, { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { createNavigationContainerRef, NavigationContainer } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { Ionicons } from "@expo/vector-icons";
import * as Notifications from "expo-notifications";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { onLive, startRealtime } from "../realtime";
import { startRinging, stopAllRinging, stopRinging } from "../ringer";
import { useAuth } from "../context/AuthContext";
import { colors, type } from "../theme";
import { Loading } from "../components/ui";

import SplashScreen from "../screens/SplashScreen";
import OnboardingScreen from "../screens/OnboardingScreen";
import LoginScreen from "../screens/LoginScreen";
import QueueScreen from "../screens/QueueScreen";
import DeliveryScreen from "../screens/DeliveryScreen";
import DeliveredScreen from "../screens/DeliveredScreen";
import DeliveredDetailScreen from "../screens/DeliveredDetailScreen";
import OrdersScreen from "../screens/OrdersScreen";
import ProfileScreen from "../screens/ProfileScreen";
import DeliveryNotificationsScreen from "../screens/DeliveryNotificationsScreen";

// Saved once the splash and intro pages have been seen on this phone.
const WELCOME_SEEN = "hb.delivery.welcomeSeen";

const Tabs = createBottomTabNavigator();
const Stack = createNativeStackNavigator();
const navigationRef = createNavigationContainerRef();
let pendingNotificationTarget = null;
let handledNotificationId = null;

function notificationTarget(response) {
  const data = response?.notification?.request?.content?.data || {};
  // "New order" alerts are for the whole team (one person often packs and
  // delivers): the order is not this rider's yet, so open the queue.
  if (data.event === "NEW_ORDER") return { name: "Tabs", params: { screen: "Queue" } };
  const deeplinkOrderId = /^delivery:(.+)$/.exec(String(data.deeplink || ""))?.[1];
  const orderId = data.orderId || deeplinkOrderId;
  return orderId
    ? { name: "Delivery", params: { orderId: String(orderId) } }
    : { name: "Notifications" };
}

// Still waiting for the store to open it.
const NEW_ORDER_STATUSES = ["ORDER_PLACED", "PAYMENT_CONFIRMED", "ORDER_CONFIRMED"];

// Rings until it is dealt with (ringer.js):
//   a new order       → until it is tapped here, or the store opens it
//   assigned to you   → until that delivery is opened
const newKey = (id) => `new-${id}`;
function AlertBridge() {
  useEffect(() => {
    startRealtime();
    const off = onLive((event, payload) => {
      if (event === "order:new") {
        startRinging(newKey(payload.id), {
          title: `🛒 New order ${payload.code}`,
          body: `${payload.customerName || "Customer"} — tap to open`,
          data: { event: "NEW_ORDER" },
        });
      } else if (event === "order:seen") stopRinging(newKey(payload.id));
      else if (event === "order:updated") {
        if (!NEW_ORDER_STATUSES.includes(payload.status)) stopRinging(newKey(payload.id));
      } else if (event === "notification" && payload.event === "ASSIGNED_TO_DELIVERY" && payload.order) {
        startRinging(payload.order, { title: payload.title, body: payload.body });
      }
    });
    return () => {
      off();
      stopAllRinging();
    };
  }, []);
  return null;
}

// [active, inactive] icon per tab.
const ICONS = {
  Queue: ["home", "home-outline"],
  Orders: ["clipboard", "clipboard-outline"],
  Profile: ["person", "person-outline"],
};

function MainTabs() {
  return (
    <Tabs.Navigator
      screenOptions={({ route }) => ({
        headerShown: route.name !== "Queue",
        tabBarIcon: ({ focused, color }) => (
          <Ionicons name={ICONS[route.name][focused ? 0 : 1]} size={24} color={color} />
        ),
        tabBarActiveTintColor: colors.primaryDark,
        tabBarInactiveTintColor: colors.textFaint,
        tabBarStyle: styles.tabBar,
        tabBarLabelStyle: styles.tabLabel,
        headerStyle: { backgroundColor: colors.surface },
        headerTitleStyle: type.h2,
        headerShadowVisible: false,
      })}
    >
      <Tabs.Screen name="Queue" component={QueueScreen} options={{ title: "Home" }} />
      <Tabs.Screen name="Orders" component={OrdersScreen} options={{ title: "Orders" }} />
      <Tabs.Screen name="Profile" component={ProfileScreen} options={{ title: "Profile" }} />
    </Tabs.Navigator>
  );
}

export default function RootNavigator() {
  const { signedIn, ready } = useAuth();
  // The animated splash, then the intro pages before the login: only the first
  // time the app is opened after it is installed. null while storage is read.
  const [firstOpen, setFirstOpen] = useState(null);
  const [splashDone, setSplashDone] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(WELCOME_SEEN)
      .then((seen) => setFirstOpen(!seen))
      .catch(() => setFirstOpen(false));
  }, []);

  const welcomeDone = useCallback(() => {
    setFirstOpen(false);
    AsyncStorage.setItem(WELCOME_SEEN, "1").catch(() => {});
  }, []);

  // Already signed in (an app update): no intro pages, the splash was enough.
  useEffect(() => {
    if (firstOpen && splashDone && signedIn) welcomeDone();
  }, [firstOpen, splashDone, signedIn, welcomeDone]);

  const openPendingNotification = useCallback(() => {
    if (!signedIn || !navigationRef.isReady() || !pendingNotificationTarget) return;

    const target = pendingNotificationTarget;
    pendingNotificationTarget = null;
    navigationRef.navigate(target.name, target.params);
    Notifications.clearLastNotificationResponseAsync().catch((error) => {
      console.warn("[notifications] Could not clear the opened notification:", error.message);
    });
  }, [signedIn]);

  const openNotification = useCallback((response) => {
    const request = response?.notification?.request;
    if (!request || request.identifier === handledNotificationId) return;
    handledNotificationId = request.identifier;

    const tapped = request.content?.data?.orderId;
    stopRinging(tapped);
    stopRinging(newKey(tapped));
    pendingNotificationTarget = notificationTarget(response);
    openPendingNotification();
  }, [openPendingNotification]);

  useEffect(() => {
    const subscription = Notifications.addNotificationResponseReceivedListener(openNotification);
    Notifications.getLastNotificationResponseAsync()
      .then((response) => {
        if (response) openNotification(response);
      })
      .catch((error) => {
        console.warn("[notifications] Could not read the last notification response:", error.message);
      });

    return () => subscription.remove();
  }, [openNotification]);

  useEffect(() => {
    openPendingNotification();
  }, [openPendingNotification]);

  // The splash leaves once it has played and the saved sign-in is loaded.
  if (firstOpen === null) return <Loading label="Starting up" />;
  if (firstOpen && !splashDone) return <SplashScreen ready={ready} onDone={() => setSplashDone(true)} />;
  if (!ready) return <Loading label="Starting up" />;
  // Moves on only when the rider taps the button on each page.
  if (firstOpen && !signedIn) return <OnboardingScreen onDone={welcomeDone} />;

  return (
    <NavigationContainer ref={navigationRef} onReady={openPendingNotification}>
      {signedIn ? <AlertBridge /> : null}
      <Stack.Navigator
        screenOptions={{
          headerStyle: { backgroundColor: colors.surface },
          headerTitleStyle: type.h2,
          headerShadowVisible: false,
          headerTintColor: colors.text,
          contentStyle: { backgroundColor: colors.bg },
        }}
      >
        {!signedIn ? (
          // A rider is either on shift or signed out; there is no guest mode,
          // so the whole app sits behind the login rather than gating screens.
          <Stack.Screen name="Login" component={LoginScreen} options={{ headerShown: false }} />
        ) : (
          <>
            <Stack.Screen name="Tabs" component={MainTabs} options={{ headerShown: false }} />
            <Stack.Screen name="Delivery" component={DeliveryScreen} options={{ title: "Delivery" }} />
            <Stack.Screen name="Notifications" component={DeliveryNotificationsScreen} options={{ title: "Notifications" }} />
            <Stack.Screen name="DeliveredDetail" component={DeliveredDetailScreen} options={{ title: "Delivery details" }} />
            <Stack.Screen
              name="Delivered"
              component={DeliveredScreen}
              // No going back to a run that is finished.
              options={{ headerShown: false, gestureEnabled: false }}
            />
          </>
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
}

const styles = StyleSheet.create({
  tabBar: {
    backgroundColor: colors.surface,
    borderTopColor: colors.border,
    height: 72,
    paddingBottom: 12,
    paddingTop: 8,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderTopWidth: 0,
    shadowColor: "#0A2A14",
    shadowOpacity: 0.12,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: -3 },
    elevation: 12,
  },
  tabLabel: { fontSize: 11.5, fontWeight: "700" },
});
