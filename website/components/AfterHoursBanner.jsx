"use client";

import { useStore } from "./Providers";
import { useApi } from "@/lib/use-api";

// "Ordering after 7 pm? No problem." — the website's version of the app's
// after-hours notice. Shown once the store's order cut-off has passed (and
// overnight until the morning run): orders are still taken, and go out first
// thing in the morning. Re-checked every minute, so it appears at the cut-off
// and goes away in the morning without a reload.
//
// `compact` is the slimmer one-line form used on the checkout page.
export default function AfterHoursBanner({ compact = false }) {
  const { storeId, ready } = useStore() || {};
  const { data } = useApi("/storefront/after-hours", storeId ? { store: storeId } : undefined, {
    refreshMs: 60000,
    enabled: ready !== false,
  });

  const info = data?.afterHours;
  if (!info || data?.isOpen === false) return null;

  return (
    <div className={`after-hours-banner${compact ? " compact" : ""}`} role="status">
      <span className="after-hours-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 3v2M5.6 5.6l1.4 1.4M3 12h2M19 12h2M17 7l1.4-1.4" />
          <path d="M7 16a5 5 0 0 1 10 0" />
          <path d="M3 20h18" />
        </svg>
      </span>
      <div className="after-hours-text">
        <strong>
          You can still order now — delivery is {info.when}
        </strong>
        {compact ? null : <span>{info.message}</span>}
      </div>
      <span className="after-hours-pill" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
        Orders open
      </span>
    </div>
  );
}
