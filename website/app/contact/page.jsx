import Link from "next/link";
import { BUSINESS } from "@/lib/business";

export const metadata = {
  title: "Contact Us",
  description: "Contact Hosur Basket: phone +91 90035 97158, #74/22, GKD Nagar, Avalapalli Road, Hosur 635109.",
  alternates: { canonical: "/contact" },
};

export default function ContactPage() {
  return (
    <div className="wrap">
      <header className="page-title">
        <h1>Contact Us</h1>
      </header>

      <section className="panel legal-page">
        <h2>Phone &amp; WhatsApp</h2>
        <p>
          <a href="tel:+919003597158">+91 90035 97158</a>
        </p>

        <h2>Email</h2>
        <p>
          <a href={`mailto:${BUSINESS.email}`}>{BUSINESS.email}</a>
        </p>

        <h2>Store address</h2>
        <address>
          <p>Hosur Basket, #74/22, GKD Nagar, Avalapalli Road, Hosur, Tamil Nadu 635109, India</p>
        </address>

        <h2>Help with an order</h2>
        <p>
          Track an order on the <Link href="/track-order">track order page</Link>, or see answers to common
          questions in the <Link href="/help">Help Center</Link>. For returns and refunds, see{" "}
          <Link href="/returns">Returns &amp; Refunds</Link>.
        </p>
      </section>
    </div>
  );
}
