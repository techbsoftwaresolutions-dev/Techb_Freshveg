"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { storeOpen } from "@/lib/launch";
import ComingSoonPage from "@/components/ComingSoonPage";
import { useAuth, useCart } from "@/components/Providers";
import DeliveryAreaPicker from "@/components/DeliveryAreaPicker";
import { api } from "@/lib/client-api";
import { rupees } from "@/lib/format";
import { pendingCoupon, forgetCoupon } from "@/lib/pending-coupon";
import { payWithRazorpay } from "@/lib/razorpay";
import SavedAddresses from "@/components/SavedAddresses";
import AfterHoursBanner from "@/components/AfterHoursBanner";
import ScanQrDialog from "@/components/ScanQrDialog";
import { useServiceability } from "@/lib/use-serviceability";

export default function CheckoutPage() {
  // Until the shop opens (13 November) /checkout shows the Coming soon banner.
  const [gate, setGate] = useState("pending");
  useEffect(() => { setGate(storeOpen() ? "open" : "locked"); }, []);
  if (gate === "pending") return null;
  if (gate === "locked") return <ComingSoonPage />;
  return <CheckoutInner />;
}

function CheckoutInner() {
  const router = useRouter();
  const cart = useCart();
  const { user, ready, signedIn, refreshUser } = useAuth();

  const [addressId, setAddressId] = useState(null);
  // No default: the customer picks how to pay before the order can be placed.
  const [method, setMethod] = useState("");
  const [upiTab, setUpiTab] = useState("razorpay");
  const [methods, setMethods] = useState(null);
  const [note, setNote] = useState("");
  const [placing, setPlacing] = useState(false);
  const [error, setError] = useState("");
  // "Scan QR": the placed order whose payment QR is open.
  // Kept in the tab's session storage, so a page refresh comes back to the
  // same QR instead of an empty checkout.
  const [qrOrderId, setQrOrderIdState] = useState(null);
  const setQrOrderId = useCallback((id) => {
    setQrOrderIdState(id);
    try {
      if (id) sessionStorage.setItem("hb-scan-qr-order", id);
      else sessionStorage.removeItem("hb-scan-qr-order");
    } catch {
      // Private mode: the QR still works, it just does not survive a refresh.
    }
  }, []);
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem("hb-scan-qr-order");
      if (saved) setQrOrderIdState(saved);
    } catch {
      // Ignore: nothing saved.
    }
  }, []);
  // Leaving an online payment unpaid: the order is dropped, its items go back
  // into the cart, and the customer stays on checkout to choose how to pay
  // again (unless the payment did land after all).
  const backToCart = useCallback(
    async (orderId, { quiet = false } = {}) => {
      let paid = false;
      try {
        paid = Boolean((await api.post(`/orders/${orderId}/abandon`)).paid);
      } catch {
        // The hourly clean-up drops it anyway; still take them to the cart.
      }
      await Promise.all([cart.refresh(), refreshUser()]).catch(() => {});
      if (paid) {
        router.push(`/orders/${orderId}?placed=1&paid=1`);
        return;
      }
      setPlacing(false);
      // Quiet: the customer switched to another payment method themselves,
      // so keep their new choice and show no error.
      if (quiet) return;
      setMethod("");
      setError("Payment not completed. Choose a payment method to place your order.");
    },
    [cart, refreshUser, router]
  );
  // Picking another payment method while a Scan QR is open: hide the QR and
  // drop its unpaid order, so the items are back in the cart for the new method.
  const switchFromQr = useCallback(() => {
    if (!qrOrderId) return;
    const id = qrOrderId;
    setQrOrderId(null);
    frozenSummary.current = null;
    backToCart(id, { quiet: true });
  }, [qrOrderId, setQrOrderId, backToCart]);
  const leaveQr = useCallback(
    async (paid) => {
      const id = qrOrderId;
      setQrOrderId(null);
      frozenSummary.current = null;
      if (!paid) return backToCart(id);
      await Promise.all([cart.refresh(), refreshUser()]).catch(() => {});
      router.push(`/orders/${id}?placed=1&paid=1`);
    },
    [cart, refreshUser, router, qrOrderId, setQrOrderId, backToCart]
  );
  const qrPaid = useCallback(() => leaveQr(true), [leaveQr]);

  // Coupon: a folded "Have a coupon code?" row; opens to a code box with the
  // Apply button on its right.
  const [couponOpen, setCouponOpen] = useState(false);
  const [couponCode, setCouponCode] = useState("");
  const [couponError, setCouponError] = useState("");
  const [couponBusy, setCouponBusy] = useState(false);

  useEffect(() => {
    if (ready && !signedIn) router.replace("/login?next=/checkout");
  }, [ready, signedIn, router]);

  const addresses = user?.addresses || [];
  const selectedAddress = addresses.find((a) => a.id === addressId) || null;
  const pincodeServiceable = useServiceability(selectedAddress ? [selectedAddress.pincode] : []);
  // The delivery area inside the pincode (see DeliveryAreaPicker): only the
  // store's listed areas can take an order.
  const [areaStatus, setAreaStatus] = useState("loading");
  const areaBlocked = Boolean(selectedAddress) && areaStatus !== "ok";
  const addressUnserviceable =
    (Boolean(selectedAddress) && pincodeServiceable(selectedAddress.pincode) === false) || areaStatus === "unserviceable";

  useEffect(() => {
    if (!addressId && addresses.length) {
      setAddressId((addresses.find((a) => a.isDefault) || addresses[0]).id);
    }
  }, [addresses, addressId]);

  // What this store actually accepts — cash on delivery, and UPI once the
  // store has a VPA configured in Admin → Stores. No static guesswork here,
  // so turning UPI on for a store needs no code change on this page.
  const storeId = cart.cart?.store?.id;
  const cartTotal = cart.summary?.total;
  useEffect(() => {
    if (!storeId || cartTotal == null) return;
    api
      .get("/payments/methods", { store: storeId, total: cartTotal })
      .then((data) => {
        const list = data.methods || [];
        setMethods(list);
        const upi = list.find((m) => m.key === "upi");
        // Default to whichever UPI route this store actually offers.
        if (upi) setUpiTab(upi.razorpay ? "razorpay" : "scan");
      })
      .catch(() => setMethods([]));
  }, [storeId, cartTotal]);

  // While a Scan QR payment is open the order summary is the one it was placed
  // with: the cart behind it is already the order, and reloads as empty.
  const frozenSummary = useRef(null);
  const summary = (qrOrderId && frozenSummary.current) || cart.summary;
  const appliedCoupon = (cart.offers?.applied || []).find((offer) => offer.code) || null;
  // A coupon picked on the home page ("Shop Now") is applied once, as soon as
  // the cart is here. If it doesn't fit this cart, the reason is shown in the
  // coupon box with the code already typed in.
  const autoCoupon = useRef(false);
  useEffect(() => {
    if (autoCoupon.current || !summary || !signedIn) return;
    const code = pendingCoupon();
    if (!code) return;
    autoCoupon.current = true;
    if (appliedCoupon?.code === code) {
      forgetCoupon();
      return;
    }
    cart
      .applyCoupon(code)
      .then(() => forgetCoupon())
      .catch((err) => {
        forgetCoupon();
        setCouponCode(code);
        setCouponError(err.message);
        setCouponOpen(true);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [summary, signedIn]);

  // Wallet: the balance held, and how much of it this order uses (server-capped).
  const walletBalance = user?.walletBalance || 0;
  const walletApplied = summary?.walletApplied || 0;
  const paidByWallet = walletApplied > 0 && (summary?.total || 0) <= 0;
  const [walletBusy, setWalletBusy] = useState(false);

  async function toggleWallet(on) {
    setWalletBusy(true);
    setError("");
    try {
      await cart.setWallet(on ? walletBalance : 0);
    } catch (err) {
      setError(err.message);
    } finally {
      setWalletBusy(false);
    }
  }

  // Nothing left to pay online once the wallet covers the order.
  useEffect(() => {
    if (paidByWallet && method !== "cod") setMethod("cod");
  }, [paidByWallet, method]);

  const couponSaving = appliedCoupon?.discount || 0;
  // Automatic offers keep their own row so the rows still add up to the total.
  const otherOfferSaving = Math.max(0, (summary?.offerDiscount || 0) - couponSaving);

  async function applyCoupon(event) {
    event.preventDefault();
    const value = couponCode.trim();
    if (!value) return;
    setCouponBusy(true);
    setCouponError("");
    try {
      await cart.applyCoupon(value);
      setCouponCode("");
      setCouponOpen(false);
    } catch (err) {
      // The engine says why ("Add ₹120 more to use this"), which is more
      // useful than a flat "invalid".
      setCouponError(err.message);
    } finally {
      setCouponBusy(false);
    }
  }

  // Order placed with "Scan QR": only the payment QR, until it is paid. Shown
  // even when the (now empty) cart reloads, and after a page refresh.
  // After a page refresh there is no summary to show beside the QR, so the
  // QR is shown on its own.
  if (qrOrderId && !frozenSummary.current) {
    return (
      <div className="wrap">
        <header className="page-title">
          <h1>Pay to place your order</h1>
        </header>
        <ScanQrDialog inline orderId={qrOrderId} onPaid={qrPaid} onClose={() => leaveQr(false)} />
      </div>
    );
  }

  if (!ready || !summary) {
    return (
      <div className="wrap">
        <div className="empty">Loading checkout…</div>
      </div>
    );
  }

  // Scan QR places the order the moment it is picked (when the order is
  // ready to place), so its QR can show straight away.
  const canPlace = Boolean(addressId) && !addressUnserviceable && !areaBlocked && summary?.meetsMinimum;
  async function placeOrder(choice) {
    const payMethod = choice?.method || method;
    const tab = choice?.tab || upiTab;
    const scan = payMethod === "upi" && tab === "scan";
    setPlacing(true);
    setError("");
    try {
      const { order } = await api.post("/orders", {
        cart: cart.cart.id,
        address: addressId,
        paymentMethod: payMethod,
        note,
        source: "web",
      });
      // Scan QR: show the order's own QR with the amount filled in.
      if (scan) {
        frozenSummary.current = cart.summary;
        setQrOrderId(order.id);
        setPlacing(false);
        return;
      }
      await Promise.all([cart.refresh(), refreshUser()]);

      // UPI through Razorpay: the order exists (awaiting payment), now open
      // the payment window. Paid: the order page. Closed unpaid: back to the
      // cart with the items, and the unpaid order is dropped.
      if (method === "upi" && upiTab === "razorpay") {
        let paid = false;
        try {
          paid = Boolean((await payWithRazorpay(order.id)).paid);
        } catch {
          paid = false;
        }
        if (paid) router.push(`/orders/${order.id}?placed=1&paid=1`);
        else await backToCart(order.id);
        return;
      }
      router.push(`/orders/${order.id}?placed=1`);
    } catch (err) {
      setError(err.message);
      setPlacing(false);
    }
  }

  const codMethod = methods?.find((m) => m.key === "cod");
  const upiMethod = methods?.find((m) => m.key === "upi");

  const steps = [
    { label: "Delivery address", short: "Address", done: Boolean(addressId) },
    { label: "Payment", short: "Payment", done: Boolean(method) },
    { label: "Review & place order", short: "Review", done: false },
  ];

  return (
    <div className="wrap">
      <header className="page-title">
        <h1>Checkout</h1>
      </header>

      <ol className="checkout-steps" aria-label="Checkout progress">
        {steps.map((step, index) => {
          const active = !step.done && steps.slice(0, index).every((s) => s.done);
          return (
            <li key={step.label} className={`checkout-step${step.done ? " done" : ""}${active ? " active" : ""}`}>
              <span className="num" aria-hidden="true">{step.done ? "\u2713" : index + 1}</span>
              <span className="step-label-full">{step.label}</span>
              <span className="step-label-short">{step.short}</span>
              {index < steps.length - 1 ? <span className="checkout-step-line" aria-hidden="true" /> : null}
            </li>
          );
        })}
      </ol>

      {error ? <p className="notice error">{error}</p> : null}

      <AfterHoursBanner />

      <div className="split cart">
        <div className="stack">
          <section className="panel">
            <div className="panel-head">
              <h3>
                <span className="step-num">1</span>
                Delivery address
              </h3>
            </div>

            {!addresses.length ? (
              <p className="notice warn" style={{ margin: "12px 0" }}>
                Add an address to continue.
              </p>
            ) : null}
            <SavedAddresses
              selectedId={addressId}
              onSelect={setAddressId}
              renderMap={(shown) => <DeliveryAreaPicker address={shown} onStatus={setAreaStatus} />}
            />
          </section>

          <section className="panel">
            <div className="panel-head">
              <h3>
                <span className="step-num">2</span>
                Payment method
              </h3>
            </div>

            {paidByWallet ? (
              <p className="muted-line">Your wallet balance covers this order — nothing more to pay.</p>
            ) : methods === null ? (
              <p className="muted-line">Loading payment options…</p>
            ) : (
              <div className="choice-list">
                {codMethod ? (
                  <label className={`choice choice-main${method === "cod" ? " on" : ""}`}>
                    <input
                      type="radio"
                      name="payment"
                      checked={method === "cod"}
                      onChange={() => {
                        setMethod("cod");
                        switchFromQr();
                      }}
                    />
                    <span className="choice-radio" aria-hidden="true" />
                    <span className="choice-copy">
                      <strong>Cash on delivery</strong>
                      <span>Pay the delivery partner</span>
                    </span>
                    {!codMethod.available ? <span className="pill accent">{codMethod.reason}</span> : null}
                  </label>
                ) : null}

                {upiMethod?.razorpay ? (
                  <label className={`choice choice-main${method === "upi" && upiTab === "razorpay" ? " on" : ""}`}>
                    <input
                      type="radio"
                      name="payment"
                      checked={method === "upi" && upiTab === "razorpay"}
                      onChange={() => {
                        setMethod("upi");
                        setUpiTab("razorpay");
                        switchFromQr();
                      }}
                    />
                    <span className="choice-radio" aria-hidden="true" />
                    <span className="choice-copy">
                      <strong>
                        Pay with Razorpay
                        <span className="pill accent choice-tag">Recommended</span>
                      </strong>
                      <span>UPI, cards &amp; netbanking</span>
                    </span>
                  </label>
                ) : null}

                {upiMethod?.manual ? (
                  <>
                    <label className={`choice choice-main${method === "upi" && upiTab === "scan" ? " on" : ""}`}>
                      <input
                        type="radio"
                        name="payment"
                        checked={method === "upi" && upiTab === "scan"}
                        disabled={Boolean(qrOrderId) || placing}
                        onChange={() => {
                          setMethod("upi");
                          setUpiTab("scan");
                          if (canPlace && !qrOrderId) placeOrder({ method: "upi", tab: "scan" });
                        }}
                      />
                      <span className="choice-radio" aria-hidden="true" />
                      <span className="choice-copy">
                        <strong>Scan QR</strong>
                        <span>Scan with GPay, PhonePe or any UPI app</span>
                      </span>
                    </label>
                  </>
                ) : null}
              </div>
            )}

            {method === "upi" && upiTab === "razorpay" && upiMethod?.razorpay ? (
              <p className="notice info" style={{ marginTop: 14, marginBottom: 0 }}>
                A secure Razorpay window opens when you place the order. Choose your UPI app, pay{" "}
                {rupees(summary.total)}, and your order is confirmed automatically.
              </p>
            ) : null}

            {qrOrderId ? (
              <ScanQrDialog inline orderId={qrOrderId} onPaid={qrPaid} onClose={() => leaveQr(false)} />
            ) : method === "upi" && upiTab === "scan" ? (
              <p className="notice info" style={{ marginTop: 14, marginBottom: 0 }}>
                {placing
                  ? "Making your QR…"
                  : canPlace
                    ? "Couldn't make the QR. Tap Place order to try again."
                    : `Add your address first; the QR with ${rupees(summary.total)} filled in then appears here.`}
              </p>
            ) : null}
          </section>

          <section className="panel">
            <div className="panel-head">
              <h3>
                <span className="step-num">3</span>
                <span className="nowrap-title">Delivery instructions</span> <span className="panel-head-note">Optional</span>
              </h3>
            </div>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Ring the bell twice"
            />
          </section>
        </div>

        <div className="sticky">
          <div className="panel">
            <h3>Order summary</h3>
            <div className="bill">
              <div className="bill-row">
                <span className="label">
                  {summary.itemCount} item{summary.itemCount === 1 ? "" : "s"}
                </span>
                <span>{rupees(summary.subtotal)}</span>
              </div>
              {couponSaving > 0 ? (
                <div className="bill-row save-row">
                  <span className="label">Coupon ({appliedCoupon.code})</span>
                  <span>− {rupees(couponSaving)}</span>
                </div>
              ) : null}
              {otherOfferSaving > 0 ? (
                <div className="bill-row save-row">
                  <span className="label">Offers</span>
                  <span>− {rupees(otherOfferSaving)}</span>
                </div>
              ) : null}
              <div className={`bill-row${summary.deliveryFree ? " save-row" : ""}`}>
                <span className="label">Delivery</span>
                <span>{summary.deliveryFree ? "FREE" : rupees(summary.deliveryCharge)}</span>
              </div>
              {/* Every charge in the total is listed, so the rows add up to it. */}
              {summary.packagingCharge > 0 ? (
                <div className="bill-row">
                  <span className="label">Packaging</span>
                  <span>{rupees(summary.packagingCharge)}</span>
                </div>
              ) : null}
              {summary.roundOff ? (
                <div className="bill-row">
                  <span className="label">Round off</span>
                  <span>{rupees(summary.roundOff, { decimals: true })}</span>
                </div>
              ) : null}
              <div className="co-coupon">
                {appliedCoupon ? (
                  <div className="co-coupon-applied">
                    <span className="co-coupon-icon" aria-hidden="true">%</span>
                    <span className="co-coupon-text">
                      <strong>{appliedCoupon.code}</strong> applied
                      {appliedCoupon.discount ? <em> · you save {rupees(appliedCoupon.discount)}</em> : null}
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
                      aria-expanded={couponOpen}
                      onClick={() => setCouponOpen((open) => !open)}
                    >
                      <span className="co-coupon-icon" aria-hidden="true">%</span>
                      <span>Have a coupon code?</span>
                      <svg className="co-coupon-chev" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="m6 9 6 6 6-6" />
                      </svg>
                    </button>
                    {couponOpen ? (
                      <form className="co-coupon-form" onSubmit={applyCoupon}>
                        <input
                          type="text"
                          value={couponCode}
                          onChange={(e) => setCouponCode(e.target.value.toUpperCase().replace(/\s/g, ""))}
                          placeholder="Enter coupon code"
                          aria-label="Coupon code"
                          autoComplete="off"
                          spellCheck={false}
                          autoFocus
                        />
                        <button className="co-coupon-apply" disabled={!couponCode.trim() || couponBusy}>
                          {couponBusy ? "…" : "Apply"}
                        </button>
                      </form>
                    ) : null}
                    {couponError ? <p className="co-coupon-error" role="alert">{couponError}</p> : null}
                  </>
                )}
              </div>
              {walletBalance > 0 || walletApplied > 0 ? (
                <label className={`co-wallet${walletApplied > 0 ? " on" : ""}`}>
                  <input
                    type="checkbox"
                    checked={walletApplied > 0}
                    disabled={walletBusy}
                    onChange={(e) => toggleWallet(e.target.checked)}
                  />
                  <span className="co-wallet-text">
                    <strong>Use wallet balance</strong>
                    <em>
                      {walletApplied > 0
                        ? `${rupees(walletApplied)} used · ${rupees(Math.max(0, walletBalance - walletApplied))} left`
                        : `${rupees(walletBalance)} available`}
                    </em>
                  </span>
                </label>
              ) : null}
              {walletApplied > 0 ? (
                <div className="bill-row save-row">
                  <span className="label">Wallet</span>
                  <span>− {rupees(walletApplied)}</span>
                </div>
              ) : null}
              <div className="bill-row total">
                <span>{paidByWallet ? "Paid from wallet" : method === "cod" ? "Pay on delivery" : "To pay"}</span>
                <span>{rupees(summary.total)}</span>
              </div>
              {couponSaving > 0 ? (
                <p className="co-saved">You saved {rupees(couponSaving)} with {appliedCoupon.code}</p>
              ) : null}
            </div>

            {summary.cashbackEarned > 0 ? (
              <p className="notice save" style={{ marginTop: 14, marginBottom: 0 }}>
                {rupees(summary.cashbackEarned)} cashback after delivery.
              </p>
            ) : null}

            {/* Say why the button is disabled rather than leave it grey. */}
            {!summary.meetsMinimum ? (
              <p className="notice warn" style={{ marginTop: 14, marginBottom: 0 }}>
                Minimum order is {rupees(summary.minOrderValue)} — add {rupees(summary.shortfallToMinimum)} more
                to place this order.
              </p>
            ) : !addressId ? (
              <p className="notice warn" style={{ marginTop: 14, marginBottom: 0 }}>
                Add an address to place your order.
              </p>
            ) : addressUnserviceable || areaStatus === "outside" ? (
              <p className="notice error" style={{ marginTop: 14, marginBottom: 0 }}>
                Sorry, we can&apos;t deliver to your location. Move the pin into a delivery area, or choose another address.
              </p>
            ) : areaStatus === "unsaved" ? (
              <p className="notice warn" style={{ marginTop: 14, marginBottom: 0 }}>
                Tap “Save location” on the map to place your order.
              </p>
            ) : areaStatus === "choose" ? (
              <p className="notice warn" style={{ marginTop: 14, marginBottom: 0 }}>
                Select your delivery area to place your order.
              </p>
            ) : areaStatus === "mismatch" ? (
              <p className="notice warn" style={{ marginTop: 14, marginBottom: 0 }}>
                Your pin is in a different area — select that area, or move the pin.
              </p>
            ) : !method && !paidByWallet ? (
              <p className="notice warn" style={{ marginTop: 14, marginBottom: 0 }}>
                Choose a payment method to place your order.
              </p>
            ) : null}

            {/* The delivery rule for the chosen area, just before paying:
                "₹40 delivery below ₹49 — add ₹9 more for free delivery". */}
            {addressId && !areaBlocked ? <DeliveryRuleNote summary={summary} /> : null}

            <div className="co-note">
              <svg viewBox="0 0 32 32" width="18" height="18" aria-hidden="true" focusable="false"><path fill="currentColor" d="M16.02 3.2A12.65 12.65 0 0 0 5.12 22.27L3.4 28.6l6.48-1.7a12.63 12.63 0 1 0 6.14-23.7Zm0 22.96c-1.91 0-3.78-.51-5.42-1.48l-.39-.23-3.85 1.01 1.03-3.75-.25-.4a10.26 10.26 0 1 1 8.88 4.85Zm5.63-7.69c-.31-.16-1.82-.9-2.1-1-.29-.1-.5-.15-.71.16-.21.32-.8 1-.98 1.21-.18.21-.36.24-.67.08-.31-.16-1.31-.48-2.5-1.52-.92-.82-1.54-1.83-1.72-2.14-.18-.32-.02-.49.14-.65.14-.14.31-.36.47-.53.16-.18.21-.31.31-.52.11-.21.06-.4-.03-.56-.08-.16-.71-1.71-.97-2.34-.25-.61-.51-.53-.7-.54h-.6c-.21 0-.55.08-.84.4-.29.32-1.1 1.06-1.1 2.59s1.12 3 1.28 3.21c.15.21 2.2 3.36 5.33 4.71.75.32 1.33.51 1.78.65.75.24 1.43.21 1.97.13.6-.09 1.82-.74 2.08-1.45.25-.71.25-1.32.18-1.45-.08-.13-.29-.21-.6-.37Z" /></svg>
              <span className="co-long">Get live WhatsApp updates for order confirmation, tracking and arrival.</span>
              <span className="co-short">Live WhatsApp order updates</span>
            </div>

            <button
              className="co-place"
              disabled={!addressId || addressUnserviceable || areaBlocked || !summary.meetsMinimum || (!method && !paidByWallet) || placing || Boolean(qrOrderId)}
              onClick={() => placeOrder()}
            >
              <span>{qrOrderId ? "Scan the QR to pay" : placing ? "Placing order…" : method === "upi" && upiTab === "razorpay" ? "Pay & place order" : "Place order"}</span>
              <i aria-hidden="true"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg></i>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// One line above "Place order" saying what delivery costs for this area and
// order: free, free because the order is big enough, or the charge and how
// much more to add for free delivery.
function DeliveryRuleNote({ summary }) {
  const base = summary?.baseDeliveryCharge ?? summary?.deliveryCharge ?? 0;
  const threshold = summary?.freeDeliveryThreshold || 0;
  const area = summary?.deliveryArea ? ` to ${summary.deliveryArea}` : "";
  const r = (paise) => `₹${Math.round((paise || 0) / 100)}`;
  let tone = "save";
  let text;
  let short; // one line on phones
  if (base <= 0) {
    text = `🚚 Free delivery${area} on every order.`;
    short = "🚚 Free delivery";
  } else if (summary?.deliveryFree) {
    text = `🎉 Free delivery${area} — your order is above ${r(threshold)}. (Orders below ${r(threshold)} pay ${r(base)} delivery.)`;
    short = `🎉 Free delivery (above ${r(threshold)})`;
  } else if (threshold > 0) {
    tone = "warn";
    text = `🚚 Delivery charge${area} is ${r(base)} for orders below ${r(threshold)}. Add ${r(summary.amountToFreeDelivery)} more for free delivery.`;
    short = `🚚 ${r(base)} delivery charge · add ${r(summary.amountToFreeDelivery)} for free`;
  } else {
    tone = "warn";
    text = `🚚 Delivery charge${area} is ${r(base)}.`;
    short = `🚚 Delivery charge ${r(base)}`;
  }
  return (
    <p className={`notice ${tone} co-delivery-rule`} role="status" title={text} style={{ marginTop: 14, marginBottom: 0 }}>
      <span className="co-long">{text}</span>
      <span className="co-short">{short}</span>
    </p>
  );
}
