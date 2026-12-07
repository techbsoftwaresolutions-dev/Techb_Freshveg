"use client";

import { useState } from "react";
import AddressMap from "@/components/AddressMap";
import { useAuth } from "@/components/Providers";
import { api } from "@/lib/client-api";
import AddressForm from "@/components/AddressForm";
import { useServiceability } from "@/lib/use-serviceability";

const fullAddress = (a) => [a.line1, a.line2, a.landmark, a.city, a.pincode].filter(Boolean).join(", ");

// The account page's address card, all in place — no popups. It shows the
// address orders go to with a "Change" button; pressing it opens the list right
// here (pick one, Edit, Delete, or Add new address), and Edit / Add open the
// form in the same card.
//
// On checkout it is controlled: `selectedId` / `onSelect` decide which address
// the order goes to (picking one there does not change the account default).
// `renderMap` (checkout) replaces the plain map under the chosen address — the
// delivery-area chips, map and "we deliver here" line. Only while the address
// is shown, not while it is being edited.
export default function SavedAddresses({ selectedId, onSelect, renderMap = null }) {
  const { user, refreshUser } = useAuth();
  const addresses = user?.addresses || [];
  const controlled = typeof onSelect === "function";
  const current =
    (controlled && addresses.find((a) => a.id === selectedId)) ||
    addresses.find((a) => a.isDefault) ||
    addresses[0] ||
    null;
  const serviceable = useServiceability(addresses.map((a) => a.pincode));

  // "view" | "list" | "form"
  const [mode, setMode] = useState("view");
  const [editing, setEditing] = useState(null); // address being edited; null = adding
  const [confirmId, setConfirmId] = useState(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const finish = async (text, { select = false } = {}) => {
    const fresh = await refreshUser();
    // A newly added address is the one they meant to deliver to.
    if (select && controlled) {
      const latest = fresh?.addresses?.[fresh.addresses.length - 1];
      if (latest) onSelect(latest.id);
    }
    setEditing(null);
    setConfirmId(null);
    setMode("view");
    setMessage(text);
    setTimeout(() => setMessage(""), 2500);
  };

  async function choose(id) {
    setError("");
    if (current?.id === id) {
      setMode("view");
      return;
    }
    if (controlled) {
      onSelect(id);
      setMode("view");
      return;
    }
    try {
      await api.patch(`/auth/me/addresses/${id}`, { isDefault: true });
      await finish("Default address updated");
    } catch (err) {
      setError(err.message);
    }
  }

  async function remove(address) {
    setError("");
    try {
      await api.del(`/auth/me/addresses/${address.id}`);
      // Let the page fall back to another address if this one was in use.
      if (controlled && current?.id === address.id) onSelect(null);
      await finish("Address removed");
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="addr-book">
      {message ? <p className="notice ok addr-note">{message}</p> : null}
      {error ? <p className="notice error addr-note">{error}</p> : null}

      {/* The form, in place */}
      {mode === "form" ? (
        <div className="ae-inline">
          <div className="addr-inline-head">
            <strong>{editing ? "Edit delivery address" : "Add delivery address"}</strong>
            <button type="button" className="ap-link" onClick={() => { setEditing(null); setMode(addresses.length ? "list" : "view"); }}>
              Cancel
            </button>
          </div>
          <AddressForm
            address={editing || undefined}
            onCancel={() => setMode(addresses.length ? "list" : "view")}
            onSaved={() => finish(editing ? "Address updated" : "Address added", { select: !editing })}
          />
        </div>
      ) : null}

      {/* The list, in place */}
      {mode === "list" ? (
        <div className="addr-inline-list">
          <div className="addr-inline-head">
            <strong>Change delivery address</strong>
            <button type="button" className="ap-link" onClick={() => { setConfirmId(null); setMode("view"); }}>
              Close
            </button>
          </div>

          <button type="button" className="ap-add addr-inline-add" onClick={() => { setEditing(null); setMode("form"); }}>
            + Add new address
          </button>

          <div className="ap-list">
            {addresses.map((address) => {
              const blocked = serviceable(address.pincode) === false;
              const selected = current?.id === address.id;
              return (
                <div key={address.id} className={`ap-item${selected ? " on" : ""}${blocked ? " blocked" : ""}`}>
                  {blocked ? (
                    <>
                      <span className="ap-unserv">Unserviceable</span>
                      <span className="ap-break" aria-hidden="true" />
                    </>
                  ) : null}
                  <button type="button" className="ap-pick" disabled={blocked} onClick={() => choose(address.id)} aria-pressed={selected}>
                    <span className="ap-copy">
                      <strong>
                        {address.contactName || address.label}
                        <span className="ap-tag">{address.label}</span>
                        {address.isDefault ? <span className="ap-tag brand">Default</span> : null}
                      </strong>
                      <span className="ap-text">{fullAddress(address)}</span>
                      {address.contactPhone ? (
                        <span className="ap-phone">+91 {address.contactPhone.replace(/\D/g, "").slice(-10)}</span>
                      ) : null}
                    </span>
                  </button>

                  {confirmId === address.id ? (
                    <div className="ap-actions">
                      <span className="ap-confirm">Delete this address?</span>
                      <button type="button" className="ap-link danger" onClick={() => remove(address)}>
                        Yes, delete
                      </button>
                      <button type="button" className="ap-link" onClick={() => setConfirmId(null)}>
                        Keep
                      </button>
                    </div>
                  ) : (
                    <div className="ap-actions">
                      <button type="button" className="ap-link ap-icon" onClick={() => { setEditing(address); setMode("form"); }} aria-label="Edit address" title="Edit address">
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
                          <path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25Z" />
                          <path d="M20.71 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83Z" />
                        </svg>
                      </button>
                      <button type="button" className="ap-link ap-icon danger" onClick={() => setConfirmId(address.id)} aria-label="Delete address" title="Delete address">
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
                          <path d="M9 3h6l1 2h4v2H4V5h4l1-2Z" />
                          <path d="M6 9h12l-1 11a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2L6 9Zm4 2v8h1.6v-8H10Zm2.4 0v8H14v-8h-1.6Z" />
                        </svg>
                      </button>
                    </div>
                  )}

                  {/* The selection circle, last in the row. */}
                  <button
                    type="button"
                    className="ap-radio-btn"
                    disabled={blocked}
                    onClick={() => choose(address.id)}
                    aria-label={selected ? "Selected address" : "Deliver to this address"}
                    aria-pressed={selected}
                  >
                    <span className={`ap-radio${selected ? " on" : ""}`} aria-hidden="true" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* Just the address, and the one button */}
      {mode === "view" ? (
        current ? (
          <div className="addr-item">
            {serviceable(current.pincode) === false ? (
              <p className="co-addr-warn">Unserviceable, change address</p>
            ) : null}
            <div className="addr-top">
              <strong>
                {current.label}
                {current.isDefault ? <span className="addr-badge">Default</span> : null}
              </strong>
              <button type="button" className="addr-btn" onClick={() => setMode("list")}>
                Change
              </button>
            </div>
            <div className="addr-main">
              {current.contactName || current.contactPhone ? (
                <span className="addr-contact">
                  {[current.contactName, current.contactPhone].filter(Boolean).join(" · ")}
                </span>
              ) : null}
              <span className="addr-text">{fullAddress(current)}</span>
            </div>
            {renderMap ? renderMap(current) : <AddressMap address={current} onSaved={refreshUser} />}
          </div>
        ) : (
          <>
            <p className="addr-empty">No saved addresses yet.</p>
            <button type="button" className="addr-add" onClick={() => { setEditing(null); setMode("form"); }}>
              + Add address
            </button>
          </>
        )
      ) : null}
    </div>
  );
}
