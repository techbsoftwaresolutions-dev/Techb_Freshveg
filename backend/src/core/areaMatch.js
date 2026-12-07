// Finds which of the store's delivery areas an address mentions, forgiving
// small spelling differences: "near hosur busstand" -> "Hosur Bastand",
// "ngo colony" -> "NGOO COLONY", "basti" -> "Basthi". Returns "" when the
// address names none of them (karapalli, nallur, bagalur… — not delivered to).
// Kept in step with website/lib/area-match.js.

const compact = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");

function distance(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const keep = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = keep;
    }
  }
  return row[b.length];
}

// How many letters may differ: none for very short names, more for long ones.
const tolerance = (n) => (n < 4 ? 0 : n < 8 ? 1 : 2);

function findArea(text, areas = []) {
  const t = compact(text);
  if (!t) return "";
  let best = null;
  for (const name of areas) {
    const n = compact(name);
    if (!n) continue;
    let d = t.includes(n) ? 0 : Infinity;
    const tol = tolerance(n.length);
    for (let len = Math.max(1, n.length - tol); d > 0 && len <= n.length + tol; len += 1) {
      for (let i = 0; i + len <= t.length; i += 1) {
        const w = distance(t.slice(i, i + len), n);
        if (w < d) d = w;
        if (d === 0) break;
      }
    }
    if (d <= tol && (!best || d < best.d || (d === best.d && n.length > best.len))) best = { name, d, len: n.length };
  }
  return best ? best.name : "";
}

// The parts of an address that say where it is (not the city — "Hosur" is in every one).
const addressText = (a) => [a?.line1, a?.line2, a?.landmark].filter(Boolean).join(" ");
module.exports = { findArea, addressText };
