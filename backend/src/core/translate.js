// English → Tamil for a product name (the admin's "Tamil name" box). Google's
// public translate endpoint first, MyMemory if that fails; answers are kept
// in memory so retyping a name doesn't ask again.
const translated = new Map();
async function translateText(text, to) {
  const key = `${to}:${text.toLowerCase()}`;
  if (translated.has(key)) return translated.get(key);
  const timeout = () => AbortSignal.timeout(6000);
  let out = "";
  try {
    const r = await fetch(
      `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=${to}&dt=t&q=${encodeURIComponent(text)}`,
      { signal: timeout() }
    );
    if (r.ok) {
      const data = await r.json();
      out = (data?.[0] || []).map((part) => part?.[0] || "").join("").trim();
    }
  } catch { /* try the next one */ }
  if (!out) {
    try {
      const r = await fetch(
        `https://api.mymemory.translated.net/get?langpair=en|${to}&q=${encodeURIComponent(text)}`,
        { signal: timeout() }
      );
      if (r.ok) out = String((await r.json())?.responseData?.translatedText || "").trim();
    } catch { /* offline */ }
  }
  if (out && out.toLowerCase() !== text.toLowerCase()) {
    if (translated.size > 2000) translated.clear();
    translated.set(key, out);
    return out;
  }
  return "";
}

// Tamil typed in English letters → Tamil script ("karamani" → காராமணி), with
// a few choices to pick from. Google Input Tools — the same as Gboard's Tamil.
async function transliterate(text, lang = "ta", count = 5) {
  const r = await fetch(
    `https://inputtools.google.com/request?itc=${lang}-t-i0-und&num=${count}&text=${encodeURIComponent(text)}`,
    { signal: AbortSignal.timeout(6000) }
  );
  if (!r.ok) return [];
  const data = await r.json();
  return data?.[0] === "SUCCESS" ? (data[1]?.[0]?.[1] || []).filter(Boolean) : [];
}

module.exports = { translateText, transliterate };
