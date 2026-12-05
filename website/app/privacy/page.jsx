import Link from "next/link";

export const metadata = {
  title: "Privacy Policy",
  description: "How Hosur Basket collects, uses and protects your personal information.",
  alternates: { canonical: "/privacy" },
};

const EFFECTIVE_DATE = "4 December 2026";

export default function PrivacyPage() {
  return (
    <div className="wrap">
      <header className="page-title">
        <h1>Privacy Policy</h1>
        <p>Effective {EFFECTIVE_DATE}</p>
      </header>

      <section className="panel legal-page">
        <h2>1. What we collect</h2>
        <p>
          Your mobile number (to sign you in with a one-time code), your name and, if you add it, your
          email; the delivery addresses you save, including a map location if you pick one; and your
          orders, payments, returns, wallet and loyalty activity.
        </p>

        <h2>2. How we use it</h2>
        <p>
          To sign you in, deliver your orders, take payment, send order updates (by SMS, WhatsApp or
          in the app), handle returns and support requests, and prevent misuse of the service.
        </p>

        <h2>3. Who we share it with</h2>
        <p>
          Only what each needs to do their part: our delivery team gets your name, address and phone for
          your order; our payment partner processes online payments (we don&apos;t store your card or UPI
          details); and messaging providers deliver codes and order updates. We use Google Analytics to
          understand how the site is used. We don&apos;t sell your information.
        </p>

        <h2>4. How long we keep it</h2>
        <p>
          For as long as your account is open, and afterwards only as long as needed for orders, accounts
          and tax records the law requires us to keep.
        </p>

        <h2>5. Your choices</h2>
        <p>
          You can update your name, email and addresses from your account. To ask for a copy of your data
          or to close your account, <Link href="/contact">contact us</Link>.
        </p>

        <h2>6. Changes</h2>
        <p>
          If we change this policy, we update the effective date above. See also our{" "}
          <Link href="/terms">Terms &amp; Conditions</Link>.
        </p>
      </section>
    </div>
  );
}
