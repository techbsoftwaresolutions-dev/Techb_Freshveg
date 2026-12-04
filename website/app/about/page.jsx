import Link from "next/link";

export const metadata = {
  title: "About Us",
  description: "Hosur Basket is an online supermarket in Hosur delivering fresh fruit, vegetables, groceries and household essentials.",
  alternates: { canonical: "/about" },
};

export default function AboutPage() {
  return (
    <div className="wrap">
      <header className="page-title">
        <h1>About Hosur Basket</h1>
      </header>

      <section className="panel legal-page">
        <p>
          Hosur Basket is an online supermarket for Hosur. We deliver fresh fruit, vegetables,
          groceries, personal care and household essentials from our store at GKD Nagar, Avalapalli
          Road, with same-day delivery across the areas we serve.
        </p>

        <h2>What we sell</h2>
        <p>
          Everyday groceries, fresh produce, dairy, snacks, personal care and home essentials. Browse
          everything on the <Link href="/c">categories page</Link>.
        </p>

        <h2>Where we deliver</h2>
        <p>
          We deliver within Hosur. Check whether we reach your pincode on the{" "}
          <Link href="/delivery-areas">delivery areas page</Link>.
        </p>

        <h2>Get in touch</h2>
        <p>
          Call us, message us on WhatsApp or visit the store: see our <Link href="/contact">contact page</Link>.
        </p>
      </section>
    </div>
  );
}
