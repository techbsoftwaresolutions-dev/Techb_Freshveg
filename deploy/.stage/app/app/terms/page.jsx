import Link from "next/link";
import LegalContact from "@/components/LegalContact";
import { BUSINESS, LEGAL_UPDATED } from "@/lib/business";

export const metadata = {
  title: "Terms & Conditions",
  description: "The terms and conditions for shopping on Hosur Basket.",
  alternates: { canonical: "/terms" },
};

export default function TermsPage() {
  return (
    <div className="wrap">
      <header className="page-title">
        <h1>Terms &amp; Conditions</h1>
        <p>Last updated {LEGAL_UPDATED}</p>
      </header>

      <section className="panel legal-page">
        <p>
          These terms govern your use of the {BUSINESS.brand} website and mobile app (the &ldquo;service&rdquo;),
          run by {BUSINESS.legalName}, {BUSINESS.address}, and every order you place with us. By creating an
          account, browsing or placing an order you agree to them, together with our{" "}
          <Link href="/privacy">Privacy Policy</Link> and{" "}
          <Link href="/refund-policy">Cancellation &amp; Refund Policy</Link>. If you don&apos;t agree, please
          don&apos;t use the service.
        </p>

        <h2>1. Eligibility and your account</h2>
        <p>
          You must be 18 or older to create an account and place orders. You sign in with a one-time code sent
          to your mobile number; there is no password, so keep your phone and the codes sent to it to yourself.
          Keep your name, email and addresses accurate. You are responsible for orders placed from your account.
        </p>

        <h2>2. Products, prices and availability</h2>
        <p>
          Prices are in Indian Rupees and include applicable taxes unless shown otherwise. Fresh produce is
          natural: size, colour and weight can vary a little from the pictures, and items sold by weight may be
          slightly over or under the stated weight. We try to keep listings, prices and stock accurate, but
          mistakes can happen; if an item is priced or described wrongly we may cancel it and refund you.
        </p>

        <h2>3. Orders</h2>
        <p>
          Placing an order is an offer to buy at the price shown at checkout. The order is accepted when we
          confirm it. We may decline or cancel an order (or part of it), for example if an item is out of stock,
          the address is outside our delivery area, there is a pricing error, or we suspect fraud or misuse. Any
          amount you paid for a cancelled item is refunded as described in our{" "}
          <Link href="/refund-policy">Cancellation &amp; Refund Policy</Link>.
        </p>

        <h2>4. Delivery</h2>
        <p>
          We deliver to the areas and in the time slots shown for your pincode. Delivery times are estimates and
          can be affected by weather, traffic or events outside our control. Someone should be available to
          receive the order; if nobody is available after we try to reach you, we may cancel the order. Please
          check the items when they are delivered.
        </p>

        <h2>5. Payments</h2>
        <p>
          You can pay online (UPI, cards, net banking, through our payment partner Razorpay), by scanning our
          UPI QR code, from your wallet, or by cash on delivery where offered. Online payments are processed by
          our payment partner; we don&apos;t see or store your card or UPI details.
        </p>

        <h2>6. Cancellations, returns and refunds</h2>
        <p>
          You can cancel an order from My Orders until it is handed to our delivery partner. Returns and refunds
          follow our <Link href="/refund-policy">Cancellation &amp; Refund Policy</Link>, which is part of these
          terms.
        </p>

        <h2>7. Coupons, wallet, loyalty points and referrals</h2>
        <p>
          Coupons and offers have the conditions shown with them (for example a minimum order value or first
          order only), can&apos;t be combined unless stated, and may be withdrawn at any time. Wallet balance and
          loyalty points can be used only on {BUSINESS.brand} orders and can&apos;t be withdrawn as cash, except
          that a refund credited to your wallet can be paid back to your bank or UPI on request. Loyalty points
          may expire as shown in the app. Referral rewards are credited once the referral conditions shown at
          the time are met. We may cancel rewards obtained through misuse.
        </p>

        <h2>8. Acceptable use</h2>
        <p>
          Please don&apos;t misuse the service: no fake or automated accounts, no orders you don&apos;t intend to
          receive, no abuse of offers or referrals, no attempts to interfere with how the service works, and
          nothing unlawful. We may suspend or close an account that does any of these.
        </p>

        <h2>9. Deleting your account</h2>
        <p>
          You can delete your account at any time from <strong>My Account → Delete account</strong> or at{" "}
          <Link href="/delete-account">hosurbasket.com/delete-account</Link>. What is erased and what we must
          keep is explained there and in our <Link href="/privacy">Privacy Policy</Link>.
        </p>

        <h2>10. Content and intellectual property</h2>
        <p>
          The {BUSINESS.brand} name, logo, designs, text and pictures on the service belong to us or our
          licensors and may not be copied for commercial use without permission. Product names and brands
          belong to their owners. Reviews you post must be honest and lawful; you allow us to show them on the
          service.
        </p>

        <h2>11. Limitation of liability</h2>
        <p>
          To the extent the law allows, our liability for any claim about an order is limited to the amount you
          paid for that order, and we are not liable for indirect losses. Nothing in these terms limits your
          rights under the Consumer Protection Act, 2019 or other law that can&apos;t be excluded.
        </p>

        <h2>12. Changes to these terms</h2>
        <p>
          We may update these terms as the service changes. The date at the top shows the latest version; orders
          already placed are governed by the terms in force when they were placed.
        </p>

        <h2>13. Governing law and disputes</h2>
        <p>
          These terms are governed by the laws of India. Please contact us or our Grievance Officer first so we
          can try to resolve any problem. Disputes are subject to the jurisdiction of the courts at{" "}
          {BUSINESS.jurisdiction}, without affecting your right to approach a consumer commission.
        </p>

        <h2>14. Contact us and Grievance Officer</h2>
        <LegalContact email={BUSINESS.legalEmail} />
      </section>
    </div>
  );
}
