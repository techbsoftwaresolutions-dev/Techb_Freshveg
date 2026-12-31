import Link from "next/link";
import LegalContact from "@/components/LegalContact";
import { BUSINESS, LEGAL_UPDATED } from "@/lib/business";

export const metadata = {
  title: "Cancellation & Refund Policy",
  description: "How to cancel an order, return an item and get a refund at Hosur Basket, and how long refunds take.",
  alternates: { canonical: "/refund-policy" },
};

export default function RefundPolicyPage() {
  return (
    <div className="wrap">
      <header className="page-title">
        <h1>Cancellation &amp; Refund Policy</h1>
        <p>Last updated {LEGAL_UPDATED}</p>
      </header>

      <section className="panel legal-page">
        <p>
          This policy explains how to cancel an order, return an item and get your money back when you shop
          with {BUSINESS.brand}. It is part of our <Link href="/terms">Terms &amp; Conditions</Link>.
        </p>

        <h2>1. Cancelling an order</h2>
        <ul>
          <li>
            <strong>By you:</strong> open the order in <Link href="/orders">My Orders</Link> and tap{" "}
            <strong>Cancel order</strong>. You can cancel until the order is handed to our delivery partner. After
            that it can&apos;t be cancelled, but you can refuse it at the door or return eligible items (section 2).
          </li>
          <li>
            <strong>By us:</strong> we may cancel an order or an item if it is out of stock, the address is
            outside our delivery area, there is a pricing error, or we can&apos;t reach you to deliver.
          </li>
          <li>There is no cancellation charge. Anything you paid for a cancelled order or item is refunded in full.</li>
        </ul>

        <h2>2. Returns and replacements</h2>
        <ul>
          <li>
            <strong>Fresh and perishable items</strong> (fruit, vegetables, dairy, bakery, meat and similar) can&apos;t
            be returned because you changed your mind. If one arrives <strong>damaged, spoiled, expired, short in
            quantity or different from what you ordered</strong>, tell us <strong>within 24 hours of delivery</strong>,
            with a photo, and we will refund or replace it.
          </li>
          <li>
            <strong>Other items</strong> (packaged groceries, household and general goods) can be returned within the
            return window shown on the delivered order, usually <strong>7 days</strong> from delivery, unused, sealed
            and in their original packaging. Some items, such as opened personal-care products, are not returnable;
            the order page shows what can be returned.
          </li>
          <li>
            <strong>How to return:</strong> open the delivered order in <Link href="/orders">My Orders</Link>, choose{" "}
            <strong>Return</strong>, select the items, give the reason and add a photo. You can follow the request
            in <Link href="/returns">Returns &amp; refunds</Link>. If we need the item back, our delivery partner
            collects it at no cost to you.
          </li>
          <li>We review each request and tell you the result in the app, usually within 48 hours.</li>
        </ul>

        <h2>3. Refunds</h2>
        <p>Once a cancellation or return is approved, the amount you paid for those items is refunded:</p>
        <ul>
          <li>
            <strong>To your {BUSINESS.brand} wallet (default):</strong> credited instantly, and usable on your next
            order straight away.
          </li>
          <li>
            <strong>To your original payment method:</strong> for online payments (UPI, card, net banking), if you
            ask us to or we choose to refund that way. The bank or UPI app usually shows it within{" "}
            <strong>5–7 working days</strong> of our refund.
          </li>
          <li>
            <strong>Cash on delivery orders:</strong> refunded to your wallet, or to your bank account or UPI ID on
            request.
          </li>
          <li>
            Wallet money from a refund can be paid back to your bank account or UPI ID on request; contact us
            using the details below.
          </li>
          <li>
            Coupon discounts aren&apos;t paid out in cash: the refund is the amount you actually paid. Wallet money
            and loyalty points used on a cancelled order are returned to your account.
          </li>
          <li>Delivery charges are refunded when the whole order is cancelled, or when the return is due to our mistake.</li>
        </ul>

        <h2>4. Failed or duplicate payments</h2>
        <p>
          If money left your account but the order wasn&apos;t placed, or you were charged twice, the extra amount is
          refunded automatically to the original payment method, usually within 5–7 working days. If you
          don&apos;t see it by then, contact us with the payment details.
        </p>

        <h2>5. Contact us</h2>
        <p>
          For anything about a cancellation, return or refund, use{" "}
          <Link href="/support">Help &amp; support</Link> in the app, or contact us:
        </p>
        <LegalContact />
      </section>
    </div>
  );
}
