"use client";

// Browser notifications for the shop website (order updates and offers),
// shared by the "Get order updates" card and Account → Notifications so both
// always agree. Mirrors the admin's lib/push.js.
//
//   pushState()     → "on" | "off" | "blocked" | "ios" | "unsupported" | "unavailable"
//   enablePush()    → asks the browser, subscribes, tells the server
//   disablePush()   → stops notifications here (the server forgets this device)
//   sendTestPush()  → { sent }
//   myPushDevices() / removePushDevice(id, endpoint)
//
// Every change fires window "hb:push-state".

import { api } from "./client-api";

const toBytes = (b64) => {
  const raw = atob((b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

export const pushSupported = () =>
  typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

export const iosNeedsInstall = () =>
  typeof navigator !== "undefined" &&
  /iphone|ipad|ipod/i.test(navigator.userAgent) &&
  !(window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true);

// Notifications are on by default: the browser is asked as soon as it allows
// it. Only turning them off on this device stops that.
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
  const reg = (await navigator.serviceWorker.getRegistration("/")) || (await navigator.serviceWorker.register("/sw.js", { scope: "/" }));
  await navigator.serviceWorker.ready;
  return reg;
}

export async function pushState({ resync = false } = {}) {
  if (!pushSupported()) return iosNeedsInstall() ? "ios" : "unsupported";
  const { publicKey } = await api.get("/push/key", undefined, { force: true });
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
  const { publicKey } = await api.get("/push/key", undefined, { force: true });
  if (!publicKey) throw new Error("Notifications are not available right now");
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

export async function currentEndpoint() {
  if (!pushSupported()) return null;
  const reg = await navigator.serviceWorker.getRegistration("/");
  const sub = reg ? await reg.pushManager.getSubscription() : null;
  return sub?.endpoint || null;
}

export const sendTestPush = () => api.post("/push/test", {});
export const myPushDevices = () => api.get("/push/devices", undefined, { force: true }).then((d) => d.devices || []);

export async function removePushDevice(id, endpoint) {
  await api.del(`/push/devices/${id}`);
  if (endpoint && endpoint === (await currentEndpoint())) await disablePush();
  else changed("devices");
}
