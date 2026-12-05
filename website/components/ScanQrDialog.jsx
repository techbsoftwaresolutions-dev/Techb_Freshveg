"use client";

import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/client-api";
import { rupees } from "@/lib/format";

// "Scan QR" checkout: once the order is placed, shows a Razorpay UPI QR for
// exactly what is owed (GPay / PhonePe / Paytm open with the amount filled
// in), checks every few seconds, and hands back when the payment lands.
const CHECK_EVERY_MS = 3000;

export default function ScanQrDialog({ orderId, onPaid, onClose, inline = false }) {
  const [qr, setQr] = useState(null);
  const [error, setError] = useState("");
  const [now, setNow] = useState(Date.now());
  const [paid, setPaid] = useState(false);
  // Kept in a ref so a new callback from the parent never re-makes the QR.
  const paidRef = useRef(onPaid);
  paidRef.current = onPaid;

  useEffect(() => {
    if (!orderId) return undefined;
    let alive = true;
    setQr(null);
    setError("");
    api
      .post(`/payments/orders/${orderId}/scan-qr`)
      .then((data) => {
        if (!alive) return;
        if (data.paid) paidRef.current();
        else setQr({ ...data.qr, orderCode: data.orderCode });
      })
      .catch((err) => alive && setError(err.message));
    return () => {
      alive = false;
    };
  }, [orderId]);

  useEffect(() => {
    if (!orderId || !qr) return undefined;
    const timer = setInterval(async () => {
      setNow(Date.now());
      try {
        const data = await api.get(`/payments/orders/${orderId}/scan-qr/status`, undefined, { force: true });
        if (data.paid) {
          clearInterval(timer);
          // A moment on the tick, then on to the order page.
          setPaid(true);
          setTimeout(() => paidRef.current(), 1500);
        }
      } catch {
        // Retried on the next tick.
      }
    }, CHECK_EVERY_MS);
    return () => clearInterval(timer);
  }, [orderId, qr]);

  if (!orderId) return null;

  const secondsLeft = qr?.closeBy ? Math.max(0, qr.closeBy - Math.floor(now / 1000)) : null;
  const countdown =
    secondsLeft != null ? `${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, "0")}` : "";

  return (
    <div className={inline ? "scan-qr-inline" : "confirm-backdrop"}>
      <div
        className={inline ? "scan-qr-dialog" : "confirm-dialog scan-qr-dialog"}
        role={inline ? "region" : "dialog"}
        aria-modal={inline ? undefined : "true"}
        aria-labelledby="scan-qr-title"
      >
        {qr?.orderCode && paid ? <p className="scan-qr-placed">✓ Order {qr.orderCode} placed</p> : null}
        <h2 id="scan-qr-title">{paid ? "Payment received" : `Scan & pay ${qr ? rupees(qr.amount) : ""}`}</h2>
        {paid ? (
          <p className="scan-qr-paid">✓ {rupees(qr?.amount)} paid. Your order is confirmed.</p>
        ) : error ? (
          <p className="notice warn">{error}</p>
        ) : !qr ? (
          <p>Making your QR…</p>
        ) : (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element -- a one-time QR from Razorpay or our API */}
            <img src={qr.imageUrl} alt={`UPI QR for ${rupees(qr.amount)}`} className="scan-qr-img" />
            <p>
              {qr.enterAmount
                ? `Scan with any UPI app and enter ${rupees(qr.amount)}.`
                : `Scan with GPay, PhonePe or any UPI app. ${rupees(qr.amount)} is filled in.`}
            </p>
            <p className="scan-qr-wait">
              Waiting for payment{secondsLeft ? ` · expires in ${countdown}` : ""}
            </p>
          </>
        )}
        {paid ? null : (
          <div className="confirm-actions">
            <button type="button" className="confirm-btn" onClick={onClose}>
              Change payment method
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
