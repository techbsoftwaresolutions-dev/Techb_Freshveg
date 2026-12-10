import NoProducts from "@/components/NoProducts";

export const metadata = { title: "Page not found", robots: { index: false } };

// 404: the same friendly screen as "No product found" and the empty cart,
// with its own picture — a big 4 0 4 whose 0 is a bouncing tomato.
export default function NotFound() {
  return (
    <div className="wrap">
      <NoProducts
        heading="h1"
        art={<LostArt />}
        before="Oops! Page"
        word="not"
        after="found"
        text="The page you're looking for may have moved, or the link is broken."
        cta="Go to home"
        href="/"
        secondary={{ href: "/c", label: "Browse all products" }}
      />
    </div>
  );
}

function LostArt() {
  const four = (x) => (
    <text x={x} y="150" textAnchor="middle" fontSize="128" fontWeight="800" fill="#1f8f2e" fontFamily="inherit">
      4
    </text>
  );
  return (
    <svg className="np-art nf-art" viewBox="0 0 320 220" width="320" height="220" aria-hidden="true">
      <defs>
        <radialGradient id="nf-tomato" cx="38%" cy="35%" r="70%">
          <stop offset="0" stopColor="#ff7a6b" />
          <stop offset="1" stopColor="#d32f2f" />
        </radialGradient>
      </defs>

      {/* soft blob and ground */}
      <path className="np-blob" d="M50 118c0-54 48-92 110-92s110 34 110 88-46 80-110 80S50 172 50 118Z" fill="#eef8ea" />
      <ellipse className="nf-shadow" cx="160" cy="194" rx="34" ry="7" fill="#cfe8c7" />
      <ellipse cx="160" cy="196" rx="124" ry="11" fill="#dcefd6" opacity=".6" />

      {/* a delivery route that lost its way */}
      <path className="nf-route" d="M34 64c30-26 60 10 40 30s-6 46 26 38" fill="none" stroke="#9bd58c" strokeWidth="3" strokeDasharray="2 9" strokeLinecap="round" />
      <path d="M100 126l6 6m0-6-6 6" stroke="#9bd58c" strokeWidth="3" strokeLinecap="round" />

      {/* 4 · tomato · 4 */}
      <g className="nf-four l">{four(78)}</g>
      <g className="nf-four r">{four(242)}</g>
      <g className="nf-tomato">
        <circle cx="160" cy="112" r="38" fill="url(#nf-tomato)" />
        <ellipse cx="146" cy="98" rx="10" ry="6" fill="#fff" opacity=".35" transform="rotate(-30 146 98)" />
        <path d="M160 76c-6-10-18-10-22-6 8 2 12 6 14 10-8-2-16 0-18 4 8 0 14 2 18 6 0-6 4-12 8-14 4 2 8 8 8 14 4-4 10-6 18-6-2-4-10-6-18-4 2-4 6-8 14-10-4-4-16-4-22 6z" fill="#43a047" />
        <path d="M160 78v-12" stroke="#2e7d32" strokeWidth="4" strokeLinecap="round" />
      </g>

      {/* leaves and sparkles */}
      <g className="np-leaf l1"><path d="M40 176c-18-8-26-26-20-42 16 4 28 20 26 38z" fill="#5cbf4d" /></g>
      <g className="np-leaf l2"><path d="M282 176c18-8 26-26 20-42-16 4-28 20-26 38z" fill="#7fd06a" /></g>
      <g fill="#1aa231">
        <path className="np-spark s1" d="M268 40l3 8 8 3-8 3-3 8-3-8-8-3 8-3z" />
        <path className="np-spark s2" d="M56 34l2 6 6 2-6 2-2 6-2-6-6-2 6-2z" />
        <circle className="np-spark s3" cx="232" cy="24" r="4" />
      </g>
    </svg>
  );
}
