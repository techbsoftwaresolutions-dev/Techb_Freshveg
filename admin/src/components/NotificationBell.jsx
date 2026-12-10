import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { api } from "../api/client";
import { IconBell } from "./Icons";
import { rupees } from "./ui";
import { DEFAULT_ALERT, alertConfig, playAlert } from "../lib/alertSounds";

// The top-bar bell: watches for new orders and support tickets while the admin
// is signed in (checks every 20 seconds, on any page), plays a chime when
// something new arrives, and lists what is waiting.
//
// Browsers only allow sound after the person has interacted with the page, so
// the audio is "unlocked" by the first click or key press anywhere.

const POLL_MS = 20000;
const MORNING_POLL_MS = 5 * 60 * 1000;
const SOUND_KEY = "hb.notificationSound";
// Remembers (per day) that the morning-run reminder already rang in this browser.
const MORNING_RANG_KEY = "hb.morningRunRang";

const clock = (date) =>
  new Date(date).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }).toLowerCase();
const dayKey = (date) => new Date(date).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

// Web Push: lets the server alert this device about a new order even when the page is
// closed or the laptop/phone is locked. Needs a click to ask permission.
const b64ToBytes = (b64) => {
  const raw = atob((b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};
const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

function loadSoundPref() {
  try {
    return window.localStorage.getItem(SOUND_KEY) !== "off";
  } catch {
    return true;
  }
}

export default function NotificationBell() {
  const { can } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [fresh, setFresh] = useState([]); // new orders not yet looked at
  const [tickets, setTickets] = useState(0);
  const [lowStock, setLowStock] = useState(null);
  const [soundOn, setSoundOn] = useState(loadSoundPref);
  // "hidden" (not supported / not set up), "off", "on", "blocked"
  const [pushState, setPushState] = useState("hidden");
  const [pushBusy, setPushBusy] = useState(false);
  const [toast, setToast] = useState(null);
  // Orders taken after last night's cut-off, due in the morning run.
  const [morning, setMorning] = useState({ items: [], dueBy: null, remindNow: false });

  const box = useRef(null);
  const ctxRef = useRef(null);
  const knownOrders = useRef(null); // Set of order ids seen so far (null = first poll pending)
  const prevTickets = useRef(null);
  const soundRef = useRef(soundOn);
  soundRef.current = soundOn;
  const toastTimer = useRef(null);
  // The sound chosen in Settings → Notifications (updated as soon as it's saved).
  const alertRef = useRef(DEFAULT_ALERT);
  useEffect(() => {
    api
      .get("/settings/alert-sound")
      .then((data) => (alertRef.current = alertConfig(data.alertSound)))
      .catch(() => {});
    const onSaved = (e) => (alertRef.current = alertConfig(e.detail));
    window.addEventListener("hb:alert-sound", onSaved);
    return () => window.removeEventListener("hb:alert-sound", onSaved);
  }, []);

  useEffect(() => {
    if (!pushSupported()) return;
    let live = true;
    (async () => {
      try {
        const { publicKey } = await api.get("/push/key");
        if (!publicKey || !live) return;
        if (Notification.permission === "denied") return setPushState("blocked");
        const reg = await navigator.serviceWorker.register("/sw.js");
        const sub = await reg.pushManager.getSubscription();
        if (!live) return;
        if (sub && Notification.permission === "granted") {
          // Re-register on every load: keeps the server's copy fresh and moves it to whoever is signed in.
          await api.post("/push/subscribe", sub.toJSON()).catch(() => {});
          setPushState("on");
        } else setPushState("off");
      } catch {
        // stays hidden
      }
    })();
    return () => { live = false; };
  }, []);

  const enablePush = async () => {
    setPushBusy(true);
    try {
      const { publicKey } = await api.get("/push/key");
      const permission = await Notification.requestPermission();
      if (permission !== "granted") return setPushState(permission === "denied" ? "blocked" : "off");
      const reg = await navigator.serviceWorker.register("/sw.js");
      const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(publicKey) }));
      await api.post("/push/subscribe", sub.toJSON());
      setPushState("on");
      showToast({ text: "Alerts are on for this device", to: "/orders" });
    } catch {
      showToast({ text: "Could not turn on alerts on this device", to: "/orders" });
    } finally {
      setPushBusy(false);
    }
  };

  const getContext = () => {
    if (!ctxRef.current) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      ctxRef.current = new Ctx();
    }
    return ctxRef.current;
  };

  const play = useCallback(() => {
    if (!soundRef.current) return;
    try {
      const ctx = getContext();
      if (!ctx) return;
      if (ctx.state === "suspended") ctx.resume().catch(() => {});
      playAlert(ctx, alertRef.current);
    } catch {
      // Sound is a nicety; never let it break the page.
    }
  }, []);

  // First click or key press anywhere lets the browser play sound later.
  useEffect(() => {
    const unlock = () => {
      try {
        const ctx = getContext();
        if (ctx && ctx.state === "suspended") ctx.resume().catch(() => {});
      } catch {
        // ignore
      }
    };
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);

  const showToast = useCallback((next) => {
    setToast(next);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 7000);
  }, []);

  useEffect(() => () => clearTimeout(toastTimer.current), []);

  const poll = useCallback(async () => {
    if (can("orders.view")) {
      try {
        const res = await api.get("/orders", { limit: 10, view: "summary" }); // 1 KB, not 40 KB
        const items = res.items || [];
        // Online orders only reach this list once paid (the server leaves
        // out ones still waiting for payment), so this rings at the moment
        // the money lands; cash on delivery rings as soon as it is placed.
        if (knownOrders.current === null) {
          // First look: this is the baseline, not "new".
          knownOrders.current = new Set(items.map((o) => o.id));
        } else {
          const added = items.filter((o) => !knownOrders.current.has(o.id));
          if (added.length) {
            added.forEach((o) => knownOrders.current.add(o.id));
            setFresh((list) => [...added, ...list].slice(0, 30));
            play();
            const first = added[0];
            showToast({
              text: `New order ${first.code} · ${rupees(first.pricing?.total)}${
                first.delivery?.etaOption === "next_morning" && first.delivery?.expectedBy
                  ? ` · 🌅 morning delivery by ${clock(first.delivery.expectedBy)}`
                  : ""
              }`,
              to: `/orders/${first.id}`,
            });
          }
        }
      } catch {
        // Offline or signed out — try again next tick.
      }
    }

    if (can("customers.view")) {
      try {
        const res = await api.get("/support", { open: "true", limit: 1 });
        const total = res.meta?.total || 0;
        if (prevTickets.current !== null && total > prevTickets.current) {
          play();
          showToast({ text: "New support ticket", to: "/support" });
        }
        prevTickets.current = total;
        setTickets(total);
      } catch {
        // ignore
      }
    }
  }, [can, play, showToast]);

  // The morning run: checked every 5 minutes. From an hour before it is due
  // the bell rings once (per day, per browser) with how many orders to pack.
  const pollMorning = useCallback(async () => {
    if (!can("orders.view")) return;
    try {
      const res = await api.get("/orders/morning-run");
      const next = { items: res.items || [], dueBy: res.dueBy || null, remindNow: Boolean(res.remindNow) };
      setMorning(next);
      if (next.remindNow && next.items.length && next.dueBy) {
        const key = dayKey(next.dueBy);
        let rang = false;
        try {
          rang = window.localStorage.getItem(MORNING_RANG_KEY) === key;
          if (!rang) window.localStorage.setItem(MORNING_RANG_KEY, key);
        } catch {
          // ignore
        }
        if (!rang) {
          play();
          showToast({
            text: `🌅 ${next.items.length} morning deliver${next.items.length === 1 ? "y" : "ies"} due by ${clock(next.dueBy)} — start packing`,
            to: "/orders",
          });
        }
      }
    } catch {
      // Offline or signed out — try again next tick.
    }
  }, [can, play, showToast]);

  useEffect(() => {
    pollMorning();
    const timer = setInterval(() => { if (!document.hidden) pollMorning(); }, MORNING_POLL_MS);
    const onVisible = () => { if (!document.hidden) pollMorning(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, [pollMorning]);

  useEffect(() => {
    poll();
    // Keeps asking while the tab is in the background too: the chime is how the shop hears
    // about an order while the admin is in another window (browsers slow hidden timers to ~1/min).
    const timer = setInterval(poll, POLL_MS);
    const onVisible = () => { if (!document.hidden) poll(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, [poll]);

  // Close on outside click / Escape.
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => box.current && !box.current.contains(e.target) && setOpen(false);
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // Low-stock count is only fetched when the list is opened.
  useEffect(() => {
    if (!open || !can("reports.view")) return;
    api
      .get("/reports/dashboard")
      .then((data) => setLowStock(data?.lowStockCount ?? 0))
      .catch(() => {});
  }, [open, can]);

  const go = (to, orderId) => {
    if (orderId) setFresh((list) => list.filter((o) => o.id !== orderId));
    setOpen(false);
    setToast(null);
    navigate(to);
  };

  const toggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    soundRef.current = next;
    try {
      window.localStorage.setItem(SOUND_KEY, next ? "on" : "off");
    } catch {
      // ignore
    }
    if (next) play(); // a short preview, which also unlocks audio
  };

  const morningDue = morning.remindNow ? morning.items.length : 0;
  const count = fresh.length + tickets + morningDue;

  return (
    <div className="notif-wrap" ref={box}>
      <button
        type="button"
        className="btn ghost sm icon-btn notif-btn"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="true"
        aria-expanded={open}
        title="Notifications"
      >
        <IconBell width="17" height="17" />
        {count > 0 ? <span className="notif-badge">{count > 99 ? "99+" : count}</span> : null}
      </button>

      {open ? (
        <div className="notif-panel" role="menu">
          <div className="notif-head">
            <strong>Notifications</strong>
            <button type="button" className="notif-sound" onClick={toggleSound} title="Turn the alert sound on or off">
              {soundOn ? "🔔 Sound on" : "🔕 Sound off"}
            </button>
          </div>

          {pushState === "off" || pushState === "blocked" ? (
            <button type="button" className="notif-item" onClick={enablePush} disabled={pushBusy || pushState === "blocked"}>
              <span className="notif-dot warn" />
              <span className="notif-text">
                <strong>{pushState === "blocked" ? "Alerts are blocked in this browser" : "Get order alerts on this device"}</strong>
                <span className="faint">
                  {pushState === "blocked" ? "Allow notifications for this site in the browser's site settings" : "Rings even when this page is closed or the screen is locked"}
                </span>
              </span>
            </button>
          ) : null}

          {fresh.length ? (
            <>
              <div className="notif-section">
                New orders
                <button type="button" className="notif-clear" onClick={() => setFresh([])}>
                  Mark all read
                </button>
              </div>
              {fresh.slice(0, 8).map((order) => (
                <button key={order.id} type="button" className="notif-item" onClick={() => go(`/orders/${order.id}`, order.id)}>
                  <span className="notif-dot" />
                  <span className="notif-text">
                    <strong>{order.code}</strong>
                    <span className="faint">
                      {order.customerSnapshot?.name || "Customer"}
                      {order.delivery?.etaOption === "next_morning" ? " · 🌅 morning delivery" : ""}
                    </span>
                  </span>
                  <strong>{rupees(order.pricing?.total)}</strong>
                </button>
              ))}
            </>
          ) : (
            <div className="notif-empty">No new orders</div>
          )}

          {morning.items.length ? (
            <>
              <div className="notif-section">
                🌅 Morning deliveries{morning.dueBy ? ` · due by ${clock(morning.dueBy)}` : ""}
              </div>
              {morning.items.slice(0, 6).map((order) => (
                <button key={order.id} type="button" className="notif-item" onClick={() => go(`/orders/${order.id}`)}>
                  <span className={`notif-dot${morning.remindNow ? " warn" : ""}`} />
                  <span className="notif-text">
                    <strong>{order.code}</strong>
                    <span className="faint">
                      {order.customerSnapshot?.name || "Customer"} · placed after cut-off
                    </span>
                  </span>
                  <strong>{rupees(order.pricing?.total)}</strong>
                </button>
              ))}
              {morning.items.length > 6 ? (
                <button type="button" className="notif-item" onClick={() => go("/orders")}>
                  <span className="notif-dot off" />
                  <span className="notif-text">and {morning.items.length - 6} more</span>
                  <span className="faint">›</span>
                </button>
              ) : null}
            </>
          ) : null}

          <div className="notif-section">Needs attention</div>
          {can("customers.view") ? (
            <button type="button" className="notif-item" onClick={() => go("/support")}>
              <span className={`notif-dot${tickets ? "" : " off"}`} />
              <span className="notif-text">Open support tickets</span>
              <strong>{tickets}</strong>
            </button>
          ) : null}
          {can("inventory.view") ? (
            <button type="button" className="notif-item" onClick={() => go("/inventory")}>
              <span className={`notif-dot${lowStock ? " warn" : " off"}`} />
              <span className="notif-text">Low stock items</span>
              <strong>{lowStock ?? "…"}</strong>
            </button>
          ) : null}
          {can("orders.view") ? (
            <button type="button" className="notif-item" onClick={() => go("/orders")}>
              <span className="notif-dot off" />
              <span className="notif-text">All orders</span>
              <span className="faint">›</span>
            </button>
          ) : null}
        </div>
      ) : null}

      {toast ? (
        <button type="button" className="notif-toast" onClick={() => go(toast.to)}>
          <IconBell width="16" height="16" />
          {toast.text}
        </button>
      ) : null}
    </div>
  );
}
