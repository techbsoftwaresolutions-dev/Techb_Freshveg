import Link from "next/link";

// "No product found": the same friendly screen as the empty cart (artwork, a
// headline with one highlighted word, a green button), with an animated
// picture — a magnifying glass searching over a basket of vegetables.
// Used by search and by empty category / filter listings.
export default function NoProducts({
  before = "No",
  word = "product",
  after = "found",
  text = "",
  cta = "Browse all products",
  href = "/c",
  compact = false,
  art = null, // another picture in place of the basket (the 404 page's)
  secondary = null, // { href, label }: a second, quieter link under the button
  amazon = "", // Amazon Associates link, opened only on the visitor's own click
  heading = "h2",
}) {
  const Title = heading;
  return (
    <div className={`empty-hero no-products${compact ? " compact" : ""}`} role="status">
      {art || <SearchArt />}
      <Title className="empty-hero-title">
        {before} <span>{word}</span> {after}
      </Title>
      {text ? <p className="empty-hero-text">{text}</p> : null}
      <Link href={href} className="empty-hero-btn">
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M3 4h2.5l2.2 10.2a1.5 1.5 0 0 0 1.5 1.2h8.2a1.5 1.5 0 0 0 1.5-1.1L20.5 8H6.2" />
          <circle cx="9.5" cy="19.2" r="1.3" />
          <circle cx="17" cy="19.2" r="1.3" />
        </svg>
        <span>{cta}</span>
        <i aria-hidden="true">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="m9 6 6 6-6 6" /></svg>
        </i>
      </Link>
      {secondary ? (
        <Link href={secondary.href} className="empty-hero-link">
          {secondary.label}
        </Link>
      ) : null}
      {amazon ? (
        <>
          <a href={amazon} className="empty-hero-link" target="_blank" rel="sponsored nofollow noopener">
            Shop on Amazon.in
          </a>
        </>
      ) : null}
    </div>
  );
}

function SearchArt() {
  return (
    <svg className="np-art" viewBox="0 0 320 220" width="320" height="220" aria-hidden="true">
      <defs>
        <linearGradient id="np-basket" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#d9a25b" />
          <stop offset="1" stopColor="#a86a2c" />
        </linearGradient>
        <radialGradient id="np-glass" cx="40%" cy="35%" r="70%">
          <stop offset="0" stopColor="#ffffff" stopOpacity=".95" />
          <stop offset="1" stopColor="#dff3da" stopOpacity=".55" />
        </radialGradient>
      </defs>

      {/* soft ground + blob */}
      <ellipse cx="160" cy="196" rx="118" ry="12" fill="#dcefd6" />
      <path className="np-blob" d="M58 120c0-52 44-92 102-92s108 32 108 86-44 78-104 78S58 172 58 120Z" fill="#eef8ea" />

      {/* leaves */}
      <g className="np-leaf l1"><path d="M70 150c-22-6-34-26-30-46 20 2 36 18 38 40z" fill="#5cbf4d" /><path d="M72 146 46 110" stroke="#3a9a35" strokeWidth="2" fill="none" /></g>
      <g className="np-leaf l2"><path d="M252 156c20-8 30-30 24-48-18 4-32 22-32 44z" fill="#7fd06a" /><path d="M250 152 272 114" stroke="#4aa83f" strokeWidth="2" fill="none" /></g>

      {/* basket with vegetables */}
      <g className="np-basket">
        <circle cx="128" cy="112" r="17" fill="#e53935" />
        <path d="M124 96c2-6 8-8 12-6-3 3-6 5-12 6z" fill="#43a047" />
        <ellipse cx="160" cy="104" rx="15" ry="19" fill="#7cb342" />
        <path d="M160 86v-8" stroke="#33691e" strokeWidth="3" strokeLinecap="round" />
        <path d="M184 120c6-24 20-34 28-32-2 14-12 28-28 32z" fill="#fb8c00" />
        <path d="M208 90l8-8M206 88l2-10" stroke="#43a047" strokeWidth="3" strokeLinecap="round" />
        <path d="M104 118h112l-12 58a10 10 0 0 1-10 8h-68a10 10 0 0 1-10-8z" fill="url(#np-basket)" />
        <path d="M110 134h100M113 150h94M116 166h88" stroke="#8a5322" strokeWidth="2.5" opacity=".55" />
        <path d="M100 118h120" stroke="#7a4a1c" strokeWidth="6" strokeLinecap="round" />
        <path d="M118 118c0-36 84-36 84 0" fill="none" stroke="#a86a2c" strokeWidth="5" strokeLinecap="round" />
      </g>

      {/* magnifying glass, searching to and fro */}
      <g className="np-glass">
        <circle cx="0" cy="0" r="30" fill="url(#np-glass)" stroke="#1f8f2e" strokeWidth="8" />
        <path d="M-14-10a18 18 0 0 1 14-10" stroke="#fff" strokeWidth="5" strokeLinecap="round" fill="none" opacity=".9" />
        <path d="M22 22l26 26" stroke="#0f6a1f" strokeWidth="12" strokeLinecap="round" />
        <text x="0" y="10" textAnchor="middle" fontSize="28" fontWeight="800" fill="#1f8f2e">?</text>
      </g>

      {/* sparkles */}
      <g fill="#1aa231">
        <path className="np-spark s1" d="M262 52l3 8 8 3-8 3-3 8-3-8-8-3 8-3z" />
        <path className="np-spark s2" d="M64 70l2 6 6 2-6 2-2 6-2-6-6-2 6-2z" />
        <circle className="np-spark s3" cx="238" cy="30" r="4" />
      </g>
    </svg>
  );
}
