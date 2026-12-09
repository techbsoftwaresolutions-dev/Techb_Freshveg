"use client";

import { useEffect, useState } from "react";
import { detectPlatform, installBlocker, openInChromeUrl, useInstallPrompt } from "@/lib/install-prompt";

const HIDE_KEY = "hb.inapp.hidden";

// Where the Hosur Basket app can't be installed, say so and offer the way out
// (open the page in Chrome / Safari):
//  - inside WhatsApp, Instagram, Facebook, … (their little built-in browser)
//  - in browsers without app install: Opera, UC, Mi Browser, Firefox, Brave, …
// A browser that does offer the install prompt after all never sees this.
export default function InAppBrowserNotice() {
  const [blocker, setBlocker] = useState(null);
  const { canPrompt, installed } = useInstallPrompt();
  const [platform, setPlatform] = useState("android");
  const [copied, setCopied] = useState(false);
  const [hidden, setHidden] = useState(true);

  useEffect(() => {
    const found = installBlocker();
    setBlocker(found);
    setPlatform(detectPlatform());
    let wasHidden = false;
    try {
      wasHidden = sessionStorage.getItem(HIDE_KEY) === "1";
    } catch {}
    if (!found || wasHidden) return undefined;
    // In-app browsers: straight away. Other browsers: after a moment, in case
    // the install prompt turns up after all (Brave sometimes has it).
    if (found.kind === "inapp") {
      setHidden(false);
      return undefined;
    }
    const t = setTimeout(() => setHidden(false), 3000);
    return () => clearTimeout(t);
  }, []);

  if (!blocker || hidden || installed || (blocker.kind === "browser" && canPrompt)) return null;

  const hide = () => {
    try {
      sessionStorage.setItem(HIDE_KEY, "1");
    } catch {}
    setHidden(true);
  };

  const copy = async () => {
    const link = window.location.href;
    try {
      await navigator.clipboard.writeText(link);
    } catch {
      // Older in-app browsers: the hidden-textarea way.
      const box = document.createElement("textarea");
      box.value = link;
      box.setAttribute("readonly", "");
      box.style.position = "fixed";
      box.style.opacity = "0";
      document.body.appendChild(box);
      box.select();
      try {
        document.execCommand("copy");
      } catch {}
      box.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const ios = platform === "ios";
  const inApp = blocker.kind === "inapp";
  const where = blocker.name === "this app" ? "inside another app" : `inside ${blocker.name}`;

  return (
    <div className="inapp-notice" role="alertdialog" aria-labelledby="inapp-title" aria-describedby="inapp-text">
      <span className="inapp-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 8v5M12 16.5v.01" />
        </svg>
      </span>
      <div className="inapp-copy">
        <strong id="inapp-title">
          {inApp ? `Open in ${ios ? "Safari" : "Chrome"} to install our app` : `App install not supported in ${blocker.name}`}
        </strong>
        <p id="inapp-text">
          {inApp ? (
            <>You&apos;re viewing Hosur Basket {where}. Its browser can&apos;t install the app or download files. </>
          ) : (
            <>{blocker.name} can&apos;t install the Hosur Basket app. You can keep shopping here, or open this page in {ios ? "Safari" : "Chrome"} to install it. </>
          )}
          {ios ? (
            <>
              {inApp ? (
                <>Tap <b>⋯</b> or <b>Share</b> and choose <b>Open in Safari</b>.</>
              ) : (
                <>Copy the link and paste it in <b>Safari</b>.</>
              )}
            </>
          ) : (
            <>
              {inApp ? (
                <>Tap <b>Open in Chrome</b>, or the <b>⋮</b> menu → <b>Open in browser</b>.</>
              ) : (
                <>Tap <b>Open in Chrome</b>.</>
              )}
            </>
          )}
        </p>
        <div className="inapp-actions">
          {!ios ? (
            <a className="inapp-btn primary" href={openInChromeUrl()}>
              Open in Chrome
            </a>
          ) : null}
          <button type="button" className={`inapp-btn${ios ? " primary" : ""}`} onClick={copy}>
            {copied ? "Link copied ✓" : "Copy link"}
          </button>
        </div>
      </div>
      <button type="button" className="inapp-close" onClick={hide} aria-label="Close">
        ×
      </button>
    </div>
  );
}
