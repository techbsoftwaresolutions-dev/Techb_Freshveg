import { api } from "@/lib/client-api";
import { inPhoneApp } from "@/lib/install-prompt";

// Loads Razorpay's checkout script once.
function loadScript() {
  if (typeof window === "undefined") return Promise.reject(new Error("Razorpay needs a browser"));
  if (window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-razorpay="1"]');
    if (existing) {
      existing.addEventListener("load", () => resolve());
      existing.addEventListener("error", () => reject(new Error("Could not load Razorpay")));
      return;
    }
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.dataset.razorpay = "1";
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Could not load Razorpay. Check your connection."));
    document.body.appendChild(script);
  });
}

// Razorpay only shows a logo it can load over https, so a plain /icons/... link
// is ignored on localhost or http. Sending the image itself (a base64 data URL)
// works everywhere. If it can't be read the window simply keeps its default tile.
async function loadLogo() {
  try {
    const response = await fetch("/icons/icon-192.png");
    if (!response.ok) return "";
    const blob = await response.blob();
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === "string" ? reader.result : "");
      reader.onerror = () => resolve("");
      reader.readAsDataURL(blob);
    });
  } catch {
    return "";
  }
}

// Opens the Razorpay window (UPI first) for a checkout session from our server.
// `confirm(response)` sends the signed result to our server. Resolves
// { paid: true } once that succeeds, { paid: false } if the window is closed.
// `checkStatus()` (optional) asks our server whether the payment went through;
// it is polled while the window is open because a UPI QR paid from a phone
// often never makes the window call back.
async function openCheckout(checkout, confirm, checkStatus) {
  if (!checkout) throw new Error("Razorpay did not return a payment session. Please try again.");
  await loadScript();
  const logo = await loadLogo();

  return new Promise((resolve, reject) => {
    let settled = false;
    let timer = null;
    let instance = null;

    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      if (timer) clearInterval(timer);
      fn(value);
    };

    const isPaid = async () => {
      if (!checkStatus) return false;
      try {
        const status = await checkStatus();
        return Boolean(status?.paid);
      } catch {
        return false;
      }
    };

    if (checkStatus) {
      timer = setInterval(async () => {
        if (settled) return;
        if (await isPaid()) {
          finish(resolve, { paid: true });
          try {
            instance?.close();
          } catch {
            /* window already gone */
          }
        }
      }, 3000);
    }

    instance = new window.Razorpay({
      key: checkout.key,
      order_id: checkout.orderId,
      amount: checkout.amount,
      currency: checkout.currency,
      name: checkout.name,
      description: checkout.description,
      // The logo shown in the green panel instead of the plain "H" tile.
      ...(logo ? { image: logo } : {}),
      prefill: checkout.prefill,
      theme: { color: "#16803c" },
      // The phone app can't open Razorpay's pop-up windows: UPI apps open
      // directly, and bank pages load in place and come back through our server.
      ...(inPhoneApp()
        ? {
            webview_intent: true,
            redirect: true,
            callback_url: `${window.location.origin}/api/v1/payments/razorpay/return?order=${encodeURIComponent(checkout.orderId)}`,
          }
        : {}),
      // UPI first, then the other options.
      config: {
        display: {
          blocks: { upi: { name: "Pay via UPI", instruments: [{ method: "upi" }] } },
          sequence: ["block.upi"],
          preferences: { show_default_blocks: true },
        },
      },
      handler: async (response) => {
        if (settled) return;
        if (timer) clearInterval(timer);
        try {
          // Our server checks the signature and asks Razorpay for the payment's
          // real state before acting on it.
          const result = await confirm(response);
          finish(resolve, { paid: true, ...result });
        } catch (err) {
          // The poll may already have recorded it; don't report a paid order as failed.
          if (await isPaid()) finish(resolve, { paid: true });
          else finish(reject, err);
        }
      },
      modal: {
        ondismiss: async () => {
          if (settled) return;
          // Paid on the phone, then closed the window: check once more.
          finish(resolve, { paid: await isPaid() });
        },
      },
    });
    instance.on("payment.failed", (event) => {
      // Razorpay lets the customer retry in the same window, so only give up
      // here when there is no status check to fall back on.
      if (!checkStatus) {
        finish(reject, new Error(event?.error?.description || "The payment failed. Please try again."));
      }
    });
    instance.open();
  });
}

/** Pays for an order that is awaiting payment. */
export async function payWithRazorpay(orderId) {
  const { payment, checkout } = await api.post(`/payments/orders/${orderId}/initiate`, {
    method: "upi",
    gateway: "razorpay",
  });
  return openCheckout(
    checkout,
    (response) =>
      api.post(`/payments/${payment.id}/confirm`, {
        providerPaymentId: response.razorpay_payment_id,
        signature: response.razorpay_signature,
      }),
    () => api.get(`/payments/${payment.id}/status`, undefined, { force: true })
  );
}

/** Adds money (paise) to the customer's wallet. Resolves { paid, balance }. */
export async function addMoneyWithRazorpay(amount) {
  const { topup, checkout } = await api.post("/wallet/topup", { amount });
  return openCheckout(checkout, (response) =>
    api.post(`/wallet/topup/${topup.id}/confirm`, {
      providerPaymentId: response.razorpay_payment_id,
      signature: response.razorpay_signature,
    })
  );
}
