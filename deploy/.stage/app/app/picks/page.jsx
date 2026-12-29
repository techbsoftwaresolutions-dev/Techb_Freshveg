export const metadata = {
  title: "Picks on Amazon",
  description: "Things we don't stock, on Amazon.in.",
  alternates: { canonical: "/picks" },
};

// Amazon Associates links. The tag inside each link is what earns, so paste them as Amazon gives them.
const PICKS = [
  { title: "Featured category", href: "https://link.amazon/B03LB8zzw" },
  { title: "Everything on Amazon.in", href: "https://link.amazon/B05M1eXuj" },
];

export default function PicksPage() {
  return (
    <div className="wrap">
      <header className="page-title">
        <h1>Picks on Amazon</h1>
        <p>As an Amazon Associate we earn from qualifying purchases.</p>
      </header>

      <section className="panel legal-page">
        <p>These links open Amazon.in. Orders there are placed with and delivered by Amazon, not Hosur Basket.</p>
        {PICKS.map((p) => (
          <p key={p.href}>
            <a className="btn" href={p.href} target="_blank" rel="sponsored nofollow noopener">
              {p.title}
            </a>
          </p>
        ))}
      </section>
    </div>
  );
}
