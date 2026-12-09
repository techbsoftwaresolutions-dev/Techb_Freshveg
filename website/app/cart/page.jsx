"use client";

import { gateCheckout } from "@/lib/launch";
import Link from "next/link";
import { MorphingSquare } from "@/components/ui/morphing-square";
import FreeDeliveryProgress from "@/components/FreeDeliveryProgress";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { useAuth, useCart, useStore } from "@/components/Providers";
import { api } from "@/lib/client-api";
import AddToCart from "@/components/AddToCart";
import EmptyHero from "@/components/EmptyHero";
import ConfirmDialog from "@/components/ConfirmDialog";
import CouponBox from "@/components/CouponBox";
import { rupees } from "@/lib/format";

export default function CartPage() {
  const cart = useCart();
  const { signedIn } = useAuth();
  const router = useRouter();
  const { store } = useStore();
  const billRef = useRef(null);

  const [clearOpen, setClearOpen] = useState(false);
  const [clearing, setClearing] = useState(false);

  const summary = cart.summary;

  if (!cart.cart) {
    return (
      <div className="wrap">
        <div className="page-loading"><MorphingSquare message="Loading your cart…" /></div>
      </div>
    );
  }

  if (!cart.items.length) {
    return (
      <div className="wrap">
        <EmptyHero before="Your" word="cart" after="is empty" />
      </div>
    );
  }

  // Empties the cart through the API's own "clear" and re-reads it.
  async function clearCart() {
    setClearing(true);
    try {
      await api.del("/cart", { store: store?.id });
    } catch {
      // fall through — the refresh below shows what the cart really holds
    }
    await cart.refresh();
    setClearing(false);
    setClearOpen(false);
  }

  const checkout = () => { if (gateCheckout()) return; router.push(signedIn ? "/checkout" : "/login?next=/checkout"); };
  const itemCount = cart.items.length;

  return (
    <div className="wrap cart-page">
      <header className="page-title cart-title">
        <div>
          <h1>My Cart</h1>
          <p>
            {itemCount} item{itemCount === 1 ? "" : "s"}
          </p>
        </div>
        <button type="button" className="cart-clear" onClick={() => setClearOpen(true)}>
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 12.5h9l1-12.5" />
          </svg>
          Clear Cart
        </button>
      </header>

      <div className="split cart">
        <div className="stack">
          <FreeDeliveryProgress variant="inline" />

          {cart.unavailable.length ? (
            <p className="notice error">
              {cart.unavailable.length} item{cart.unavailable.length === 1 ? "" : "s"} went out of stock
              and won&apos;t be ordered.
            </p>
          ) : null}

          <div className="panel cart-lines">
            {cart.items.map((item) => (
              <div key={item.itemId} className="cart-line">
                <div className="cart-line-media">{item.image ? <img src={item.image} alt="" /> : null}</div>

                <div className="cart-line-info">
                  <strong>{item.name}</strong>
                  <span className="cart-line-pack">{item.variantName || item.unit}</span>
                  <span className="cart-line-price">
                    {rupees(item.pricing?.payable ?? item.sellingPrice)}
                    {item.pricing?.discount > 0 ? <span className="mrp">{rupees(item.pricing.lineTotal)}</span> : null}
                  </span>
                  {!item.inStock ? <span className="pill danger">Only {item.available} left</span> : null}
                </div>

                <div className="cart-line-qty">
                  <AddToCart variantId={item.variant} />
                </div>

                <button
                  type="button"
                  className="cart-line-remove"
                  onClick={() => cart.remove(item.variant).catch(() => {})}
                  aria-label={`Remove ${item.name}`}
                >
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 12.5h9l1-12.5" />
                  </svg>
                </button>
              </div>
            ))}
          </div>

          <Link href="/" className="continue-link">
            ← Continue shopping
          </Link>
        </div>

        <div className="sticky stack">
          {/* Coupons are entered here (checkout only shows the applied one). */}
          <div className="panel coupon-card">
            {cart.offers.applied.some((o) => !o.code) ? (
              <div className="applied-offers">
                {cart.offers.applied.filter((o) => !o.code).map((offer) => (
                  <div key={offer.id} className="applied-offer">
                    <span>
                      {offer.title}
                      {offer.discount ? ` — ${rupees(offer.discount)}` : ""}
                    </span>
                  </div>
                ))}
              </div>
            ) : null}
            <CouponBox />
          </div>

          <div className="panel bill-card" id="bill" ref={billRef}>
            <h3>Bill details</h3>
            <div className="bill">
              <Row label="Item total" value={rupees(summary.mrpTotal)} />
              {summary.catalogueSavings > 0 ? (
                <Row label="Product discount" value={`− ${rupees(summary.catalogueSavings)}`} save />
              ) : null}
              {summary.offerDiscount > 0 ? (
                <Row label="Offer discount" value={`− ${rupees(summary.offerDiscount)}`} save />
              ) : null}
              <Row
                label="Delivery fee"
                value={summary.deliveryFree ? "FREE" : rupees(summary.deliveryCharge)}
                save={summary.deliveryFree}
              />
              {summary.packagingCharge > 0 ? <Row label="Packaging" value={rupees(summary.packagingCharge)} /> : null}
              {summary.roundOff !== 0 ? (
                <Row label="Round off" value={rupees(summary.roundOff, { decimals: true })} />
              ) : null}
              <div className="bill-row total">
                <span>To pay</span>
                <span>{rupees(summary.total)}</span>
              </div>
            </div>

            {summary.totalSavings > 0 ? (
              <p className="savings-banner">You save {rupees(summary.totalSavings)} on this order</p>
            ) : null}

            {!summary.meetsMinimum ? (
              <p className="notice warn" style={{ marginTop: 14, marginBottom: 0 }}>
                Minimum order is {rupees(summary.minOrderValue)} — add {rupees(summary.shortfallToMinimum)} more.
              </p>
            ) : null}

            <button
              className="btn primary block lg bill-checkout"
              style={{ marginTop: 16 }}
              disabled={!summary.meetsMinimum}
              onClick={checkout}
            >
              {signedIn ? "Proceed to checkout" : "Sign in to checkout"}
            </button>
          </div>
        </div>
      </div>

      {/* Phone: the total and the way forward stay in reach at the bottom. */}
      <div className="cart-bar">
        <div className="cart-bar-total">
          <strong>{rupees(summary.total)}</strong>
          <span>
            {itemCount} item{itemCount === 1 ? "" : "s"} ·{" "}
            <button type="button" onClick={() => billRef.current?.scrollIntoView({ behavior: "smooth", block: "center" })}>
              View details
            </button>
          </span>
        </div>
        <button type="button" className="cart-bar-cta" disabled={!summary.meetsMinimum} onClick={checkout}>
          <span className="cta-full">{signedIn ? "Proceed to checkout" : "Sign in to checkout"}</span>
          <span className="cta-short">{signedIn ? "Checkout" : "Sign in"}</span>
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m9 5 7 7-7 7" />
          </svg>
        </button>
      </div>
      <ConfirmDialog
        open={clearOpen}
        title="Clear your cart?"
        message="All items will be removed from your cart. This can't be undone."
        confirmLabel="Yes, clear cart"
        cancelLabel="Keep items"
        busy={clearing}
        onConfirm={clearCart}
        onCancel={() => setClearOpen(false)}
      />
    </div>
  );
}

function Row({ label, value, save }) {
  return (
    <div className={`bill-row${save ? " save-row" : ""}`}>
      <span className="label">{label}</span>
      <span>{value}</span>
    </div>
  );
}
