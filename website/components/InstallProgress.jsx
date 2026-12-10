"use client";

import { useEffect, useRef, useState } from "react";
import { answerInstall } from "@/lib/install-prompt";

// "Installing Hosur Basket… 0% → 100%", shown once the customer accepts the
// install. The browser doesn't report real progress, so the bar eases up to
// 92% and waits there for the phone's "installed" signal (appinstalled), then
// fills to 100% — or finishes on its own after a few seconds if that signal
// never comes (some phones don't send it).
const EASE_MS = 4500; // 0 → 92%, counting up visibly from 1%
const GIVE_UP_MS = 8000; // finish anyway

export default function InstallProgress() {
  const [phase, setPhase] = useState("idle"); // idle | ask | running | done
  const [pct, setPct] = useState(0);
  const raf = useRef(0);
  const timers = useRef([]);
  const finished = useRef(false);
  const pctRef = useRef(0);
  const show = (value) => {
    pctRef.current = value;
    setPct(value);
  };

  useEffect(() => {
    const clear = () => {
      cancelAnimationFrame(raf.current);
      timers.current.forEach(clearTimeout);
      timers.current = [];
    };

    // Fill the rest quickly, then say it's done.
    const finish = () => {
      if (finished.current) return;
      finished.current = true;
      cancelAnimationFrame(raf.current);
      const from = performance.now();
      const start = pctRef.current;
      const step = (now) => {
        const t = Math.min(1, (now - from) / 700);
        show(Math.round(start + (100 - start) * t));
        if (t < 1) raf.current = requestAnimationFrame(step);
        else timers.current.push(setTimeout(() => setPhase("done"), 350));
      };
      raf.current = requestAnimationFrame(step);
    };

    const begin = () => {
      clear();
      finished.current = false;
      show(0);
      setPhase("running");
      const t0 = performance.now();
      const step = (now) => {
        const t = Math.min(1, (now - t0) / EASE_MS);
        // Starts gently (1%, 2%, 3% … can be read), speeds up, then slows into 92%.
        const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        if (!finished.current) show(Math.round(eased * 92));
        if (t < 1 && !finished.current) raf.current = requestAnimationFrame(step);
      };
      raf.current = requestAnimationFrame(step);
      timers.current.push(setTimeout(finish, GIVE_UP_MS));
    };

    const onInstalled = () => {
      // Never let the bar jump straight from a few % to 100%.
      timers.current.push(setTimeout(finish, 1200));
    };

    const ask = () => setPhase("ask");

    window.addEventListener("hb:askinstall", ask);
    window.addEventListener("hb:installing", begin);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      clear();
      window.removeEventListener("hb:askinstall", ask);
      window.removeEventListener("hb:installing", begin);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  // Close by itself a while after it's done.
  useEffect(() => {
    if (phase !== "done") return undefined;
    const t = setTimeout(() => setPhase("idle"), 4500);
    return () => clearTimeout(t);
  }, [phase]);

  // Load the logo ahead of time so it is there the moment the screen opens.
  if (phase === "idle") return <img src="/logo-mark.png" alt="" width="1" height="1" hidden />;

  // "Do you want to install this app?  CANCEL  INSTALL"
  if (phase === "ask") {
    const reply = (yes) => {
      setPhase("idle");
      answerInstall(yes);
    };
    return (
      <div className="ip-backdrop ia-backdrop" role="dialog" aria-modal="true" aria-labelledby="ia-title" onClick={(e) => e.target === e.currentTarget && reply(false)}>
        <div className="ia-card">
          <div className="ia-head">
            <span className="ia-icon"><img src="/logo-mark.png" alt="" width="30" height="25" decoding="sync" /></span>
            <h2 id="ia-title">Hosur Basket</h2>
          </div>
          <p className="ia-text">Do you want to install this app?</p>
          <div className="ia-actions">
            <button type="button" className="ia-btn" onClick={() => reply(false)}>Cancel</button>
            <button type="button" className="ia-btn ia-yes" autoFocus onClick={() => reply(true)}>Install</button>
          </div>
        </div>
      </div>
    );
  }

  const done = phase === "done";

  return (
    <div className="ip-backdrop" role="dialog" aria-modal="true" aria-labelledby="ip-title">
      <div className={`ip-card${done ? " done" : ""}`}>
        <span className="ip-logo">
          <img src="/logo-mark.png" alt="" width="64" height="53" decoding="sync" />
          {done ? (
            <span className="ip-tick" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
            </span>
          ) : null}
        </span>

        <h2 id="ip-title">{done ? "Installed!" : "Installing Hosur Basket"}</h2>

        <div className="ip-pct" aria-hidden="true">
          {pct}
          <span>%</span>
        </div>

        <div
          className="ip-bar"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
          aria-label="Installing"
        >
          <span className="ip-fill" style={{ width: `${pct}%` }} />
        </div>

        <p className="ip-note">
          {done
            ? "Open Hosur Basket from your home screen anytime."
            : pct < 40
              ? "Getting things ready…"
              : pct < 80
                ? "Adding fresh groceries to your phone…"
                : "Almost there…"}
        </p>

        {done ? (
          <button type="button" className="ip-btn" onClick={() => setPhase("idle")}>
            Continue shopping
          </button>
        ) : null}
      </div>
    </div>
  );
}
