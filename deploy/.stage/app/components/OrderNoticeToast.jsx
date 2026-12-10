"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client-api";
import { startRealtime } from "@/lib/realtime";

// The website's copy of the delivery-time messages the app gets as push:
//   - "Order confirmed — delivery tomorrow morning at 7:00 am" (ordered after the cut-off)
//   - "Good morning! Your order arrives by 7:00 am" (the morning reminder)
//   - "Delivery time update" (the store's delivery time)
// Read from the same in-app notification feed, shown as a toast at the top
// right of whatever page the shopper is on, once each (remembered in this
// browser). Checked every minute while the tab is visible, and straight away
// when the shopper comes back to it.
// Order progress too: with the live connection (lib/realtime.js) these show
// the moment the store moves the order on.
const MORNING_EVENTS = ["AFTER_HOURS_ORDER", "MORNING_DELIVERY_REMINDER"];
const EVENTS = [
  ...MORNING_EVENTS,
  "DELIVERY_TIME_SET",
  "ORDER_CONFIRMED", "ORDER_ACCEPTED", "PACKING", "READY_FOR_PICKUP", "ASSIGNED_TO_DELIVERY", "PICKED_UP",
  "OUT_FOR_DELIVERY", "ARRIVED", "CANCELLED", "REJECTED", "REFUNDED", "ITEMS_DELAYED", "DELAYED_ITEMS_DELIVERED",
];
const RECENT_MS = 12 * 60 * 60 * 1000; // older messages are not shown as toasts
const SEEN_KEY = "commerce.web.orderNoticesSeen";

function loadSeen() {
  try {
    return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) || "[]"));
  } catch {
    return new Set();
  }
}

function saveSeen(seen) {
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify([...seen].slice(-60)));
  } catch {}
}

export default function OrderNoticeToast({ signedIn }) {
  const router = useRouter();
  const [toast, setToast] = useState(null);
  const timer = useRef(null);

  useEffect(() => {
    if (!signedIn) return undefined;
    let alive = true;

    async function check() {
      if (document.hidden) return schedule(60000);
      try {
        const { items = [] } = await api.get("/notifications", { limit: 10 }, { force: true });
        const seen = loadSeen();
        const fresh = items.filter((n) => {
          const id = n.id || n._id;
          const at = new Date(n.createdAt || 0).getTime();
          return EVENTS.includes(n.event) && id && !seen.has(id) && Date.now() - at < RECENT_MS;
        });
        // Every fresh one is marked as seen; the newest is the one shown.
        if (fresh.length && alive) {
          fresh.forEach((n) => seen.add(n.id || n._id));
          saveSeen(seen);
          const n = fresh[0];
          const orderId = n.order || (String(n.deeplink || "").startsWith("order:") ? n.deeplink.slice(6) : "");
          // That order's own page already announces its status changes.
          const ownPage = window.location.pathname === `/orders/${orderId}`;
          if (ownPage && !MORNING_EVENTS.includes(n.event) && n.event !== "DELIVERY_TIME_SET") return schedule(60000);
          setToast({ key: n.id || n._id, event: n.event, title: n.title, body: n.body, orderId });
        }
      } catch {
        // Offline or signed out: try again later.
      }
      schedule(60000);
    }

    function schedule(ms) {
      clearTimeout(timer.current);
      if (alive) timer.current = setTimeout(check, ms);
    }

    const onVisible = () => { if (!document.hidden) check(); };
    document.addEventListener("visibilitychange", onVisible);
    // Placing an order fires the message within a second or two; look again shortly after.
    const onPlaced = () => setTimeout(check, 4000);
    window.addEventListener("order:placed", onPlaced);
    // Live: a new message arrived over the connection — show it now.
    const stopLive = startRealtime();
    const onLive = () => check();
    window.addEventListener("hb:notification", onLive);
    check();
    return () => {
      alive = false;
      stopLive();
      window.removeEventListener("hb:notification", onLive);
      clearTimeout(timer.current);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("order:placed", onPlaced);
    };
  }, [signedIn]);

  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(null), 10000);
    return () => clearTimeout(t);
  }, [toast]);

  if (!toast) return null;
  const morning = MORNING_EVENTS.includes(toast.event);
  return (
    <div key={toast.key} className="placed-toast order-notice-toast" role="status">
      <i aria-hidden="true">
        {morning ? (
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 3v2M5.6 5.6l1.4 1.4M3 12h2M19 12h2M17 7l1.4-1.4" />
            <path d="M7 16a5 5 0 0 1 10 0" />
            <path d="M3 20h18" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
        )}
      </i>
      <div
        role={toast.orderId ? "link" : undefined}
        style={toast.orderId ? { cursor: "pointer" } : undefined}
        onClick={() => {
          if (!toast.orderId) return;
          setToast(null);
          router.push(`/orders/${toast.orderId}`);
        }}
      >
        <strong>{toast.title}</strong>
        {toast.body ? <span>{toast.body}</span> : null}
      </div>
      <button type="button" className="placed-toast-close" onClick={() => setToast(null)} aria-label="Close">×</button>
    </div>
  );
}
