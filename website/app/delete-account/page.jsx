"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import BackLink from "@/components/BackLink";
import { useAuth } from "@/components/Providers";
import { api } from "@/lib/client-api";
import { rupees } from "@/lib/format";
import { BUSINESS } from "@/lib/business";

// Delete your account. Google Play requires this both inside the app (My
// Account → Delete account, which opens this page) and as a web link
// (hosurbasket.com/delete-account), so it is open without signing in: a
// visitor reads what happens and signs in to do it.
const REASONS = [
  "I don't use Hosur Basket any more",
  "I have another account",
  "Privacy concerns",
  "Problems with orders or delivery",
  "Other",
];

export default function DeleteAccountPage() {
  const { ready, signedIn, user, signOut } = useAuth();
  const [check, setCheck] = useState(null); // { canDelete, blockers, loyaltyPoints, walletBalance }
  const [checkError, setCheckError] = useState("");
  const [reason, setReason] = useState("");
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!signedIn) return;
    setCheck(null);
    setCheckError("");
    api
      .get("/auth/me/delete-check")
      .then(setCheck)
      .catch((err) => setCheckError(err.message || "Couldn't check your account. Please try again."));
  }, [signedIn]);

  async function remove(event) {
    event.preventDefault();
    if (typed.trim().toUpperCase() !== "DELETE" || busy) return;
    setBusy(true);
    setError("");
    try {
      await api.del("/auth/me", { confirm: "DELETE", reason });
      signOut();
      setDone(true);
      window.scrollTo({ top: 0 });
    } catch (err) {
      setError(err.message || "Couldn't delete your account. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="wrap wrap-narrow delete-account-page">
      <div className="cat-mobile-head acct-head">
        <BackLink href="/account" aria-label="Back" className="cat-mobile-btn">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M19 12H5M11 6l-6 6 6 6" />
          </svg>
        </BackLink>
        <h1 className="cat-mobile-title">Delete account</h1>
      </div>

      <header className="page-title">
        <h1>Delete your {BUSINESS.brand} account</h1>
        <p>You can delete your account and its personal data at any time.</p>
      </header>

      {done ? (
        <section className="panel legal-page" role="status">
          <h2>Your account has been deleted</h2>
          <p>
            Your name, phone number, email, photo, saved addresses, cart, wishlist and notification settings have
            been erased, and you have been signed out. Thank you for shopping with {BUSINESS.brand}.
          </p>
          <p>
            If you sign in with the same number again later, a new, empty account is created.
          </p>
          <p>
            <Link href="/" className="btn primary">Back to the home page</Link>
          </p>
        </section>
      ) : (
        <>
          <section className="panel legal-page">
            <h2>What gets deleted</h2>
            <ul>
              <li>Your name, mobile number, email address and profile photo</li>
              <li>Your saved delivery addresses and map locations</li>
              <li>Your cart, wishlist, notification settings and the devices registered for notifications</li>
              <li>Your loyalty points and referral code (they can&apos;t be used again)</li>
            </ul>

            <h2>What we keep, and why</h2>
            <ul>
              <li>
                Records of your past orders, invoices, payments and refunds, without the contact details on your
                account, because Indian tax and accounting law requires us to keep them (GST records for at least
                six years). They are not used to contact you.
              </li>
            </ul>

            <h2>Before you delete</h2>
            <ul>
              <li>Orders still in progress must be delivered, cancelled or refunded first.</li>
              <li>
                Money in your wallet is yours: use it on an order, or contact us to have it paid to your bank or
                UPI, before deleting.
              </li>
              <li>Deleting is permanent and can&apos;t be undone.</li>
            </ul>

            <h2>How to delete</h2>
            <ul>
              <li>
                <strong>In the app or website:</strong> sign in, open <strong>My Account → Delete account</strong>{" "}
                (this page), and confirm below.
              </li>
              <li>
                <strong>Can&apos;t sign in?</strong> Call or WhatsApp us on{" "}
                <a href={BUSINESS.phoneHref}>{BUSINESS.phone}</a>
                {BUSINESS.email ? (
                  <>
                    {" "}or email <a href={`mailto:${BUSINESS.email}`}>{BUSINESS.email}</a>
                  </>
                ) : null}{" "}
                from your registered number and ask us to delete your account. We do it within 7 days and
                confirm when it&apos;s done.
              </li>
            </ul>
            <p>
              See our <Link href="/privacy">Privacy Policy</Link> for more about how we handle your data.
            </p>
          </section>

          <section className="panel delete-account-action">
            {!ready ? (
              <p className="muted-line">Loading…</p>
            ) : !signedIn ? (
              <>
                <h2>Sign in to delete your account</h2>
                <p className="muted-line">We&apos;ll send a one-time code to your registered mobile number.</p>
                <Link href="/login?next=/delete-account" className="btn primary block lg">
                  Sign in to continue
                </Link>
              </>
            ) : checkError ? (
              <div className="notice error">{checkError}</div>
            ) : !check ? (
              <p className="muted-line">Checking your account…</p>
            ) : !check.canDelete ? (
              <>
                <h2>You can&apos;t delete your account yet</h2>
                {check.blockers.map((text) => (
                  <div key={text} className="notice warn">{text}</div>
                ))}
                <p className="delete-account-links">
                  <Link href="/orders" className="btn">My orders</Link>
                  <Link href="/account/wallet" className="btn">My wallet</Link>
                  <Link href="/support" className="btn">Contact us</Link>
                </p>
              </>
            ) : (
              <form onSubmit={remove}>
                <h2>Delete account +91 {user?.phone}</h2>
                {check.loyaltyPoints > 0 ? (
                  <div className="notice warn">
                    Your {check.loyaltyPoints} loyalty points will be lost.
                  </div>
                ) : null}
                {check.walletBalance > 0 ? (
                  <div className="notice warn">Wallet balance: {rupees(check.walletBalance)}</div>
                ) : null}

                <div className="field">
                  <label htmlFor="delete-reason">Why are you leaving? (optional)</label>
                  <select id="delete-reason" value={reason} onChange={(e) => setReason(e.target.value)}>
                    <option value="">Choose a reason</option>
                    {REASONS.map((r) => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                  </select>
                </div>

                <div className="field">
                  <label htmlFor="delete-confirm">
                    Type <strong>DELETE</strong> to confirm
                  </label>
                  <input
                    id="delete-confirm"
                    type="text"
                    autoComplete="off"
                    autoCapitalize="characters"
                    value={typed}
                    onChange={(e) => setTyped(e.target.value)}
                    placeholder="DELETE"
                  />
                </div>

                {error ? <div className="notice error">{error}</div> : null}

                <button
                  type="submit"
                  className="btn block lg delete-account-btn"
                  disabled={busy || typed.trim().toUpperCase() !== "DELETE"}
                >
                  {busy ? "Deleting…" : "Permanently delete my account"}
                </button>
                <p className="muted-line">
                  Changed your mind? <Link href="/account">Go back to My Account</Link>
                </p>
              </form>
            )}
          </section>
        </>
      )}
    </div>
  );
}
