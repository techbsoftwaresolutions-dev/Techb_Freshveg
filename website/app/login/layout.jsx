import { Kaushan_Script } from "next/font/google";
import "./login.css";

// The handwritten "at Your Doorstep" line. Only this page uses it.
const script = Kaushan_Script({ subsets: ["latin"], weight: "400", display: "block", variable: "--font-script" });

// A "use client" page cannot export metadata, so the title for this route
// lives in a thin server layout alongside it.
export const metadata = {
  title: "Sign in",
  description: "Sign in to Hosur Basket with a one-time code.",
  robots: { index: false, follow: false },
};

export default function Layout({ children }) {
  return <div className={script.variable}>{children}</div>;
}
