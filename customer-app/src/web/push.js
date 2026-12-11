import { Platform } from "react-native";
import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";

// Order updates and offers on the phone, even with the app closed. Needs the
// app built with Firebase (google-services.json, see app.config.js); without
// it this quietly does nothing.

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

// The server picks one of these per message (backend channels.js → androidChannel).
async function createChannels() {
  if (Platform.OS !== "android") return;
  await Notifications.setNotificationChannelAsync("orders", {
    name: "Order updates",
    description: "Packed, out for delivery, delivered",
    importance: Notifications.AndroidImportance.HIGH,
    sound: "default",
    vibrationPattern: [0, 250, 150, 250],
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
  });
  await Notifications.setNotificationChannelAsync("offers", {
    name: "Offers",
    description: "Deals and price drops",
    importance: Notifications.AndroidImportance.DEFAULT,
    sound: "default",
  });
}

// This phone's push address, or null when there isn't one.
export async function getPushToken() {
  try {
    if (!Device.isDevice) return null;
    await createChannels();
    let { status } = await Notifications.getPermissionsAsync();
    if (status !== "granted") ({ status } = await Notifications.requestPermissionsAsync());
    if (status !== "granted") return null;
    const projectId = Constants.easConfig?.projectId || Constants.expoConfig?.extra?.eas?.projectId;
    if (!projectId) return null;
    return (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  } catch (err) {
    if (__DEV__) console.warn("[push] not registered:", err.message);
    return null;
  }
}

// The page a notification is about.
function pathOf(response) {
  const data = response?.notification?.request?.content?.data || {};
  const id = data.orderId || String(data.deeplink || "").match(/order[:/]([a-f0-9]{24})/i)?.[1];
  return /^[a-f0-9]{24}$/i.test(String(id || "")) ? `/orders/${id}` : null;
}

// Calls open(path) for a tapped notification, including the one that started the app.
export function onNotificationTap(open) {
  const go = (response) => {
    const path = pathOf(response);
    if (path) open(path);
  };
  Notifications.getLastNotificationResponseAsync().then(go).catch(() => {});
  const sub = Notifications.addNotificationResponseReceivedListener(go);
  return () => sub.remove();
}
