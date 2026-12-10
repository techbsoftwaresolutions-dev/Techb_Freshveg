"use client";

import BackLink from "@/components/BackLink";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { MorphingSquare } from "@/components/ui/morphing-square";
import { useAuth } from "@/components/Providers";
import { IconBack, IconBell } from "@/components/AccountIcons";
import { api } from "@/lib/client-api";
import { currentEndpoint, disablePush, enablePush, myPushDevices, pushState, removePushDevice, sendTestPush } from "@/lib/push";
import { keepRinging, playAlertSound, setKeepRinging, setSoundOn, soundOn } from "@/lib/alert-sound";

// Account → Notifications: everything about how the shop reaches this shopper.
//   - notifications on this device (works with the site / app closed), test
//   - the chime while the site is open
//   - which messages: order updates always; offers can be switched off
//   - every device that gets them, each with "Turn off"
const when = (date) =>
  new Date(date).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

const COPY = {
  on: ["On", "This device gets your order updates and offers, even when the site or app is closed."],
  off: ["Off", "Turn on to hear when your order is packed, on the way and delivered — even with the site closed."],
  blocked: ["Blocked", "Notifications are blocked for hosurbasket.com. Allow them in the browser's site settings (the lock icon next to the address), then turn them on here."],
  ios: ["Add to Home Screen first", "On iPhone: tap Share → Add to Home Screen, open Hosur Basket from your Home Screen, then turn notifications on here."],
  unsupported: ["Not supported", "This browser can't show notifications. Try Chrome, Edge or Safari."],
  unavailable: ["Unavailable", "Notifications are not available right now. Please try again later."],
};

function Switch({ checked, disabled, onChange, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className={`ns-switch${checked ? " on" : ""}`}
      onClick={() => onChange(!checked)}
    >
      <span />
    </button>
  );
}

export default function NotificationSettingsPage() {
  const router = useRouter();
  const { user, ready, signedIn, refreshUser } = useAuth();
  const [state, setState] = useState("loading");
  const [devices, setDevices] = useState([]);
  const [mine, setMine] = useState(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null);
  const [sound, setSound] = useState(true);
  const [keep, setKeep] = useState(true);

  useEffect(() => {
    if (ready && !signedIn) router.replace("/login?next=/account/notifications");
  }, [ready, signedIn, router]);

  const refresh = useCallback(async () => {
    try {
      const [s, list, endpoint] = await Promise.all([pushState({ resync: true }), myPushDevices().catch(() => []), currentEndpoint()]);
      setState(s);
      setDevices(list);
      setMine(endpoint);
    } catch {
      setState("unavailable");
    }
  }, []);

  useEffect(() => {
    if (!signedIn) return undefined;
    setSound(soundOn());
    setKeep(keepRinging());
    refresh();
    window.addEventListener("hb:push-state", refresh);
    return () => window.removeEventListener("hb:push-state", refresh);
  }, [signedIn, refresh]);

  const act = async (fn, okText) => {
    setBusy(true);
    setNote(null);
    try {
      const result = await fn();
      if (okText) setNote({ tone: "ok", text: typeof okText === "function" ? okText(result) : okText });
    } catch (err) {
      setNote({ tone: "error", text: err.message || "Something went wrong" });
    } finally {
      setBusy(false);
      refresh();
    }
  };

  const prefs = user?.notificationPrefs || {};
  const offersOn = prefs.offers !== false;
  const setOffers = (on) =>
    act(async () => {
      await api.patch("/auth/me", { notificationPrefs: { ...prefs, offers: on } });
      await refreshUser();
    }, on ? "You'll hear about offers and price drops." : "Offers are off. You'll still get order updates.");

  const head = (
    <>
      <div className="cat-mobile-head acct-head">
        <BackLink href="/account" aria-label="Back" className="cat-mobile-btn">
          <IconBack width={22} height={22} strokeWidth={2} />
        </BackLink>
        <h1 className="cat-mobile-title">Notifications</h1>
      </div>
      <header className="page-title edit-title-desktop">
        <BackLink href="/account" className="section-link">← Back</BackLink>
        <h1>Notifications</h1>
      </header>
    </>
  );

  if (!ready || !user) {
    return (
      <div className="wrap">
        {head}
        <div className="page-loading"><MorphingSquare message="Loading…" /></div>
      </div>
    );
  }

  const on = state === "on";
  const canToggle = on || state === "off";
  const [label, help] = COPY[state] || ["…", "Checking this device…"];

  return (
    <div className="wrap wrap-narrow ns-page">
      {head}

      <section className={`ns-hero${on ? " on" : ""}`}>
        <span className="ns-hero-icon" aria-hidden="true"><IconBell width={24} height={24} /></span>
        <div className="ns-hero-copy">
          <strong>
            Notifications on this device
            <span className={`ns-pill${on ? " on" : state === "blocked" ? " bad" : ""}`}>{label}</span>
          </strong>
          <span>{help}</span>
        </div>
        {canToggle ? (
          <Switch
            checked={on}
            disabled={busy}
            label="Notifications on this device"
            onChange={(next) =>
              act(next ? enablePush : disablePush, next ? (s) => (s === "on" ? "Notifications are on for this device." : "The browser did not allow notifications.") : "Notifications are off for this device.")
            }
          />
        ) : null}
      </section>

      {on ? (
        <div className="ns-actions">
          <button
            type="button"
            className="ns-btn"
            disabled={busy}
            onClick={() => act(sendTestPush, (r) => (r.sent ? "Test sent — check your notifications." : "No device received it."))}
          >
            Send a test notification
          </button>
        </div>
      ) : null}

      {note ? <p className={`ns-note ${note.tone}`}>{note.text}</p> : null}

      <section className="ns-card">
        <h2>What you get</h2>
        <div className="ns-row">
          <div>
            <strong>Order updates</strong>
            <span>Placed, confirmed, out for delivery, delivered — always on, so you never miss your delivery.</span>
          </div>
          <span className="ns-pill on">Always on</span>
        </div>
        <div className="ns-row">
          <div>
            <strong>Offers &amp; price drops</strong>
            <span>Deals, coupons and items back in stock.</span>
          </div>
          <Switch checked={offersOn} disabled={busy} label="Offers and price drops" onChange={setOffers} />
        </div>
        <div className="ns-row">
          <div>
            <strong>Sound while the site is open</strong>
            <span>A short chime when an update arrives.</span>
          </div>
          <span className="ns-row-side">
            <button type="button" className="ns-link" onClick={() => playAlertSound({ force: true })}>▶ Play</button>
            <Switch
              checked={sound}
              label="Sound while the site is open"
              onChange={(next) => {
                setSoundOn(next);
                setSound(next);
                if (next) playAlertSound({ force: true });
              }}
            />
          </span>
        </div>
        <div className="ns-row">
          <div>
            <strong>Keep ringing until I open the order</strong>
            <span>Otherwise it chimes once. Rings for up to a minute.</span>
          </div>
          <Switch
            checked={keep && sound}
            disabled={!sound}
            label="Keep ringing until I open the order"
            onChange={(next) => {
              setKeepRinging(next);
              setKeep(next);
            }}
          />
        </div>
      </section>

      <section className="ns-card">
        <h2>
          Your devices <span className="ns-count">{devices.length}</span>
        </h2>
        {devices.length ? (
          devices.map((d) => (
            <div key={d.id} className="ns-row">
              <div>
                <strong>
                  {d.name}
                  {d.endpoint === mine ? <span className="ns-pill on">This device</span> : null}
                </strong>
                <span>On since {when(d.since)} · last active {when(d.lastSeen)}</span>
              </div>
              <button
                type="button"
                className="ns-link danger"
                disabled={busy}
                onClick={() => act(() => removePushDevice(d.id, d.endpoint), `Notifications turned off for ${d.name}.`)}
              >
                Turn off
              </button>
            </div>
          ))
        ) : (
          <p className="ns-empty">No device gets notifications yet. Turn them on above on each phone or laptop you use.</p>
        )}
      </section>
    </div>
  );
}
