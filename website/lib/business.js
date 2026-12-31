// Who runs Hosur Basket, as the legal pages (privacy, terms, refunds, account
// deletion) state it. Google Play and India's e-commerce and IT rules expect
// these to be shown. Set the NEXT_PUBLIC_* values in .env.local / the server's
// env; a line whose value is not set is simply left out of the pages.
export const BUSINESS = {
  brand: "Hosur Basket",
  // The registered business name, if it differs from the brand.
  legalName: process.env.NEXT_PUBLIC_LEGAL_NAME || "Hosur Basket",
  address: "#74/22, GKD Nagar, Avalapalli Road, Hosur, Tamil Nadu 635109, India",
  phone: "+91 90035 97158",
  phoneHref: "tel:+919003597158",
  // Help Center, "Need help?", Contact, refund policy and account deletion.
  email: process.env.NEXT_PUBLIC_SUPPORT_EMAIL || "support@hosurbasket.com",
  privacyEmail: "privacy@hosurbasket.com", // Privacy Policy
  legalEmail: "legal@hosurbasket.com", // Terms & Conditions
  // Grievance Officer (IT Rules 2021, Consumer Protection (E-Commerce) Rules 2020).
  grievanceOfficer: process.env.NEXT_PUBLIC_GRIEVANCE_OFFICER || "",
  grievanceEmail: process.env.NEXT_PUBLIC_GRIEVANCE_EMAIL || "grievance@hosurbasket.com",
  jurisdiction: "Hosur, Tamil Nadu",
};

// The date each legal page last changed (shown on the page).
export const LEGAL_UPDATED = "30 December 2026";
