"use client";

import { useEffect } from "react";
import { useAuth } from "./Providers";
import { api } from "@/lib/client-api";
import { inPhoneApp } from "@/lib/install-prompt";

// Only does anything inside the Hosur Basket phone app: tells the app when
// someone is signed in, and saves the phone's push address the app answers
// with, so order updates reach the phone (customer-app/src/web).
export default function AppBridge() {
  const { user } = useAuth();
  const userId = user?.id || user?._id;

  // The app already keeps clear of the phone's bottom bar.
  useEffect(() => {
    if (inPhoneApp()) document.documentElement.style.setProperty("--safe-bottom", "0px");
  }, []);

  useEffect(() => {
    if (!userId || !inPhoneApp()) return undefined;
    const save = (event) => {
      const { token, platform } = event.detail || {};
      if (token) api.post("/notifications/devices", { token, platform }).catch(() => {});
    };
    window.addEventListener("hb:app-push-token", save);
    window.ReactNativeWebView?.postMessage(JSON.stringify({ type: "signed-in" }));
    return () => window.removeEventListener("hb:app-push-token", save);
  }, [userId]);

  return null;
}
