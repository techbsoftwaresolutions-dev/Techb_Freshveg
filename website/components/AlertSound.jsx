"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "./Providers";
import { KEEP_EVENTS, KEEP_MS, chimeRound, keepRinging, playAlertSound, soundOn, soundState, unlockSound } from "@/lib/alert-sound";

// Rings a short chime when an order update or offer arrives while the site is
// open — from the live connection (lib/realtime.js → "hb:notification") or a
// push notification (public/sw.js tells open pages). Turned on/off in
// Account → Notifications.
//
// News about an order (packed, out for delivery…) keeps chiming until that
// order's page is opened, for a minute at most.
//
// Browsers mute a page until it is clicked. On an order's tracking page,
// where the shopper is waiting for news, a small "Turn on sound" button shows
// while it is muted; anywhere else the first click quietly unlocks it.
export default function AlertSound() {
  const { user } = useAuth();
  const pathname = usePathname() || "/";
  const [locked, setLocked] = useState(false);
  const [enabled, setEnabled] = useState(true);
  const [ringing, setRinging] = useState(null); // { order, title }
  const pathRef = useRef(pathname);
  pathRef.current = pathname;

  useEffect(() => {
    if (!user) return undefined;
    const update = () => {
      setLocked(soundState() !== "ready");
      setEnabled(soundOn());
      if (!soundOn() || !keepRinging()) setRinging(null);
    };
    unlockSound().then(update);
    const t = setTimeout(update, 600);
    const unlock = () => unlockSound().then(update);
    const onNote = (e) => {
      const n = e.detail || {};
      const keep = n.order && KEEP_EVENTS.includes(n.event) && soundOn() && keepRinging();
      if (keep && pathRef.current !== `/orders/${n.order}`) setRinging({ order: n.order, title: n.title });
      else playAlertSound();
    };
    const onWorker = (e) => {
      if (e.data?.type === "hb:push") playAlertSound({ force: Boolean(e.data.test) });
    };
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    window.addEventListener("hb:notification", onNote);
    window.addEventListener("hb:sound-state", update);
    navigator.serviceWorker?.addEventListener("message", onWorker);
    return () => {
      clearTimeout(t);
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
      window.removeEventListener("hb:notification", onNote);
      window.removeEventListener("hb:sound-state", update);
      navigator.serviceWorker?.removeEventListener("message", onWorker);
    };
  }, [user]);

  // That order is open now: quiet.
  useEffect(() => {
    if (ringing && pathname === `/orders/${ringing.order}`) setRinging(null);
  }, [ringing, pathname]);

  useEffect(() => {
    if (!ringing) return undefined;
    chimeRound();
    const timer = setInterval(chimeRound, 2500);
    const end = setTimeout(() => setRinging(null), KEEP_MS);
    return () => {
      clearInterval(timer);
      clearTimeout(end);
    };
  }, [ringing]);

  if (user && ringing) {
    return (
      <Link href={`/orders/${ringing.order}`} className="sound-unlock order-ringing" onClick={() => setRinging(null)}>
        <span aria-hidden="true">🔔</span>
        <span>
          <strong>{ringing.title || "Your order was updated"}</strong>
          <small>Tap to open your order and stop the sound</small>
        </span>
      </Link>
    );
  }

  const waiting = /^\/orders\/[^/]+/.test(pathname) || pathname.startsWith("/account/notifications");
  if (!user || !locked || !enabled || !waiting) return null;

  return (
    <button
      type="button"
      className="sound-unlock"
      onClick={() => unlockSound().then(() => playAlertSound({ force: true }))}
    >
      <span aria-hidden="true">🔇</span>
      <span>
        <strong>Order sound is paused</strong>
        <small>Tap to hear a chime when your order is updated</small>
      </span>
    </button>
  );
}
