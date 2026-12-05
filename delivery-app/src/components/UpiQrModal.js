import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, Image, Modal, StyleSheet, Text, View } from "react-native";
import { api } from "../api/client";
import { colors, radius, rupees, spacing, type } from "../theme";
import { Button, Notice } from "./ui";

// Full-screen UPI QR (the store's own UPI ID, with the order amount filled in)
// for a cash-on-delivery customer who has no cash. The customer scans it with
// any UPI app. This screen checks every few seconds and turns green when the
// payment shows up in Razorpay. If the money went to a UPI ID the server
// cannot see, the rider confirms it after seeing the customer's success screen.
const CHECK_EVERY_MS = 3000;

export default function UpiQrModal({ visible, orderId, onClose, onPaid }) {
  const [qr, setQr] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [paid, setPaid] = useState(false);
  const [now, setNow] = useState(Date.now());
  const timer = useRef(null);

  // Make (or reuse) the QR each time the screen opens.
  useEffect(() => {
    if (!visible) return undefined;
    let alive = true;
    setQr(null);
    setPaid(false);
    setError("");
    setLoading(true);
    api
      .post(`/orders/${orderId}/upi-qr`)
      .then((data) => alive && setQr(data.qr))
      .catch((err) => alive && setError(err.message))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [visible, orderId]);

  // Asks our server (which asks Razorpay) whether it has been paid.
  const checkNow = useCallback(async () => {
    try {
      const data = await api.get(`/orders/${orderId}/upi-qr/status`);
      if (data.paid) {
        setPaid(true);
        onPaid?.(data.order);
      }
    } catch {
      // A dropped request is retried on the next tick.
    }
  }, [orderId, onPaid]);

  // While the QR is up, keep checking.
  useEffect(() => {
    if (!visible || !qr || paid) return undefined;
    timer.current = setInterval(() => {
      setNow(Date.now());
      checkNow();
    }, CHECK_EVERY_MS);
    return () => clearInterval(timer.current);
  }, [visible, qr, paid, checkNow]);

  const [confirming, setConfirming] = useState(false);
  function confirmByRider() {
    Alert.alert(
      "Customer paid?",
      `Only confirm after you have seen the customer's UPI app say the payment of ${rupees(qr?.amount)} was successful.`,
      [
        { text: "Not yet", style: "cancel" },
        {
          text: "Yes, paid",
          onPress: async () => {
            setConfirming(true);
            setError("");
            try {
              const data = await api.post(`/orders/${orderId}/upi-qr/confirm`);
              setPaid(true);
              onPaid?.(data.order);
            } catch (err) {
              setError(err.message);
            } finally {
              setConfirming(false);
            }
          },
        },
      ]
    );
  }

  const secondsLeft = qr?.closeBy ? Math.max(0, qr.closeBy - Math.floor(now / 1000)) : null;
  const expired = secondsLeft === 0;
  const countdown =
    secondsLeft != null ? `${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, "0")}` : "";

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.screen}>
        <Text style={styles.title}>{paid ? "Payment received" : "Scan & pay with UPI"}</Text>
        <Text style={styles.sub}>
          {paid
            ? "The payment is recorded. You can hand the order over."
            : "Show this to the customer. They can pay with GPay, PhonePe, Paytm or any UPI app."}
        </Text>

        <View style={[styles.qrCard, paid && styles.qrCardPaid]}>
          {paid ? (
            <View style={styles.paidBox}>
              <Text style={styles.paidTick}>✓</Text>
              <Text style={styles.paidText}>{rupees(qr?.amount)} paid</Text>
            </View>
          ) : loading ? (
            <ActivityIndicator size="large" color={colors.primary} />
          ) : qr?.imageUrl ? (
            <>
              <Image source={{ uri: qr.imageUrl }} style={styles.qrImage} resizeMode="contain" />
              <Text style={styles.amount}>{rupees(qr.amount)}</Text>
              {qr.enterAmount ? (
                <Text style={styles.enterAmount}>Customer types {rupees(qr.amount)} in their UPI app</Text>
              ) : null}
              {qr.vpa ? (
                <Text style={styles.payee} numberOfLines={2}>
                  Pay to {qr.payeeName || "Hosur Basket"} · {qr.vpa}
                </Text>
              ) : null}
              <View style={styles.waiting}>
                <ActivityIndicator size="small" color={colors.primary} />
                <Text style={type.small}>
                  {expired ? "This QR has expired." : `Waiting for payment… · expires in ${countdown}`}
                </Text>
              </View>
            </>
          ) : null}
        </View>

        {error ? <Notice tone="error">{error}</Notice> : null}

        {paid ? (
          <Button title="Done" onPress={onClose} />
        ) : (
          <>
            {qr?.imageUrl ? (
              <Button title="Customer paid" subtitle="after seeing their success screen" loading={confirming} onPress={confirmByRider} />
            ) : null}
            <Button title="Close · collect cash instead" variant="outline" onPress={onClose} />
          </>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg, padding: spacing.lg, paddingTop: 56, gap: spacing.md },
  title: { ...type.h2 },
  sub: { ...type.small },
  qrCard: {
    flex: 1,
    backgroundColor: "#fff",
    borderRadius: radius.lg || 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 340,
    gap: spacing.sm,
  },
  qrCardPaid: { backgroundColor: colors.successSoft, borderColor: colors.success },
  qrImage: { width: "100%", height: 300 },
  amount: { fontSize: 28, fontWeight: "800", color: colors.text },
  enterAmount: { fontSize: 15, fontWeight: "800", color: colors.cash, textAlign: "center" },
  payee: { ...type.small, textAlign: "center", fontWeight: "600" },
  waiting: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  paidBox: { alignItems: "center", gap: spacing.sm },
  paidTick: { fontSize: 64, fontWeight: "800", color: colors.success },
  paidText: { fontSize: 24, fontWeight: "800", color: colors.success },
});
