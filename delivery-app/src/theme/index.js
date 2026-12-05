// This app is used one-handed, outdoors, often in sunlight and in a hurry.
// So: high contrast, large type, big tap targets, and one obvious next action
// per screen. It now shares the Hosur Basket green so it looks like part of
// the same family as the customer app.

export const colors = {
  bg: "#F4F9F5",
  surface: "#FFFFFF",
  surfaceAlt: "#EAF3EC",
  border: "#DCE9DF",
  borderStrong: "#C2D6C8",

  text: "#0F1F16",
  textMuted: "#4F6458",
  textFaint: "#8AA095",

  primary: "#16A04A",
  primaryDark: "#0F7A38",
  primaryDeep: "#0A5A29",
  primarySoft: "#E5F6EB",
  onPrimary: "#FFFFFF",

  success: "#12803F",
  successSoft: "#E3F5EA",
  warn: "#A66A00",
  warnSoft: "#FDF2DF",
  danger: "#C62F28",
  dangerSoft: "#FDEBEA",
  cash: "#0E7C5A",
  cashSoft: "#E2F4EE",

  // Tints for the home stat cards.
  blue: "#2563EB",
  blueSoft: "#E6EFFE",
  amber: "#D98A00",
  amberSoft: "#FDF1D6",
};

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };
export const radius = { sm: 8, md: 12, lg: 16, pill: 999 };

export const type = {
  // A size up from the storefront across the board — this is read at arm's
  // length, in daylight, while holding a bag.
  h1: { fontSize: 24, fontWeight: "800", color: colors.text, letterSpacing: -0.4 },
  h2: { fontSize: 18, fontWeight: "700", color: colors.text },
  h3: { fontSize: 16, fontWeight: "700", color: colors.text },
  body: { fontSize: 15, color: colors.text },
  small: { fontSize: 13.5, color: colors.textMuted },
  tiny: { fontSize: 12, color: colors.textFaint },
};

export const shadow = {
  card: {
    shadowColor: "#0A2A14",
    shadowOpacity: 0.06,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
};

export const rupees = (paise, { decimals = false } = {}) => {
  const value = (Number(paise) || 0) / 100;
  return `₹${decimals ? value.toFixed(2) : Math.round(value)}`;
};

export const clockTime = (value) =>
  value
    ? new Date(value).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })
    : "—";

// "12 min ago" / "in 8 min" — a rider cares about elapsed time, not timestamps.
export function relativeTime(value) {
  if (!value) return "";
  const diffMinutes = Math.round((Date.now() - new Date(value).getTime()) / 60000);
  if (Math.abs(diffMinutes) < 1) return "just now";
  if (diffMinutes > 0) {
    if (diffMinutes < 60) return `${diffMinutes} min ago`;
    return `${Math.floor(diffMinutes / 60)}h ${diffMinutes % 60}m ago`;
  }
  const ahead = -diffMinutes;
  return ahead < 60 ? `in ${ahead} min` : `in ${Math.floor(ahead / 60)}h`;
}

// One line of address. A part already written out earlier (e.g. line 2 is
// "GKD Nagar, Hosur 635109", then city "Hosur" and pincode "635109") is not
// repeated.
const squash = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
export const formatAddress = (address = {}) => {
  const out = [];
  for (const part of [address.line1, address.line2, address.landmark, address.city, address.pincode]) {
    const text = String(part || "").trim();
    if (!text) continue;
    if (squash(out.join(" ")).includes(squash(text))) continue;
    out.push(text);
  }
  return out.join(", ");
};

// Who the order is for (the customer), and who takes it at the door when that
// is someone else (the address's contact).
export const deliverTo = (order = {}) => {
  const customer = String(order.customerSnapshot?.name || "").trim();
  const contact = String(order.delivery?.address?.contactName || "").trim();
  const name = customer || contact || "Customer";
  const receiver = contact && squash(contact) !== squash(name) ? contact : "";
  return { name, receiver };
};

// What the rider must do about money. Anything not marked paid is collected at
// the door — including a UPI order whose payment never went through.
export const payInfo = (order) => {
  const paid = order?.payment?.status === "paid";
  const cod = order?.payment?.method === "cod";
  if (paid) return { collect: false, label: cod ? "Cash collected" : order?.payment?.method === "wallet" ? "Paid from wallet" : "Paid online" };
  return { collect: true, label: cod ? "Cash on delivery" : "Not paid" };
};
