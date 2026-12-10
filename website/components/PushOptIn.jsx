"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useAuth } from "./Providers";
import { alertsTurnedOff, enablePush, pushState } from "@/lib/push";

// Notifications ("Out for delivery", "Delivered", new offers) are on by
// default for a signed-in shopper, even with the site closed. Sent by the
// server through Web Push; shown by public/sw.js.
//
// Browsers only let a site ask after a tap, so the first tap once signed in
// brings up the browser's own question. Turned off in Account → Notifications:
// never asked again. Question closed without an answer: asked again in a week.
const LATER_KEY = "hb.push.later";
const LATER_MS = 7 * 24 * 60 * 60 * 1000;
const NOT_ON = ["/login", "/checkout", "/account/notifications"];

function askedRecently() {
  try {
    return Date.now() - Number(localStorage.getItem(LATER_KEY) || 0) < LATER_MS;
  } catch {
    return false;
  }
}

function askLater() {
  try {
    localStorage.setItem(LATER_KEY, String(Date.now()));
  } catch {
    // ignore
  }
}

export default function PushOptIn() {
  const { user } = useAuth();
  const pathname = usePathname() || "/";
  const here = NOT_ON.some((p) => pathname.startsWith(p));

  useEffect(() => {
    if (!user || here || process.env.NODE_ENV !== "production") return undefined;
    let live = true;
    const turnOn = () => {
      window.removeEventListener("click", turnOn);
      enablePush()
        .then((state) => state === "on" || askLater())
        .catch(askLater);
    };
    (async () => {
      try {
        // Already on: re-registers quietly (keeps the server's copy fresh).
        const state = await pushState({ resync: true });
        if (!live || state !== "off" || alertsTurnedOff() || askedRecently()) return;
        if (Notification.permission === "granted") turnOn();
        else window.addEventListener("click", turnOn);
      } catch {
        // No notifications on this browser.
      }
    })();
    return () => {
      live = false;
      window.removeEventListener("click", turnOn);
    };
  }, [user, here]);

  return null;
}
