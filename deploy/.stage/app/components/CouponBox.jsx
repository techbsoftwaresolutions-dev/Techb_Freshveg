"use client";

import { useState } from "react";
import { useCart } from "./Providers";
import { rupees } from "@/lib/format";

// "Have a coupon code?" — where customers enter a coupon. It lives in the cart
// (the cart page and the cart beside the shelf); checkout only shows the
// applied one. Open by default so the box is seen; the row folds it away.
export default function CouponBox({ defaultOpen = true }) {
  const cart = useCart();
  const [open, setOpen] = useState(defaultOpen);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const applied = (cart.offers?.applied || []).find((offer) => offer.code) || null;

  async function apply(event) {
    event.preventDefault();
    const value = code.trim();
    if (!value) return;
    setBusy(true);
    setError("");
    try {
      await cart.applyCoupon(value);
      setCode("");
    } catch (err) {
      // The engine says why ("Add ₹120 more to use this").
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="co-coupon coupon-box">
      {applied ? (
        <div className="co-coupon-applied">
          <span className="co-coupon-icon" aria-hidden="true">%</span>
          <span className="co-coupon-text">
            <strong>{applied.code}</strong> applied
            {applied.discount ? <em> · you save {rupees(applied.discount)}</em> : null}
          </span>
          <button type="button" className="co-coupon-remove" onClick={() => cart.removeCoupon().catch(() => {})}>
            Remove
          </button>
        </div>
      ) : (
        <>
          <button
            type="button"
            className="co-coupon-toggle"
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
          >
            <span className="co-coupon-icon" aria-hidden="true">%</span>
            <span>Have a coupon code?</span>
            <svg className="co-coupon-chev" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>
          {open ? (
            <form className="co-coupon-form" onSubmit={apply}>
              <input
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase().replace(/\s/g, ""))}
                placeholder="Enter coupon code"
                aria-label="Coupon code"
                autoComplete="off"
                spellCheck={false}
              />
              <button className="co-coupon-apply" disabled={!code.trim() || busy}>
                {busy ? "…" : "Apply"}
              </button>
            </form>
          ) : null}
          {error ? <p className="co-coupon-error" role="alert">{error}</p> : null}
        </>
      )}
    </div>
  );
}
