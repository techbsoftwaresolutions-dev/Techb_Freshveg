"use client";

import { useEffect, useState } from "react";

// One home for the browser's "install this app" prompt, shared by everything
// that offers to install (the phone install bar and the homepage app section).
//
// Chrome and Edge fire `beforeinstallprompt` once per page load, often before
// any component has mounted, so it is caught here at module load rather than
// in a component effect, and handed to whoever asks.
let deferred = null;
let installed = false;
const listeners = new Set();
const notify = () => listeners.forEach((listener) => listener());

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferred = event;
    notify();
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    installed = true;
    notify();
  });
}

// Inside the Hosur Basket phone app (customer-app), which shows this website.
export function inPhoneApp() {
  return typeof navigator !== "undefined" && /HosurBasketApp\//.test(navigator.userAgent || "");
}

// The phone app's version, e.g. "1.0.0"; "" on the website. The first builds
// report just "1.0", so missing parts are filled in with zeros.
export function phoneAppVersion() {
  const found = typeof navigator !== "undefined" && /HosurBasketApp\/(\d+(?:\.\d+)*)/.exec(navigator.userAgent || "");
  if (!found) return "";
  const parts = found[1].split(".");
  while (parts.length < 3) parts.push("0");
  return parts.join(".");
}

// Already running as the installed app (home-screen icon, or the phone app).
export function isStandalone() {
  if (typeof window === "undefined") return false;
  return inPhoneApp() || window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
}

// "ios" (Safari has no prompt — Share → Add to Home Screen), "android", or "desktop".
export function detectPlatform() {
  if (typeof navigator === "undefined") return "desktop";
  const ua = navigator.userAgent;
  if (/iphone|ipad|ipod/i.test(ua)) return "ios";
  if (/android/i.test(ua)) return "android";
  return "desktop";
}

// Asks "Do you want to install this app?  CANCEL / INSTALL" first (drawn by
// components/InstallProgress.jsx), then on INSTALL shows the browser's own
// install dialog. Resolves to "accepted", "dismissed", or "unavailable" when
// the browser has not offered one.
let pendingAsk = null;
export function promptInstall() {
  if (!deferred) return Promise.resolve("unavailable");
  if (pendingAsk) pendingAsk("dismissed");
  return new Promise((resolve) => {
    pendingAsk = resolve;
    window.dispatchEvent(new Event("hb:askinstall"));
  });
}

// The customer's answer to the "install this app?" question. Must be called
// straight from the INSTALL button's click, because the browser only shows
// its install dialog in answer to a tap.
export function answerInstall(yes) {
  const resolve = pendingAsk;
  pendingAsk = null;
  if (!resolve) return;
  if (!yes) {
    resolve("dismissed");
    return;
  }
  showBrowserPrompt().then(resolve);
}

async function showBrowserPrompt() {
  if (!deferred) return "unavailable";
  const event = deferred;
  // The event can be used once only.
  deferred = null;
  notify();
  event.prompt();
  const { outcome } = await event.userChoice.catch(() => ({ outcome: "dismissed" }));
  if (outcome === "accepted") {
    installed = true;
    // The install progress screen (components/InstallProgress.jsx) takes it from here.
    window.dispatchEvent(new Event("hb:installing"));
  }
  notify();
  return outcome;
}

// Re-renders when the prompt arrives or the app gets installed. Everything is
// false until mounted, so the server HTML and the first client render match.
export function useInstallPrompt() {
  const [mounted, setMounted] = useState(false);
  const [, rerender] = useState(0);

  useEffect(() => {
    setMounted(true);
    const listener = () => rerender((n) => n + 1);
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, []);

  return {
    mounted,
    canPrompt: mounted && Boolean(deferred),
    installed: mounted && (installed || isStandalone()),
  };
}

// The browser built into another app (WhatsApp, Instagram, Facebook, …).
// These can't install the app, and some can't open downloads or payment
// pages either, so the site asks to be opened in the phone's own browser.
// Returns the app's name, "this app" when it is some other in-app browser,
// or "" in a normal browser.
const IN_APP = [
  [/FBAN|FBAV|FB_IAB|FBIOS|FB4A/i, "Facebook"],
  [/Instagram/i, "Instagram"],
  [/WhatsApp/i, "WhatsApp"],
  [/Messenger|MessengerLite/i, "Messenger"],
  [/Snapchat/i, "Snapchat"],
  [/Telegram/i, "Telegram"],
  [/\bLine\//i, "LINE"],
  [/LinkedInApp/i, "LinkedIn"],
  [/Pinterest/i, "Pinterest"],
  [/Twitter|TwitterAndroid/i, "X (Twitter)"],
  [/ShareChat/i, "ShareChat"],
  [/\bGSA\//i, "the Google app"],
  [/MicroMessenger/i, "WeChat"],
];
export function inAppBrowser() {
  if (typeof navigator === "undefined" || inPhoneApp()) return "";
  const ua = navigator.userAgent || "";
  for (const [pattern, name] of IN_APP) if (pattern.test(ua)) return name;
  // Android WebView marks itself "; wv)"; an iPhone app's browser leaves
  // "Safari/" out of its user agent.
  if (/Android/i.test(ua) && /; wv\)/.test(ua)) return "this app";
  if (/iPhone|iPad|iPod/i.test(ua) && !/Safari\//i.test(ua) && !isStandalone()) return "this app";
  return "";
}

// Android: a link that asks the phone to open this page in Chrome.
export function openInChromeUrl(href = typeof location !== "undefined" ? location.href : "") {
  try {
    const url = new URL(href);
    return `intent://${url.host}${url.pathname}${url.search}${url.hash}#Intent;scheme=${url.protocol.replace(":", "")};package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(href)};end`;
  } catch {
    return href;
  }
}

// Browsers that can't install the app (or only sometimes). Chrome, Edge and
// Samsung Internet install it; on iPhone, Safari does. Returns the browser's
// name, or "" when installing should work here.
const NO_INSTALL = [
  [/Opera Mini|OPiOS|OPR\/|OPT\/|OPX\/|Opera/i, "Opera"],
  [/UCBrowser|UCWEB/i, "UC Browser"],
  [/MiuiBrowser|XiaoMi\/MiuiBrowser/i, "Mi Browser"],
  [/VivoBrowser/i, "Vivo Browser"],
  [/HeyTapBrowser|OppoBrowser/i, "the phone's browser"],
  [/YaBrowser/i, "Yandex Browser"],
  [/DuckDuckGo|Ddg\//i, "DuckDuckGo"],
  [/Firefox|FxiOS/i, "Firefox"],
  [/Puffin/i, "Puffin"],
];
export function noInstallBrowser() {
  if (typeof navigator === "undefined" || isStandalone()) return "";
  const ua = navigator.userAgent || "";
  for (const [pattern, name] of NO_INSTALL) if (pattern.test(ua)) return name;
  // Brave looks like Chrome but often has no install button.
  if (navigator.brave) return "Brave";
  // iPhone: only Safari (and Chrome on newer iOS) can add it to the home screen.
  if (/iPhone|iPad|iPod/i.test(ua) && /EdgiOS/i.test(ua)) return "Edge";
  return "";
}

// Why installing won't work in this browser, if it won't:
// { kind: "inapp" | "browser", name } or null.
export function installBlocker() {
  const app = inAppBrowser();
  if (app) return { kind: "inapp", name: app };
  const browser = noInstallBrowser();
  if (browser) return { kind: "browser", name: browser };
  return null;
}
