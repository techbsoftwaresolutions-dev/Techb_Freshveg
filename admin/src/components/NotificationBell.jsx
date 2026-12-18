import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { api } from "../api/client";
import { IconBell } from "./Icons";
import { rupees } from "./ui";
import { DEFAULT_ALERT, alertConfig, playAlert } from "../lib/alertSounds";
import { startRealtime } from "../lib/realtime";
import { alertsTurnedOff, disablePush, enablePush as turnOnPush, pushState as readPushState } from "../lib/push";

// The top-bar bell: watches for new orders and support tickets while the admin
// is signed in, plays a chime when something new arrives, and lists what is
// waiting. New orders arrive instantly over the live connection (Socket.io,
// lib/realtime.js); the 20-second check stays as a safety net. With the page
// closed, push notifications (public/sw.js) ring instead.
//
// A new order keeps ringing until its page is opened ("ringing" below; the
// server keeps the list, so every device stops together). Settings → General →
// Notifications can change that to ring only a few times.
//
// Browsers only allow sound after the person has interacted with the page, so
// the audio is "unlocked" by the first click or key press anywhere.

const POLL_MS = 20000;
const MORNING_POLL_MS = 5 * 60 * 1000;
const SOUND_KEY = "hb.notificationSound";
// "Not now" on the turn-on-alerts card, for this browser session.
const ALERT_CARD_KEY = "hb.alertCard.hidden";
// Remembers (per day) that the morning-run reminder already rang in this browser.
const MORNING_RANG_KEY = "hb.morningRunRang";

const clock = (date) =>
  new Date(date).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }).toLowerCase();
const dayKey = (date) => new Date(date).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

// Web Push (alerts with the page closed) lives in lib/push.js, shared with Settings → Notifications.

function loadSoundPref() {
  try {
    return window.localStorage.getItem(SOUND_KEY) !== "off";
  } catch {
    return true;
  }
}

// "Turn on new-order alerts": a card at the bottom right, rendered into
// <body> (the top bar's backdrop blur would otherwise clip a fixed element).
function AlertCard({ ios, busy, onEnable, onLater }) {
  return (
    <div className="alert-card" role="dialog" aria-labelledby="alert-card-title" aria-describedby="alert-card-desc">
      <button type="button" className="alert-card-close" onClick={onLater} aria-label="Dismiss">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
      </button>
      <div className="alert-card-head">
        <span className="alert-card-icon" aria-hidden="true">
          <IconBell width="20" height="20" />
          <i />
        </span>
        <div>
          <strong id="alert-card-title">Never miss an order</strong>
          <span className="alert-card-sub">{ios ? "One more step on iPhone" : "Turn on alerts for this device"}</span>
        </div>
      </div>

      <p id="alert-card-desc" className="alert-card-desc">
        {ios
          ? "iPhone shows website alerts only for apps on the Home Screen:"
          : "Get a notification the moment a customer orders — even when this page is closed or your phone is locked."}
      </p>

      {ios ? (
        <ol className="alert-card-steps">
          <li>Tap <b>Share</b> in Safari, then <b>Add to Home Screen</b></li>
          <li>Open <b>HB Admin</b> from your Home Screen</li>
          <li>Tap the bell and choose <b>Get order alerts</b></li>
        </ol>
      ) : (
        <ul className="alert-card-points">
          <li>Instant new-order alerts with sound</li>
          <li>Works while you pack or deliver</li>
          <li>Tap an alert to open the order</li>
        </ul>
      )}

      <div className="alert-card-actions">
        <button type="button" className="btn ghost" onClick={onLater}>{ios ? "Got it" : "Not now"}</button>
        {ios ? null : (
          <button type="button" className="btn primary" onClick={onEnable} disabled={busy}>
            {busy ? "Turning on…" : "Turn on alerts"}
          </button>
        )}
      </div>
    </div>
  );
}

export default function NotificationBell() {
  const { can } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [ringing, setRinging] = useState([]); // orders nobody has opened yet
  const [continuous, setContinuous] = useState(DEFAULT_ALERT.continuous);
  const [open, setOpen] = useState(false);
  const [fresh, setFresh] = useState([]); // new orders not yet looked at
  const [tickets, setTickets] = useState(0);
  const [lowStock, setLowStock] = useState(null);
  const [soundOn, setSoundOn] = useState(loadSoundPref);
  // "hidden" (not supported / not set up), "off", "on", "blocked", "ios" (add to Home Screen first)
  const [pushState, setPushState] = useState("hidden");
  const [pushBusy, setPushBusy] = useState(false);
  const [cardHidden, setCardHidden] = useState(() => {
    try {
      return sessionStorage.getItem(ALERT_CARD_KEY) === "1";
    } catch {
      return false;
    }
  });
  const hideCard = () => {
    setCardHidden(true);
    try {
      sessionStorage.setItem(ALERT_CARD_KEY, "1");
    } catch {
      // ignore
    }
  };
  const sendTest = async () => {
    try {
      const { sent } = await api.post("/push/test", {});
      showToast({ text: sent ? "Test alert sent — check this device's notifications" : "No device with alerts on was found", to: "/orders" });
    } catch {
      showToast({ text: "Could not send a test alert", to: "/orders" });
    }
  };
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
  const continuousRef = useRef(DEFAULT_ALERT.continuous);
  const applySound = (raw) => {
    alertRef.current = alertConfig(raw);
    continuousRef.current = alertRef.current.continuous;
    setContinuous(alertRef.current.continuous);
  };
  useEffect(() => {
    api
      .get("/settings/alert-sound")
      .then((data) => applySound(data.alertSound))
      .catch(() => {});
    const onSaved = (e) => applySound(e.detail);
    window.addEventListener("hb:alert-sound", onSaved);
    return () => window.removeEventListener("hb:alert-sound", onSaved);
  }, []);

  // Where alerts stand on this device; kept in step with Settings → Notifications.
  useEffect(() => {
    let live = true;
    readPushState({ resync: true })
      .then((state) => live && setPushState(["unsupported", "unavailable"].includes(state) ? "hidden" : state))
      .catch(() => {});
    const onChange = (e) => {
      if (["on", "off", "blocked"].includes(e.detail)) setPushState(e.detail);
    };
    window.addEventListener("hb:push-state", onChange);
    return () => {
      live = false;
      window.removeEventListener("hb:push-state", onChange);
    };
  }, []);

  const enablePush = async () => {
    setPushBusy(true);
    try {
      const state = await turnOnPush();
      setPushState(state);
      if (state === "on") showToast({ text: "Alerts are on for this device", to: "/orders" });
    } catch (err) {
      showToast({ text: /did not answer/.test(err?.message) ? err.message : "Could not turn on alerts on this device", to: "/orders" });
    } finally {
      setPushBusy(false);
    }
  };

  // Alerts are on by default: where the browser already allows them they are
  // turned on quietly; otherwise it is asked on the first click (browsers only
  // let a page ask after one). Turned off on purpose: left alone.
  const [askFailed, setAskFailed] = useState(false); // then the card offers it instead
  const asked = useRef(false); // once per page load
  useEffect(() => {
    if (pushState !== "off" || asked.current || alertsTurnedOff() || !can("orders.view")) return undefined;
    const tryOn = () => {
      if (asked.current || alertsTurnedOff()) return;
      asked.current = true;
      window.removeEventListener("click", tryOn);
      turnOnPush()
        .then((state) => {
          setPushState(state);
          setAskFailed(state === "off");
        })
        .catch(() => setAskFailed(true));
    };
    if (Notification.permission === "granted") tryOn();
    else window.addEventListener("click", tryOn);
    return () => window.removeEventListener("click", tryOn);
  }, [pushState, can]);

  // A browser can quietly lose its registration (reloaded while it was being
  // made, data cleared, push service reset) and orders would then be missed
  // without a sound: checked half a minute after opening, then every 5
  // minutes, and put back.
  useEffect(() => {
    if (!can("orders.view")) return undefined;
    const check = async () => {
      try {
        let state = await readPushState({ resync: true });
        if (state === "off" && Notification.permission === "granted" && !alertsTurnedOff()) state = await turnOnPush();
        setPushState(["unsupported", "unavailable"].includes(state) ? "hidden" : state);
      } catch {
        // Offline: checked again next time.
      }
    };
    const first = setTimeout(check, 30000);
    const timer = setInterval(check, 5 * 60 * 1000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [can]);

  const turnOffPush = async () => {
    setPushBusy(true);
    try {
      await disablePush();
      setPushState("off");
      hideCard(); // just turned them off on purpose: don't ask again this session
      showToast({ text: "Alerts are off for this device", to: "/settings/general?section=notifications" });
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

  // Rings the chosen alert sound. One alert can arrive twice (the live
  // connection and the push notification), so a ring within 4 s is skipped.
  const lastRing = useRef(0);
  const play = useCallback(({ force = false } = {}) => {
    if (!soundRef.current && !force) return;
    if (!force && Date.now() - lastRing.current < 4000) return;
    lastRing.current = Date.now();
    try {
      const ctx = getContext();
      if (!ctx) return;
      const ring = () => playAlert(ctx, alertRef.current);
      // Blocked until the page is clicked: ring as soon as the browser allows it
      // rather than scheduling notes on a paused clock (they would be lost).
      if (ctx.state !== "running") ctx.resume().then(ring).catch(() => {});
      else ring();
    } catch {
      // Sound is a nicety; never let it break the page.
    }
  }, []);

  // Browsers keep a page silent until it is clicked or a key is pressed after
  // it loads. Until then a small "Turn on order sound" button is shown, and
  // the first click or key press anywhere unlocks it too.
  const [soundLocked, setSoundLocked] = useState(false);
  useEffect(() => {
    const ctx = getContext();
    if (!ctx) return undefined;
    const update = () => setSoundLocked(ctx.state !== "running");
    // A new page may be allowed sound straight away (an installed app, or a
    // site Chrome trusts); give it a moment to say so.
    ctx.resume().catch(() => {});
    const t = setTimeout(update, 600);
    ctx.addEventListener?.("statechange", update);
    const unlock = () => ctx.resume().then(update).catch(() => {});
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    return () => {
      clearTimeout(t);
      ctx.removeEventListener?.("statechange", update);
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);

  const pollRef = useRef(null);
  // A push notification arrived (public/sw.js tells open pages): ring here too,
  // because the notification itself can only use the device's own sound.
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return undefined;
    const onMessage = (e) => {
      if (e.data?.type !== "hb:push") return;
      // A new order rings from the list (below), so it never rings twice over.
      if (continuousRef.current && /^order-/.test(e.data.tag || "")) pollRef.current?.();
      else play({ force: Boolean(e.data.test) });
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, [play]);

  const showToast = useCallback((next) => {
    setToast(next);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 7000);
  }, []);

  useEffect(() => () => clearTimeout(toastTimer.current), []);

  const openedRef = useRef(new Set());
  const poll = useCallback(async () => {
    if (can("orders.view")) {
      try {
        const res = await api.get("/orders", { limit: 10, view: "summary" }, { force: true }); // 1 KB, not 40 KB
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
            // Ringing until opened is done by the loop below, from the server's list.
            if (!continuousRef.current) play();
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

    if (can("orders.view")) {
      try {
        const { items } = await api.get("/orders/alerts", undefined, { force: true });
        // One just opened here may still be on its way to the server.
        setRinging((items || []).filter((o) => !openedRef.current.has(o.id)));
      } catch {
        // Keeps ringing what it already knows about.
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

  pollRef.current = poll;

  const lastOpened = useRef(null);
  // An order's own page is open: that order stops ringing, here and everywhere.
  useEffect(() => {
    const id = /^\/orders\/([a-f0-9]{24})$/i.exec(pathname)?.[1];
    const hit = id && ringing.find((o) => o.id === id);
    // Told to the server once per visit, and again if it starts ringing meanwhile.
    if (!id) lastOpened.current = null;
    if (!id || (!hit && lastOpened.current === id)) return;
    lastOpened.current = id;
    openedRef.current.add(id);
    setRinging((list) => list.filter((o) => o.id !== id));
    // If the server missed it, the next check brings the alert back.
    api.post(`/orders/${id}/seen`, {}).catch(() => {}).finally(() => setTimeout(() => openedRef.current.delete(id), 3000));
    if (hit) navigator.serviceWorker?.ready.then((reg) => reg.active?.postMessage({ type: "hb:clear", tag: `order-${hit.code}` })).catch(() => {});
  }, [pathname, ringing]);

  // Rings round after round while any new order is still unopened.
  const ringNow = ringing.length > 0 && continuous && soundOn && can("orders.view");
  useEffect(() => {
    if (!ringNow) return undefined;
    let timer = null;
    const round = () => {
      let wait = 1;
      try {
        const ctx = getContext();
        // Muted until the page is clicked: try again, without queueing sounds up.
        if (ctx?.state === "running") wait = playAlert(ctx, { ...alertRef.current, repeat: 1 }) + 1;
        else ctx?.resume().catch(() => {});
      } catch {
        // Sound is a nicety; never let it break the page.
      }
      timer = setTimeout(round, wait * 1000);
    };
    round();
    return () => clearTimeout(timer);
  }, [ringNow]);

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

  // Live: a new order rings at once (the poll fetches it and plays the chime).
  useEffect(() => {
    const stop = startRealtime();
    const onNew = () => poll();
    const onSeen = (e) => setRinging((list) => list.filter((o) => o.id !== e.detail?.id));
    window.addEventListener("hb:order-new", onNew);
    window.addEventListener("hb:order-seen", onSeen);
    window.addEventListener("hb:orders-read", onNew); // "Mark all as read"
    return () => {
      window.removeEventListener("hb:order-new", onNew);
      window.removeEventListener("hb:order-seen", onSeen);
      window.removeEventListener("hb:orders-read", onNew);
      stop();
    };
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

  // Monthly audit log deletion due within its notice days.
  const [auditDue, setAuditDue] = useState(null);
  useEffect(() => {
    if (!open || !can("reports.view")) return;
    api
      .get("/audit/retention")
      .then((data) => setAuditDue(data?.retention?.dueSoon ? data.retention.nextDeleteAt : null))
      .catch(() => {});
  }, [open, can]);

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
    if (next) play({ force: true }); // a short preview, which also unlocks audio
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
          {pushState === "on" ? (
            <div className="notif-push-on">
              <span className="notif-dot" />
              <span className="notif-text">
                <strong>Alerts are on for this device</strong>
                <span className="faint">Rings even when this page is closed</span>
              </span>
              <span className="notif-push-actions">
                <button type="button" className="btn ghost sm" onClick={sendTest}>Test</button>
                <button type="button" className="btn ghost sm" onClick={turnOffPush} disabled={pushBusy}>Turn off</button>
              </span>
            </div>
          ) : null}
          {can("settings.manage") && pushState !== "hidden" ? (
            <button type="button" className="notif-item notif-manage" onClick={() => go("/settings/general?section=notifications")}>
              <span className="notif-dot off" />
              <span className="notif-text">Manage alerts &amp; devices</span>
              <span className="faint">›</span>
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
          {auditDue ? (
            <button type="button" className="notif-item" onClick={() => go("/settings/audit")}>
              <span className="notif-dot warn" />
              <span className="notif-text">
                Audit log will be deleted on{" "}
                {new Date(auditDue).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}: download it first
              </span>
              <span className="faint">›</span>
            </button>
          ) : null}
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

      {(pushState === "ios" || (pushState === "off" && askFailed)) && !cardHidden && can("orders.view")
        ? createPortal(
            <AlertCard ios={pushState === "ios"} busy={pushBusy} onEnable={enablePush} onLater={hideCard} />,
            document.body
          )
        : null}

      {soundLocked && soundOn && can("orders.view")
        ? createPortal(
            <button
              type="button"
              className="sound-unlock"
              onClick={() => {
                const ctx = getContext();
                ctx?.resume().then(() => {
                  setSoundLocked(false);
                  play({ force: true });
                });
              }}
            >
              <span aria-hidden="true">🔇</span>
              <span>
                <strong>Order sound is paused</strong>
                <small>Browsers mute a page until you click it. Click to turn on.</small>
              </span>
            </button>,
            document.body
          )
        : null}

      {ringing.length && continuous && can("orders.view")
        ? createPortal(
            <div className="order-ring" role="alert">
              <div className="order-ring-head">
                <IconBell width="18" height="18" />
                <strong>{ringing.length === 1 ? "New order" : `${ringing.length} new orders`}</strong>
                <span>Open to stop the sound</span>
              </div>
              {ringing.slice(0, 3).map((o) => (
                <button key={o.id} type="button" onClick={() => go(`/orders/${o.id}`, o.id)}>
                  <span>
                    <b>{o.code}</b>
                    <small>{o.name}{o.morning ? " · 🌅 morning delivery" : ""}</small>
                  </span>
                  <b>{rupees(o.total)}</b>
                </button>
              ))}
              {ringing.length > 3 ? <p>and {ringing.length - 3} more</p> : null}
            </div>,
            document.body
          )
        : null}

      {toast && !(ringing.length && continuous) ? (
        <button type="button" className="notif-toast" onClick={() => go(toast.to)}>
          <IconBell width="16" height="16" />
          {toast.text}
        </button>
      ) : null}
    </div>
  );
}
