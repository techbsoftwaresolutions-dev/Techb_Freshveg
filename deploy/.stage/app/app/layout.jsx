import { Suspense } from "react";
import { Poppins } from "next/font/google";
import "./globals.css";
import { Providers } from "@/components/Providers";
import ComingSoonModal from "@/components/ComingSoonModal";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import FooterGate from "@/components/FooterGate";
import MobileNav from "@/components/MobileNav";
import CartDrawer from "@/components/CartDrawer";
import PwaSupport from "@/components/PwaSupport";
import InAppBrowserNotice from "@/components/InAppBrowserNotice";
import InstallProgress from "@/components/InstallProgress";
import PushOptIn from "@/components/PushOptIn";
import AlertSound from "@/components/AlertSound";
import ReviewPrompt from "@/components/ReviewPrompt";
import WhatsAppChat from "@/components/WhatsAppChat";
import OfferPopup from "@/components/OfferPopup";
import AppBridge from "@/components/AppBridge";
import { getCategories, SITE_URL } from "@/lib/api";
import { ORGANIZATION, SOCIAL_LINKS, STORE_ADDRESS, WEBSITE } from "@/lib/seo";
import Analytics from "@/components/Analytics";
import LoginGate from "@/components/LoginGate";

// Local-business structured data so Google can show the store's address and
// phone for "grocery delivery in Hosur" searches.
const LOCAL_BUSINESS = {
  "@context": "https://schema.org",
  "@type": "GroceryStore",
  "@id": `${SITE_URL}/#store`,
  name: "Hosur Basket",
  description: "Grocery store and same-day delivery in Hosur: fresh fruit, vegetables, groceries and household essentials.",
  url: SITE_URL,
  logo: `${SITE_URL}/icons/icon-512.png`,
  image: `${SITE_URL}/og-image.png`,
  telephone: "+919003597158",
  priceRange: "₹",
  address: STORE_ADDRESS,
  areaServed: "Hosur",
  sameAs: SOCIAL_LINKS,
  parentOrganization: { "@id": `${SITE_URL}/#organization` },
};

export const metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "Hosur Basket — fresh fruit, vegetables & groceries delivered",
    // Every page supplies its own name; the brand is appended once, here.
    template: "%s | Hosur Basket",
  },
  description:
    "Order fresh fruit, vegetables, groceries, personal care and household essentials from Hosur Basket, GKD Nagar, Avalapalli Road, Hosur 635109. Same-day delivery, with free delivery above a minimum order.",
  openGraph: {
    type: "website",
    siteName: "Hosur Basket",
    locale: "en_IN",
    images: [{ url: "/og-image.png", width: 1200, height: 630, alt: "Hosur Basket — your everyday supermarket" }],
  },
  keywords: ["Hosur Basket", "grocery delivery Hosur", "fresh vegetables Hosur", "fruits Hosur", "Avalapalli Road Hosur", "supermarket Hosur 635109"],
  other: { "geo.region": "IN-TN", "geo.placename": "Hosur" },
  twitter: { card: "summary_large_image", images: ["/og-image.png"] },
  robots: { index: true, follow: true },
  // Search Console "HTML tag" verification: set GOOGLE_SITE_VERIFICATION to the code it gives you.
  verification: process.env.GOOGLE_SITE_VERIFICATION ? { google: process.env.GOOGLE_SITE_VERIFICATION } : undefined,
  applicationName: "Hosur Basket",
  // Launched from the iPhone home screen: full screen, with the status bar
  // drawn over the dark green utility strip.
  appleWebApp: { capable: true, title: "Hosur Basket", statusBarStyle: "black-translucent" },
  formatDetection: { telephone: false },
};

// Self-hosted by next/font at build time, so there is no request to Google from
// the shopper's browser and no layout shift while it loads.
const poppins = Poppins({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
  variable: "--font-poppins",
});

export const viewport = {
  width: "device-width",
  initialScale: 1,
  // Lets the page draw under the iPhone home indicator; the bottom nav pads
  // itself back out with env(safe-area-inset-bottom).
  viewportFit: "cover",
  themeColor: "#0f4a23",
};

export default async function RootLayout({ children }) {
  // The category bar is on every page, so it is fetched once in the layout and
  // cached — not re-requested per route.
  const data = await getCategories();
  const categories = data?.categories || [];

  return (
    <html lang="en-IN" className={poppins.variable} suppressHydrationWarning>
      <body>
        {/* Inside the customer app (its web view adds "HosurBasketApp/" to the
            user agent) the page gets html.hb-app before it paints, so the
            app-only design in globals.css applies there and nowhere else. */}
        <script dangerouslySetInnerHTML={{ __html: "if(/HosurBasketApp\\//.test(navigator.userAgent))document.documentElement.classList.add('hb-app')" }} />
        <Analytics />
        {[ORGANIZATION, WEBSITE, LOCAL_BUSINESS].map((data) => (
          <script key={data["@type"]} type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data) }} />
        ))}
        <Providers>
          {/* Header reads useSearchParams, which needs a Suspense boundary so
              the rest of the page can still be statically rendered. */}
          <Suspense fallback={<div style={{ height: "var(--header-total)" }} />}>
            <Header categories={categories} />
          </Suspense>

          <main>{children}</main>
          <CartDrawer />
          <ComingSoonModal />

          <FooterGate>
            <Footer categories={categories} />
          </FooterGate>

          <Suspense fallback={null}>
            <MobileNav />
          </Suspense>
          <PwaSupport />
          <InAppBrowserNotice />
          <InstallProgress />
          <PushOptIn />
          <AlertSound />
          <ReviewPrompt />
          <WhatsAppChat />
          <OfferPopup />
          <AppBridge />
          {/* Not signed in: the website opens on the login page first. */}
          <Suspense fallback={null}>
            <LoginGate />
          </Suspense>
        </Providers>
      </body>
    </html>
  );
}
