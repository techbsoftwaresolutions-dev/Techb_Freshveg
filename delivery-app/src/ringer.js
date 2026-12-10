import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Notifications from "expo-notifications";

// Keeps ringing about an order until it is opened, while this app is running:
// a new order, or an order assigned to this partner, for ten minutes.
// It is a phone notification shown again and again (same one, so they never
// pile up), so it rings with the phone's own sound. With the app closed the
// server's push notifications take over.
//
//   startRinging(orderId, { title, body, data })   once: true → a single ring
//   stopRinging(orderId)                            its screen was opened
//   keepRinging() / setKeepRinging(on)              this phone's setting, on by default

const EVERY_MS = 5000;
const FOR_MS = 10 * 60 * 1000;
const CHANNEL = "delivery_assignments_v2";
const KEEP_KEY = "hb.keepRinging";

const active = new Map(); // orderId -> { identifier, timer, end }

export async function keepRinging() {
  return (await AsyncStorage.getItem(KEEP_KEY).catch(() => null)) !== "off";
}

export async function setKeepRinging(on) {
  if (!on) stopAllRinging();
  await AsyncStorage.setItem(KEEP_KEY, on ? "on" : "off").catch(() => {});
}

export async function startRinging(orderId, { title, body = "", data = {}, once = false }) {
  if (!["android", "ios"].includes(Platform.OS) || !orderId) return;
  const key = String(orderId);
  stopRinging(key);
  const entry = { identifier: `ring-${key}-${Date.now()}`, timer: null, end: null };
  active.set(key, entry);

  const keep = !once && (await keepRinging());
  if (active.get(key) !== entry) return; // opened meanwhile

  const ring = () =>
    Notifications.scheduleNotificationAsync({
      identifier: entry.identifier,
      content: { title, body, data: { ...data, orderId: key }, sound: "default" },
      trigger: Platform.OS === "android" ? { channelId: CHANNEL } : null,
    })
      // Opened while this one was being shown: take it down again.
      .then(() => active.get(key) !== entry && clear(entry))
      .catch(() => {}); // notifications not allowed on this phone
  ring();
  if (!keep) return;
  entry.timer = setInterval(ring, EVERY_MS);
  // Stops making noise; the last notification stays in the list.
  entry.end = setTimeout(() => clearInterval(entry.timer), FOR_MS);
}

function clear(entry) {
  clearInterval(entry.timer);
  clearTimeout(entry.end);
  Notifications.dismissNotificationAsync(entry.identifier).catch(() => {});
}

export function stopRinging(orderId) {
  const entry = active.get(String(orderId));
  if (!entry) return;
  active.delete(String(orderId));
  clear(entry);
}

export function stopAllRinging() {
  [...active.keys()].forEach(stopRinging);
}
