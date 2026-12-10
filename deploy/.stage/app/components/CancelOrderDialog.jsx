"use client";

import { useEffect, useState } from "react";

// "Cancel this order?" — the customer says why, so the shop knows. The same
// reasons as the app (customer-app/src/components/CancelOrderModal.js); the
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

export default function CancelOrderDialog({ open, busy, onClose, onConfirm }) {
  const [choice, setChoice] = useState("");
  const [text, setText] = useState("");

  useEffect(() => {
    if (!open) return undefined;
    setChoice("");
    setText("");
    return undefined;
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => event.key === "Escape" && !busy && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, busy, onClose]);

  if (!open) return null;

  const other = choice === "Other";
  const reason = other ? text.trim() : [choice, text.trim()].filter(Boolean).join(" — ");
  const ready = Boolean(choice) && (!other || Boolean(text.trim()));

  return (
    <div className="confirm-backdrop" onClick={(event) => event.target === event.currentTarget && !busy && onClose()}>
      <form
        className="confirm-dialog cancel-order"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cancel-order-title"
        onSubmit={(event) => {
          event.preventDefault();
          if (ready && !busy) onConfirm(reason);
        }}
      >
        <h2 id="cancel-order-title">Cancel this order?</h2>
        <p>Please tell us why. This can&apos;t be undone.</p>
        <div className="cancel-order-reasons" role="radiogroup" aria-label="Reason for cancelling">
          {REASONS.map((r) => (
            <label key={r} className={choice === r ? "on" : ""}>
              <input type="radio" name="cancel-reason" value={r} checked={choice === r} onChange={() => setChoice(r)} disabled={busy} />
              <span>{r}</span>
            </label>
          ))}
        </div>
        <textarea
          rows={2}
          maxLength={200}
          value={text}
          disabled={busy}
          onChange={(event) => setText(event.target.value)}
          placeholder={other ? "Please write your reason" : "Anything else? (optional)"}
          aria-label={other ? "Your reason" : "Anything else (optional)"}
        />
        <div className="confirm-actions">
          <button type="button" className="confirm-btn" onClick={onClose} disabled={busy}>Keep order</button>
          <button type="submit" className="confirm-btn danger" disabled={!ready || busy}>
            {busy ? "Cancelling…" : "Cancel order"}
          </button>
        </div>
      </form>
    </div>
  );
}
