"use client";

import Link from "next/link";
import { MorphingSquare } from "@/components/ui/morphing-square";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useAuth, useStore } from "@/components/Providers";
import { api } from "@/lib/client-api";
import { rupees, when } from "@/lib/format";
import StatusPill from "@/components/StatusPill";
import AccountMobile, { AccountHead } from "@/components/AccountMobile";
import SavedAddresses from "@/components/SavedAddresses";
import ReferralPanel from "@/components/ReferralPanel";
import { shareInvite } from "@/lib/referral";

export default function AccountPage() {
  const router = useRouter();
  const { user, ready, signedIn, signOut } = useAuth();
  const { store, pincode } = useStore();
  const [shared, setShared] = useState(false);

  useEffect(() => {
    if (ready && !signedIn) router.replace("/login?next=/account");
  }, [ready, signedIn, router]);

  async function shareReferral(code) {
    const result = await shareInvite(code);
    if (result === "copied") {
      setShared(true);
      setTimeout(() => setShared(false), 2000);
    }
  }

  const [recentOrders, setRecentOrders] = useState(null);
  useEffect(() => {
    if (!signedIn) return;
    api
      .get("/orders/mine", { limit: 3 })
      .then((data) => setRecentOrders(data.items || []))
      .catch(() => setRecentOrders([]));
  }, [signedIn]);

  if (!ready || !user) {
    return (
      <div className="wrap acct-page">
        <AccountHead settings={false} />
        <div className="page-loading"><MorphingSquare message="Loading your account…" /></div>
      </div>
    );
  }

  const initials = (user.name || "?")
    .trim()
    .split(/\s+/)
    .map((part) => part[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  const handleSignOut = () => {
    signOut();
    router.push("/");
  };

  return (
    <div className="wrap acct-page">
      {/* Phone layout: same data and handlers, arranged for a small screen. */}
      <AccountMobile
        user={user}
        initials={initials}
        store={store}
        pincode={pincode}
        recentOrders={recentOrders}
        shared={shared}
        onShare={shareReferral}
        onSignOut={handleSignOut}
      />

      {/* Desktop dashboard, unchanged — hidden on phones. */}
      <div className="acct-d">
      <header className="page-title">
        <h1>My Account</h1>
      </header>

      <section className="account-hero">
        <span className="avatar" aria-hidden="true">{initials}</span>
        <div className="account-hero-copy">
          <strong>{user.name || "Add your name"}</strong>
          <span>
            +91 {user.phone}
            {user.email ? ` · ${user.email}` : ""}
          </span>
        </div>
        <button
          type="button"
          className="btn sm account-signout"
          onClick={handleSignOut}
        >
          Sign out
        </button>
      </section>

      <div className="stat-tiles">
        <Link href="/account/wallet" className="stat-tile stat-tile-link">
          <span>Wallet balance</span>
          <strong>{rupees(user.walletBalance)}</strong>
          <em>View history →</em>
        </Link>
        <div className="stat-tile">
          <span>Loyalty points</span>
          <strong>{user.loyaltyPoints ?? 0}</strong>
          <em>100 points = ₹10 off</em>
        </div>
        <div className="stat-tile">
          <span>Delivery location</span>
          <strong>{pincode || store?.address?.city || "Not set"}</strong>
          {store?.name ? <em>{store.name}</em> : null}
        </div>
      </div>

      {user.referralCode ? <ReferralPanel code={user.referralCode} /> : null}

      <div className="split cart">
        <section className="panel">
          <div className="panel-head">
            <h3>Recent orders</h3>
            <Link href="/orders" className="section-link">
              View all →
            </Link>
          </div>

          {recentOrders === null ? (
            <p className="muted-line">Loading…</p>
          ) : recentOrders.length ? (
            <div className="list-rows">
              {recentOrders.map((order) => (
                <Link key={order.id} href={`/orders/${order.id}`} className="list-row">
                  <span className="list-row-main">
                    <strong className="tabular">{order.code}</strong>
                    <span>{when(order.placedAt)}</span>
                  </span>
                  <span className="list-row-side">
                    <strong>{rupees(order.pricing?.total)}</strong>
                    <StatusPill status={order.status} />
                  </span>
                </Link>
              ))}
            </div>
          ) : (
            <p className="muted-line">No orders yet — when you place one it will show up here.</p>
          )}
        </section>

        <section className="panel">
          <div className="panel-head">
            <h3>Saved addresses</h3>
          </div>
          <SavedAddresses />
        </section>
      </div>

      <section className="panel account-more">
        <div className="panel-head">
          <h3>More</h3>
        </div>
        <div className="list-rows">
          <Link href="/account/edit" className="list-row">
            <span className="list-row-main">
              <strong>Edit profile</strong>
              <span>Update your name and email</span>
            </span>
          </Link>
          <Link href="/account/notifications" className="list-row">
            <span className="list-row-main">
              <strong>Notifications</strong>
              <span>Order updates, offers, sound and your devices</span>
            </span>
          </Link>
          <Link href="/privacy" className="list-row">
            <span className="list-row-main">
              <strong>Privacy Policy</strong>
            </span>
          </Link>
          <Link href="/terms" className="list-row">
            <span className="list-row-main">
              <strong>Terms &amp; Conditions</strong>
            </span>
          </Link>
          <Link href="/refund-policy" className="list-row">
            <span className="list-row-main">
              <strong>Cancellation &amp; Refund Policy</strong>
            </span>
          </Link>
          <Link href="/delete-account" className="list-row">
            <span className="list-row-main">
              <strong style={{ color: "var(--danger)" }}>Delete account</strong>
              <span>Permanently delete your account and personal data</span>
            </span>
          </Link>
        </div>
      </section>
      </div>
    </div>
  );
}
