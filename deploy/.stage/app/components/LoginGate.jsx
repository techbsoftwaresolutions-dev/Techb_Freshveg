"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "./Providers";

// The website opens on the login page: a visitor who isn't signed in is sent
// to /login first, and comes back to the page they asked for once signed in.
//
// Open to everyone: the login page itself, and the pages a shopper (or an app
// store / payment provider review) must be able to read before signing up —
// terms, privacy, returns, help, contact, about, delivery areas. Search-engine
// crawlers are let through too, so the shop still shows up on Google.
const OPEN = ["/login", "/terms", "/privacy", "/refund-policy", "/delete-account", "/returns", "/help", "/support", "/contact", "/about", "/delivery-areas", "/offline"];
const BOT = /bot|crawler|spider|crawling|slurp|bingpreview|facebookexternalhit|whatsapp|lighthouse/i;

const isOpen = (path) => OPEN.some((p) => path === p || path.startsWith(`${p}/`));

export default function LoginGate() {
  const { ready, signedIn } = useAuth();
  const pathname = usePathname() || "/";
  const params = useSearchParams();
  const router = useRouter();

  const bot = typeof navigator !== "undefined" && BOT.test(navigator.userAgent || "");
  // The server can't know who is signed in or which browser this is, so it always
  // sends the cover. The first browser render must match that, even when the
  // sign-in check finished before this part of the page loaded; only then lift it.
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  const letIn = hydrated && (bot || (ready && signedIn));
  const blocked = !isOpen(pathname) && !letIn;

  useEffect(() => {
    if (!ready || signedIn || bot || isOpen(pathname)) return;
    const query = params?.toString();
    const next = `${pathname}${query ? `?${query}` : ""}`;
    router.replace(next === "/" ? "/login" : `/login?next=${encodeURIComponent(next)}`);
  }, [ready, signedIn, bot, pathname, params, router]);

  // While checking (and while moving to /login) the shop stays covered, so it
  // never flashes before the login page.
  if (!blocked) return null;
  return (
    <div className="login-gate" aria-hidden="true">
      <img src="/logo-mark.png" alt="" width="92" height="76" />
    </div>
  );
}
