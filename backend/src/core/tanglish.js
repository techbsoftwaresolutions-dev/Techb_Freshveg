// Tamil script → "Tanglish", the way Tamil is usually typed in English letters:
// வெங்காயம் → vengaayam, தக்காளி → thakkaali, பப்பாளி → pappaali.
// Rule-based (no service to call), tuned for spoken spelling rather than a
// scholarly transliteration: க between vowels is "g", ங்க is "ng", த at the
// start is "th", and so on. The admin can always correct the result.

const VOWELS = {
  "அ": "a", "ஆ": "aa", "இ": "i", "ஈ": "ee", "உ": "u", "ஊ": "oo",
  "எ": "e", "ஏ": "e", "ஐ": "ai", "ஒ": "o", "ஓ": "o", "ஔ": "au",
};
const SIGNS = {
  "ா": "aa", "ி": "i", "ீ": "ee", "ு": "u", "ூ": "oo", "ெ": "e",
  "ே": "e", "ை": "ai", "ொ": "o", "ோ": "o", "ௌ": "au",
};
const PULLI = "்";
const CONSONANTS = new Set("கஙசஞடணதநபமயரலவழளறனஜஷஸஹ".split(""));

// One consonant, from what comes before it (prev: the consonant before when it
// has a pulli, "vowel" after a vowel sound, "" at the start of a word) and
// whether it is doubled (க்க).
function sound(c, prev, doubled, hasPulli) {
  switch (c) {
    case "க":
      if (prev === "ங") return "g";
      if (doubled || prev === "க") return "k";
      return prev === "vowel" && !hasPulli ? "g" : "k";
    case "ங": return "n";
    case "ச":
      if (prev === "ஞ") return "j";
      if (prev === "ச" || prev === "ட" || prev === "ற") return "ch";
      if (doubled) return ""; // ச்ச → "ch" (elumichai)
      return "s";
    case "ஞ": return "nj";
    case "ட": return prev === "ட" || prev === "ஸ" || prev === "ஷ" ? "t" : doubled || hasPulli ? "t" : "d";
    case "ண": return "n";
    case "த":
      if (prev === "த") return "th";
      if (prev === "ந") return "th";
      if (doubled) return ""; // த்த → "th" (kothamalli)
      return prev === "vowel" ? "dh" : "th";
    case "ந": return "n";
    case "ப": return prev === "ம" ? "b" : "p";
    case "ம": return "m";
    case "ய": return "y";
    case "ர": return "r";
    case "ல": return "l";
    case "வ": return "v";
    case "ழ": return "zh";
    case "ள": return "l";
    case "ற": return prev === "ற" ? "r" : doubled ? "t" : prev === "ன" ? "dr" : "r";
    case "ன": return "n";
    case "ஜ": return "j";
    case "ஷ": return "sh";
    case "ஸ": return "s";
    case "ஹ": return "h";
    default: return c;
  }
}

function word(w) {
  const chars = [...w];
  let out = "";
  let prev = ""; // "" (start) | "vowel" | a consonant that carried a pulli
  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i];
    if (VOWELS[ch]) {
      out += VOWELS[ch];
      prev = "vowel";
      continue;
    }
    if (ch === "ஃ") {
      out += "h";
      continue;
    }
    if (!CONSONANTS.has(ch)) {
      out += ch;
      prev = "";
      continue;
    }
    const next = chars[i + 1];
    const hasPulli = next === PULLI;
    // Doubled: this consonant with a pulli and the same one right after (க்க).
    const doubled = hasPulli && chars[i + 2] === ch;
    // ங்க / ஞ்ச: the nasal is just "n" (vengaayam, inji).
    const nasal = hasPulli && ((ch === "ங" && chars[i + 2] === "க") || (ch === "ஞ" && chars[i + 2] === "ச"));
    out += nasal ? "n" : sound(ch, prev, doubled, hasPulli);
    if (hasPulli) {
      i += 1;
      prev = ch;
    } else if (SIGNS[next]) {
      out += SIGNS[next];
      i += 1;
      prev = "vowel";
    } else {
      out += "a"; // the inherent vowel
      prev = "vowel";
    }
  }
  return out;
}

function toTanglish(text) {
  return String(text || "")
    .split(/(\s+)/)
    .map((part) => (/\s/.test(part) ? part : word(part)))
    .join("")
    .trim();
}

module.exports = { toTanglish };
