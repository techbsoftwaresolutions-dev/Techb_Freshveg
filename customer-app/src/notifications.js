import { Platform } from "react-native";
import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { api } from "./api/client";

// Push notifications for the customer app: "Out for delivery", "Delivered",
// new offers… reach the phone even when the app is closed. The server sends
// them through Expo (backend notifications/channels.js) to the token this
// file registers after sign-in.
//
// Android needs the app built with Firebase (google-services.json, see
// app.config.js); without it no token can be made and this quietly does
// nothing.

// Shown even while the app is open (the live connection also refreshes the screen).
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

// The server picks one of these per message (channels.js → androidChannel).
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

let registered = false;

export async function registerForPushNotifications() {
  if (registered) return { status: "registered" };
  if (!["android", "ios"].includes(Platform.OS) || !Device.isDevice) return { status: "unsupported" };

  await createChannels();

  let { status } = await Notifications.getPermissionsAsync();
  if (status !== "granted") ({ status } = await Notifications.requestPermissionsAsync());
  if (status !== "granted") return { status: "permission-denied" };

  const projectId = Constants.easConfig?.projectId || Constants.expoConfig?.extra?.eas?.projectId;
  if (!projectId) return { status: "no-project" };

  const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
  await api.post("/notifications/devices", { token, platform: Platform.OS });
  registered = true;
  return { status: "registered" };
}

export function forgetRegistration() {
  registered = false;
}

// The order a notification is about, if any (tapping it opens that order).
export function orderIdOf(response) {
  const data = response?.notification?.request?.content?.data || {};
  const fromLink = String(data.deeplink || "").match(/order[:/]([a-f0-9]{24})/i)?.[1];
  const id = data.orderId || fromLink;
  return id && /^[a-f0-9]{24}$/i.test(String(id)) ? String(id) : null;
}

export { Notifications };
