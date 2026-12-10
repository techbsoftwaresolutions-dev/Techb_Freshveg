import { useCallback, useEffect, useState } from "react";
import {
  currentEndpoint,
  disablePush,
  enablePush,
  myPushDevices,
  pushState,
  removePushDevice,
  sendTestPush,
} from "../lib/push";
import { IconBell } from "./Icons";

// Settings → Notifications → "New-order alerts": turn alerts on or off for
// this device, send a test, and see (and remove) every device of yours that
// gets them. Saved at once — not part of the page's Save button, because it
// belongs to this browser and this person, not to the shop.

const when = (date) =>
  new Date(date).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

const COPY = {
  on: ["On", "This device rings for every new order until you open it, even with the admin closed or the phone locked."],
  off: ["Off", "This device only shows new orders while the admin is open."],
  blocked: ["Blocked", "Notifications are blocked for this site. Allow them in the browser's site settings (the lock icon next to the address), then turn alerts on here."],
  ios: ["Needs Home Screen", "On iPhone, add the admin to the Home Screen first: Share → Add to Home Screen, then open HB Admin from there and turn alerts on."],
  unsupported: ["Not supported", "This browser can't show notifications. Use Chrome, Edge or Safari."],
  unavailable: ["Not set up", "Alerts are not set up on the server yet (VAPID keys are missing)."],
};

export default function DeviceAlerts() {
  const [state, setState] = useState("loading");
  const [devices, setDevices] = useState([]);
  const [mine, setMine] = useState(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null); // { tone, text }

  const refresh = useCallback(async () => {
    try {
      const [s, list, endpoint] = await Promise.all([pushState(), myPushDevices().catch(() => []), currentEndpoint()]);
      setState(s);
      setDevices(list);
      setMine(endpoint);
    } catch {
      setState("unavailable");
    }
  }, []);

  useEffect(() => {
    refresh();
    const onChange = () => refresh();
    window.addEventListener("hb:push-state", onChange);
    return () => window.removeEventListener("hb:push-state", onChange);
  }, [refresh]);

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

  const on = state === "on";
  const canToggle = state === "on" || state === "off";
  const [label, help] = COPY[state] || ["…", "Checking this device…"];

  return (
    <div className="dev-alerts">
      <div className={`dev-alerts-main${on ? " on" : ""}`}>
        <span className="dev-alerts-icon" aria-hidden="true">
          <IconBell width="20" height="20" />
        </span>
        <div className="dev-alerts-copy">
          <strong>
            New-order alerts on this device
            <span className={`dev-alerts-pill ${on ? "on" : state === "blocked" ? "bad" : ""}`}>{label}</span>
          </strong>
          <span>{help}</span>
        </div>
        {canToggle ? (
          <label className="dev-alerts-switch" title={on ? "Turn off" : "Turn on"}>
            <input
              type="checkbox"
              className="switch"
              checked={on}
              disabled={busy}
              onChange={() =>
                act(on ? disablePush : enablePush, on ? "Alerts turned off for this device." : (s) => (s === "on" ? "Alerts are on for this device." : "The browser did not allow notifications."))
              }
              aria-label="New-order alerts on this device"
            />
          </label>
        ) : null}
      </div>

      {on ? (
        <div className="dev-alerts-row">
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => act(sendTestPush, (r) => (r.sent ? `Test sent to ${r.sent} device${r.sent === 1 ? "" : "s"} — check the notification.` : "No device received it."))}
          >
            Send a test notification
          </button>
        </div>
      ) : null}

      {note ? <p className={`dev-alerts-note ${note.tone}`}>{note.text}</p> : null}

      <div className="dev-alerts-list">
        <div className="dev-alerts-list-head">
          Your devices with alerts <span>{devices.length}</span>
        </div>
        {devices.length ? (
          devices.map((d) => {
            const here = d.endpoint === mine;
            return (
              <div key={d.id} className="dev-alerts-device">
                <div>
                  <strong>
                    {d.name}
                    {here ? <span className="dev-alerts-pill on">This device</span> : null}
                  </strong>
                  <span>On since {when(d.since)} · last active {when(d.lastSeen)}</span>
                </div>
                <button
                  type="button"
                  className="btn ghost sm"
                  disabled={busy}
                  onClick={() => act(() => removePushDevice(d.id, d.endpoint), `Alerts turned off for ${d.name}.`)}
                >
                  Turn off
                </button>
              </div>
            );
          })
        ) : (
          <p className="dev-alerts-empty">No device gets alerts yet. Turn them on above, on each phone or laptop you use.</p>
        )}
      </div>
    </div>
  );
}
