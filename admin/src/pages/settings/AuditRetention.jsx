import { useEffect, useRef, useState } from "react";
import { api } from "../../api/client";
import { useAuth } from "../../context/AuthContext";
import { Switch, exportRows, useConfirm } from "../../components/ui";
import { saveFile } from "../../lib/saveFile";

// Monthly automatic deletion of the audit log (backend audit.retention.js).
// Off until an admin turns it on; admins are told 3 days before each
// deletion, here, in the bell and as a notification.

const fmt = (value) =>
  value ? new Date(value).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "";

const FORMATS = [
  { format: "csv", label: "CSV" },
  { format: "xlsx", label: "Excel (XLSX)" },
  { format: "pdf", label: "PDF" },
  { format: "word", label: "Word" },
  { format: "json", label: "JSON" },
];

// The same columns as the table on the page.
const COLUMNS = [
  { key: "when", label: "When", exportValue: (r) => new Date(r.createdAt).toLocaleString("en-IN") },
  { key: "who", label: "Who", exportValue: (r) => r.actorName || "system" },
  { key: "role", label: "Role", exportValue: (r) => (r.actorRole || "").replace(/_/g, " ") },
  { key: "action", label: "Action", exportValue: (r) => r.action },
  { key: "record", label: "Record", exportValue: (r) => [r.entity, r.entityLabel].filter(Boolean).join(": ") },
  { key: "changed", label: "What changed", exportValue: (r) => r.summary },
  { key: "ip", label: "From", exportValue: (r) => r.ip },
];

// Every entry the next deletion would remove (or the whole log when it's off).
async function fetchAll(before) {
  const rows = [];
  for (let page = 1; page < 500; page += 1) {
    const data = await api.get("/audit", { limit: 200, page, ...(before ? { to: before } : {}) });
    rows.push(...(data.items || []));
    if (!data.meta || page >= (data.meta.pages || 1)) break;
  }
  return rows;
}

async function downloadAll(before, format) {
  const rows = await fetchAll(before);
  if (format === "json") {
    const stamp = new Date().toISOString().slice(0, 10);
    const plain = rows.map(({ thumbnail, ...r }) => r);
    await saveFile(JSON.stringify(plain, null, 2), `audit-log-${stamp}.json`, "application/json");
  } else {
    exportRows(COLUMNS, rows, format, "Audit log");
  }
  return rows.length;
}

export default function AuditRetention({ onChanged }) {
  const { can } = useAuth();
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [confirm, dialog] = useConfirm();
  const canSwitch = can("users.manage");
  const [menu, setMenu] = useState(false);
  // The next date shows once, right after turning it on; after that only in
  // the notice days before a deletion (the hover text always has it).
  const [justOn, setJustOn] = useState(false);
  const box = useRef(null);

  useEffect(() => {
    if (!menu) return undefined;
    const close = (e) => box.current && !box.current.contains(e.target) && setMenu(false);
    const esc = (e) => e.key === "Escape" && setMenu(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [menu]);

  useEffect(() => {
    api.get("/audit/retention").then((d) => setState(d.retention)).catch(() => {});
  }, []);

  if (!state) return null;

  const toggle = async (on) => {
    const ok = await confirm(
      on
        ? {
            title: "Delete the audit log every month?",
            message: "Admins get a 3-day warning first.",
            confirmLabel: "Turn on",
            tone: "danger",
          }
        : {
            title: "Stop monthly deletion?",
            message: "The audit log will be kept.",
            confirmLabel: "Turn off",
            tone: "ok",
          }
    );
    if (!ok) return;
    setBusy(true);
    try {
      const d = await api.patch("/audit/retention", { autoDelete: on });
      setState(d.retention);
      setJustOn(on);
      onChanged?.();
    } catch (err) {
      setNote(err.message);
    } finally {
      setBusy(false);
    }
  };

  const download = async (format) => {
    setMenu(false);
    setBusy(true);
    setNote("");
    try {
      const count = await downloadAll(state.autoDelete ? state.nextDeleteAt : null, format);
      setNote(`Downloaded ${count} entries.`);
    } catch (err) {
      setNote(err.message);
    } finally {
      setBusy(false);
    }
  };

  // One short line; the details are in the tooltip.
  const from = fmt(state.periodStart);
  const on = fmt(state.nextDeleteAt);
  const detail = [
    state.autoDelete ? `Deletes everything from ${from} to ${on}. Admins are told ${state.noticeDays} days before.` : "Off: the audit log is kept until you delete it.",
    state.lastDeletedAt ? `Last deleted ${fmt(state.lastDeletedAt)} (${state.lastDeletedCount} entries).` : "",
    canSwitch ? "" : "Only an admin can change this.",
    note,
  ].filter(Boolean).join(" ");

  return (
    <div className={`audit-retention${state.dueSoon ? " due" : ""}`} title={detail}>
      {dialog}
      <Switch
        checked={state.autoDelete}
        onChange={toggle}
        disabled={busy || !canSwitch}
        onLabel="Auto-delete monthly"
        offLabel="Auto-delete monthly"
      />
      {state.autoDelete && state.dueSoon ? (
        <span className="audit-retention-text"><strong>Deletes {on}: download it</strong></span>
      ) : state.autoDelete && justOn ? (
        <span className="audit-retention-text">Next: {on}</span>
      ) : null}
      <span className="audit-retention-menu" ref={box}>
        <button type="button" className="audit-retention-dl" onClick={() => setMenu((m) => !m)} disabled={busy} aria-haspopup="menu" aria-expanded={menu}>
          {busy ? "Saving…" : note && note.startsWith("Downloaded") ? "Downloaded ✓" : "Download"} <span aria-hidden="true">▾</span>
        </button>
        {menu ? (
          <span className="audit-retention-list" role="menu">
            {FORMATS.map(({ format, label }) => (
              <button key={format} type="button" role="menuitem" onClick={() => download(format)}>
                {label}
              </button>
            ))}
          </span>
        ) : null}
      </span>
    </div>
  );
}
