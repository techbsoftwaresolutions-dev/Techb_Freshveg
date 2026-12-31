import Link from "next/link";
import LegalContact from "@/components/LegalContact";
import { BUSINESS, LEGAL_UPDATED } from "@/lib/business";

export const metadata = {
  title: "Privacy Policy",
  description: "How Hosur Basket collects, uses, shares and protects your personal information, and how to delete your account.",
  alternates: { canonical: "/privacy" },
};

export default function PrivacyPage() {
  return (
    <div className="wrap">
      <header className="page-title">
        <h1>Privacy Policy</h1>
        <p>Last updated {LEGAL_UPDATED}</p>
      </header>

      <section className="panel legal-page">
        <p>
          This policy explains what personal information {BUSINESS.legalName} (&ldquo;{BUSINESS.brand}&rdquo;,
          &ldquo;we&rdquo;) collects when you use the {BUSINESS.brand} website and mobile app, why we collect
          it, who we share it with and the choices you have. It applies to everyone who shops with us. By
          using the service you agree to this policy, read together with our{" "}
          <Link href="/terms">Terms &amp; Conditions</Link>.
        </p>

        <h2>1. Information we collect</h2>
        <p><strong>Information you give us</strong></p>
        <ul>
          <li><strong>Account:</strong> your mobile number (used to sign you in with a one-time code), your name, and, if you add them, your email address and profile photo.</li>
          <li><strong>Delivery addresses:</strong> the addresses you save, the contact name and number for each, and the map pin you place.</li>
          <li><strong>Orders and payments:</strong> what you order, delivery instructions, coupons used, and payment status. Card, UPI and bank details are entered on our payment partner&apos;s secure page; we never see or store them.</li>
          <li><strong>Returns and support:</strong> the reason and any photos you add to a return request, and the messages you send us in support tickets.</li>
          <li><strong>Wallet, loyalty and referrals:</strong> your wallet balance and history, loyalty points, and referral code activity.</li>
        </ul>
        <p><strong>Information collected when you use the service</strong></p>
        <ul>
          <li><strong>Location:</strong> only when you tap &ldquo;Use my current location&rdquo; while adding an address, and only with your permission, to find your address and check that we deliver there. We do not track your location in the background.</li>
          <li><strong>Device and app information:</strong> device type, operating system, app version, browser, IP address, and a notification token if you allow notifications, so we can send order updates to your phone.</li>
          <li><strong>Usage information:</strong> pages and products viewed, searches and actions in the app, collected through cookies, local storage and Google Analytics, to understand how the service is used and improve it.</li>
          <li><strong>Photos and camera:</strong> only the photo you choose to add to a return request or your profile.</li>
        </ul>

        <h2>2. How we use your information</h2>
        <ul>
          <li>To create and secure your account and sign you in.</li>
          <li>To take, pack, deliver and track your orders, and to contact you about them.</li>
          <li>To process payments, refunds, wallet credits, loyalty points and referral rewards.</li>
          <li>To handle returns, complaints and support requests.</li>
          <li>To send order updates by SMS, WhatsApp, email or app notification, and, if you allow it, offers. You can turn offers off any time in Account → Notifications.</li>
          <li>To prevent fraud and misuse, and to meet our legal and tax obligations.</li>
          <li>To understand how the service is used and improve it.</li>
        </ul>
        <p>We do not sell your personal information, and we do not use it for third-party advertising.</p>

        <h2>3. Who we share it with</h2>
        <p>We share only what each party needs to do its part:</p>
        <ul>
          <li><strong>Our delivery partners:</strong> your name, delivery address, map pin and phone number, for your order.</li>
          <li><strong>Payment partner (Razorpay):</strong> the order amount and your contact details, to process online payments and refunds.</li>
          <li><strong>Messaging providers:</strong> your phone number and the message, to deliver sign-in codes and order updates by SMS or WhatsApp.</li>
          <li><strong>Notification services</strong> (Google Firebase Cloud Messaging, Expo push service, web push): your device&apos;s notification token, to deliver app notifications.</li>
          <li><strong>Hosting and storage providers:</strong> the cloud services that run our servers, database and image storage, under contracts that require them to protect your data.</li>
          <li><strong>Google Analytics:</strong> usage information, to measure how the service is used.</li>
          <li><strong>Authorities:</strong> when the law requires it, or to protect the rights and safety of our customers, staff or the public.</li>
        </ul>

        <h2>4. How long we keep it</h2>
        <p>
          We keep your account information while your account is open. When you delete your account (see
          section 6), your name, phone number, email, photo, saved addresses, device tokens, cart and wishlist
          are erased straight away. Records of past orders, invoices and payments are kept, without your
          contact details on your account, for as long as Indian tax and accounting law requires (GST records
          are kept for at least six years). Support messages are kept for up to two years.
        </p>

        <h2>5. How we protect it</h2>
        <p>
          Your information is sent over encrypted connections (HTTPS) and stored on access-controlled servers.
          Sign-in uses one-time codes, and only staff who need your information to serve you can see it. No
          system is completely secure, but we work to protect your information and will tell you and the
          authorities about a breach as the law requires.
        </p>

        <h2>6. Your rights and choices</h2>
        <ul>
          <li><strong>See and correct:</strong> update your name, email, photo and addresses any time in My Account.</li>
          <li><strong>Notifications:</strong> choose which updates and offers you get in Account → Notifications, or turn notifications off in your phone&apos;s settings.</li>
          <li><strong>Location:</strong> you can deny or withdraw location permission in your phone&apos;s settings; you can still type your address.</li>
          <li><strong>Delete your account:</strong> in the app or website, open <strong>My Account → Delete account</strong>, or visit <Link href="/delete-account">hosurbasket.com/delete-account</Link>. If you can&apos;t sign in, call or WhatsApp us from your registered number and we will delete it for you.</li>
          <li><strong>Get a copy of your data</strong> or withdraw consent: contact us using the details below.</li>
        </ul>
        <p>
          These rights are in addition to your rights under India&apos;s Digital Personal Data Protection Act,
          2023 and other applicable law, including the right to complain to our Grievance Officer.
        </p>

        <h2>7. Children</h2>
        <p>
          {BUSINESS.brand} is meant for adults (18 and over). We do not knowingly collect information from
          children. If you believe a child has given us personal information, contact us and we will delete it.
        </p>

        <h2>8. Changes to this policy</h2>
        <p>
          When we change this policy we update the date at the top and, for important changes, tell you in the
          app or by message. Continuing to use the service after a change means you accept it.
        </p>

        <h2>9. Contact us and Grievance Officer</h2>
        <LegalContact email={BUSINESS.privacyEmail} />
      </section>
    </div>
  );
}
