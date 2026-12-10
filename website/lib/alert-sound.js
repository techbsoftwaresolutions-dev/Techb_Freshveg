"use client";

// The short chime the website plays when an order update or offer arrives
// while the site is open (the notification itself can only use the device's
// own sound). Made with Web Audio — nothing to download.
//
// Browsers keep a page silent until it is clicked; soundState() reports
// "locked" until then, and unlockSound() (from any click) opens it.

const KEY = "hb.web.alertSound";
const KEEP_KEY = "hb.web.keepRinging";

// Order news that keeps chiming until the order is opened (or for a minute).
// What happens right at checkout, delivery times and offers chime once.
export const KEEP_EVENTS = [
  "ORDER_ACCEPTED", "PICKING", "PACKING", "READY_FOR_PICKUP", "ASSIGNED_TO_DELIVERY", "PICKED_UP", "OUT_FOR_DELIVERY",
  "ARRIVED", "DELIVERED", "CANCELLED", "REJECTED", "REFUNDED", "ITEMS_DELAYED", "DELAYED_ITEMS_DELIVERED",
];
export const KEEP_MS = 60 * 1000;

export function keepRinging() {
  try {
    return localStorage.getItem(KEEP_KEY) !== "off";
  } catch {
    return true;
  }
}

export function setKeepRinging(on) {
  try {
    localStorage.setItem(KEEP_KEY, on ? "on" : "off");
  } catch {
    // ignore
  }
  window.dispatchEvent(new CustomEvent("hb:sound-state"));
}
let ctx = null;
let last = 0;

export function soundOn() {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
}

export function setSoundOn(on) {
  try {
    localStorage.setItem(KEY, on ? "on" : "off");
  } catch {
    // ignore
  }
  window.dispatchEvent(new CustomEvent("hb:sound-state"));
}

function context() {
  if (typeof window === "undefined") return null;
  if (!ctx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    ctx = new Ctx();
    ctx.addEventListener?.("statechange", () => window.dispatchEvent(new CustomEvent("hb:sound-state")));
  }
  return ctx;
}

export const soundState = () => (context()?.state === "running" ? "ready" : "locked");

export function unlockSound() {
  const c = context();
  return c ? c.resume().catch(() => {}) : Promise.resolve();
}

// A bright three-note "ding-ding-ding".
function ring(c) {
  const out = c.createGain();
  out.gain.value = 0.55;
  out.connect(c.destination);
  let t = c.currentTime + 0.02;
  for (const f of [784, 988, 1319]) {
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = "sine";
    osc.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.9, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
    osc.connect(g).connect(out);
    osc.start(t);
    osc.stop(t + 0.5);
    t += 0.14;
  }
}

// One round of a chime that keeps going: skipped, not queued, while muted.
export function chimeRound() {
  const c = context();
  if (!c) return;
  if (c.state === "running") ring(c);
  else c.resume().catch(() => {});
}

// One message can arrive twice (live connection + push), so rings within
// 4 s are merged. force: the test button / preview.
export function playAlertSound({ force = false } = {}) {
  if (!force && (!soundOn() || Date.now() - last < 4000)) return;
  last = Date.now();
  const c = context();
  if (!c) return;
  if (c.state !== "running") c.resume().then(() => ring(c)).catch(() => {});
  else ring(c);
}
