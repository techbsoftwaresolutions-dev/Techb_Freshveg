// New-order alerts on this device (Web Push), shared by the top-bar bell and
// Settings → Notifications so both always agree.
//
//   pushState()      → "on" | "off" | "blocked" | "ios" | "unsupported" | "unavailable"
//   enablePush()     → asks the browser, subscribes, tells the server
//   disablePush()    → stops alerts here (server forgets this device)
//   sendTestPush()   → { sent } — a test notification to every device of yours
//   myPushDevices() / removePushDevice(id)
//
// Every change fires window "hb:push-state" so open screens update.

import { api } from "../api/client";

const toBytes = (b64) => {
  const raw = atob((b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

export const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

// iPhone/iPad Safari offers web notifications only to a site added to the Home Screen.
export const iosNeedsInstall = () =>
  /iphone|ipad|ipod/i.test(navigator.userAgent) &&
  !(window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true);

// Alerts are on by default: the browser is asked as soon as it allows it.
// Only turning them off on this device stops that.
const OFF_KEY = "hb.alerts.off";
export const alertsTurnedOff = () => {
  try {
    return localStorage.getItem(OFF_KEY) === "1";
  } catch {
    return false;
  }
};
const rememberOff = (off) => {
  try {
    if (off) localStorage.setItem(OFF_KEY, "1");
    else localStorage.removeItem(OFF_KEY);
  } catch {
    // ignore
  }
};

const changed = (state) => window.dispatchEvent(new CustomEvent("hb:push-state", { detail: state }));

async function registration() {
  return (await navigator.serviceWorker.getRegistration("/")) || navigator.serviceWorker.register("/sw.js");
}

// Where this device stands. Also re-sends an existing subscription, which
// keeps the server's copy fresh and moves it to whoever is signed in now.
export async function pushState({ resync = false } = {}) {
  if (!pushSupported()) return iosNeedsInstall() ? "ios" : "unsupported";
  const { publicKey } = await api.get("/push/key");
  if (!publicKey) return "unavailable";
  if (Notification.permission === "denied") return "blocked";
  const reg = await registration();
  const sub = await reg.pushManager.getSubscription();
  if (!sub || Notification.permission !== "granted") return "off";
  if (resync) {
    const reply = await api.post("/push/subscribe", { ...sub.toJSON(), resync: true }).catch(() => null);
    // Turned off from another device's list.
    if (reply?.off) return disablePush({ local: true });
  }
  return "on";
}

// The browser's push service can be slow to answer (10+ seconds the first time)
// or, on some networks, never answer: give up with a message instead of a
// button stuck on "Turning on…".
const inTime = (work, ms = 60000) => {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("The notification service did not answer. Check the internet connection and try again.")), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
};

export async function enablePush() {
  rememberOff(false);
  const { publicKey } = await api.get("/push/key");
  if (!publicKey) throw new Error("Alerts are not set up on the server");
  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    const state = permission === "denied" ? "blocked" : "off";
    changed(state);
    return state;
  }
  const reg = await registration();
  const sub =
    (await reg.pushManager.getSubscription()) ||
    (await inTime(reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(publicKey) })));
  await api.post("/push/subscribe", sub.toJSON());
  changed("on");
  return "on";
}

export async function disablePush({ local = false } = {}) {
  rememberOff(true);
  const reg = await registration();
  const sub = await reg.pushManager.getSubscription();
  if (sub) {
    if (!local) await api.post("/push/unsubscribe", { endpoint: sub.endpoint }).catch(() => {});
    await sub.unsubscribe().catch(() => {});
  }
  changed("off");
  return "off";
}

// This device's endpoint, to mark it in the device list.
export async function currentEndpoint() {
  if (!pushSupported()) return null;
  const reg = await navigator.serviceWorker.getRegistration("/");
  const sub = reg ? await reg.pushManager.getSubscription() : null;
  return sub?.endpoint || null;
}

export const sendTestPush = () => api.post("/push/test", {});
export const myPushDevices = () => api.get("/push/devices", undefined, { force: true }).then((d) => d.devices || []);

export async function removePushDevice(id, endpoint) {
  await api.delete(`/push/devices/${id}`);
  // Removing this very device: stop the browser's side too.
  if (endpoint && endpoint === (await currentEndpoint())) await disablePush();
  else changed("devices");
}
