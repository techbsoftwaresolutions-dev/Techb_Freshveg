import React, { useEffect, useState } from "react";
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Text, TextInput } from "./AppText";
import { Button } from "./ui";
import { colors, radius, spacing, type } from "../theme";

// "Cancel this order?" — the customer says why, so the shop knows. The same
// reasons as the website (website/components/CancelOrderDialog.jsx); the
// admin sees the answer on the order.
const REASONS = [
  "Ordered by mistake",
  "I want to change the items",
  "Delivery takes too long",
  "Wrong address or phone number",
  "Found a better price elsewhere",
  "I don't need it any more",
  "Other",
];

export default function CancelOrderModal({ visible, busy, onClose, onConfirm }) {
  const [choice, setChoice] = useState("");
  const [text, setText] = useState("");

  useEffect(() => {
    if (!visible) return;
    setChoice("");
    setText("");
  }, [visible]);

  const other = choice === "Other";
  const reason = other ? text.trim() : [choice, text.trim()].filter(Boolean).join(" — ");
  const ready = Boolean(choice) && (!other || Boolean(text.trim()));
  const close = () => {
    if (!busy) onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={close}>
      <KeyboardAvoidingView style={styles.backdrop} behavior={Platform.OS === "ios" ? "padding" : "height"}>
        <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityLabel="Close" />
        <View style={styles.card}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: spacing.sm }}>
            <Text style={type.h2}>Cancel this order?</Text>
            <Text style={type.small}>Please tell us why. This can't be undone.</Text>
            {REASONS.map((r) => {
              const on = choice === r;
              return (
                <Pressable
                  key={r}
                  style={[styles.reason, on && styles.reasonOn]}
                  onPress={() => setChoice(r)}
                  disabled={busy}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                >
                  <View style={[styles.radio, on && styles.radioOn]}>{on ? <View style={styles.radioDot} /> : null}</View>
                  <Text style={styles.reasonText}>{r}</Text>
                </Pressable>
              );
            })}
            <TextInput
              style={styles.input}
              value={text}
              onChangeText={setText}
              editable={!busy}
              multiline
              maxLength={200}
              placeholder={other ? "Please write your reason" : "Anything else? (optional)"}
              placeholderTextColor={colors.textFaint}
            />
            <View style={styles.actions}>
              <Button title="Keep order" variant="outline" onPress={close} style={{ flex: 1 }} />
              <Button
                title="Cancel order"
                loading={busy}
                disabled={!ready}
                onPress={() => onConfirm(reason)}
                style={{ flex: 1, backgroundColor: colors.danger }}
              />
            </View>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: "center", padding: spacing.lg, backgroundColor: "rgba(10, 30, 20, 0.5)" },
  card: { maxHeight: "92%", padding: spacing.lg, borderRadius: radius.lg, backgroundColor: colors.surface },
  reason: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: 11,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
  },
  reasonOn: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  reasonText: { flex: 1, fontSize: 14, color: colors.text },
  radio: { width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: colors.borderStrong, alignItems: "center", justifyContent: "center" },
  radioOn: { borderColor: colors.primary },
  radioDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary },
  input: {
    minHeight: 60,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    fontSize: 14,
    color: colors.text,
    textAlignVertical: "top",
  },
  actions: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.xs },
});
