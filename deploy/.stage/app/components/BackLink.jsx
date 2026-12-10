"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";

// A Back arrow that returns to the page the person came from, as they left it.
// `href` is where it goes when there is no earlier page of ours (opened from a
// shared link or a notification). navigation.canGoBack counts only our own pages.
export default function BackLink({ href, children, ...rest }) {
  const router = useRouter();
  return (
    <Link
      href={href}
      {...rest}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey) return;
        const canGoBack = window.navigation ? window.navigation.canGoBack : window.history.length > 1;
        // Right after placing an order, the page before is a finished checkout.
        if (!canGoBack || new URLSearchParams(window.location.search).has("placed")) return;
        event.preventDefault();
        router.back();
      }}
    >
      {children}
    </Link>
  );
}
