import WishlistButton from "@/components/WishlistButton";
import PdpBackButton from "@/components/PdpBackButton";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getHome, getProduct, getProducts, SITE_URL } from "@/lib/api";
import ProductCard, { OtherNames } from "@/components/ProductCard";
import Carousel from "@/components/Carousel";
import VariantPicker from "@/components/VariantPicker";
import ProductGallery from "@/components/ProductGallery";
import ProductTabs from "@/components/ProductTabs";
import ShareRow from "@/components/ShareRow";
import PdpPromises from "@/components/PdpPromises";
import { discountPct, offerLabel, productMedia, rupees } from "@/lib/format";
import { absolute, productShare } from "@/lib/seo";

export async function generateMetadata({ params }) {
  const { slug } = await params;
  const data = await getProduct(slug);
  if (!data) return { title: "Product" };

  const { product, variants = [], breadcrumb = [] } = data;
  const { title, shareTitle, description } = productShare(product, variants, breadcrumb[breadcrumb.length - 1]?.name);
  const image = absolute(productMedia(product)[0]?.url);

  return {
    title,
    description,
    alternates: { canonical: `/p/${product.slug}` },
    openGraph: {
      type: "website",
      title: shareTitle,
      description,
      url: `${SITE_URL}/p/${product.slug}`,
      images: image ? [image] : undefined,
    },
    twitter: image ? { card: "summary_large_image", images: [image] } : undefined,
  };
}

export default async function ProductPage({ params }) {
  const { slug } = await params;
  const data = await getProduct(slug);
  if (!data) notFound();

  const { product, variants = [], specs = [], features = {}, related = [], breadcrumb = [] } = data;
  const media = productMedia(product);

  // More to look at, without repeating anything: this category's best, then today's deals.
  const category = breadcrumb[breadcrumb.length - 1];
  const [home, inCategory, deals] = await Promise.all([
    getHome(),
    category ? getProducts({ category: category.slug, limit: 14 }) : null,
    getProducts({ sort: "discount", limit: 14 }),
  ]);
  const seen = new Set([product.id, ...related.map((r) => r.id)]);
  const fresh = (list) => (list?.items || []).filter((p) => p.inStock !== false && !seen.has(p.id) && seen.add(p.id)).slice(0, 10);
  const topInCategory = fresh(inCategory);
  const bestDeals = fresh(deals);

  const cheapest = variants.reduce(
    (low, v) => (!low || v.sellingPrice < low.sellingPrice ? v : low),
    null
  );
  // The photo's "% OFF" is for the pack the page opens on (see VariantPicker):
  // the default one when it can be bought, else the first that can.
  const buyable = (v) => (v.availability?.available ?? 0) >= 1;
  const shown =
    variants.find((v) => v.id === product.defaultVariant && buyable(v)) ||
    variants.find(buyable) ||
    variants.find((v) => v.id === product.defaultVariant) ||
    variants[0];
  const off = discountPct(shown?.mrp, shown?.sellingPrice);
  const anyInStock = variants.some((v) => (v.availability?.available ?? 0) > 0);

  // Product structured data, so a search engine can show price and stock in
  // the result itself. Offers are per variant — that is what schema.org's
  // AggregateOffer is for.
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    url: `${SITE_URL}/p/${product.slug}`,
    description: product.shortDescription || product.description || undefined,
    // Absolute links: a local /products/x.jpg is useless to a search engine.
    image: media.map((m) => absolute(m.url)).filter(Boolean),
    sku: cheapest?.sku,
    brand: product.brand?.name ? { "@type": "Brand", name: product.brand.name } : undefined,
    category: breadcrumb.map((b) => b.name).join(" > ") || undefined,
    offers: {
      "@type": "AggregateOffer",
      priceCurrency: "INR",
      lowPrice: (Math.min(...variants.map((v) => v.sellingPrice)) / 100).toFixed(2),
      highPrice: (Math.max(...variants.map((v) => v.sellingPrice)) / 100).toFixed(2),
      offerCount: variants.length,
      availability: anyInStock
        ? "https://schema.org/InStock"
        : "https://schema.org/OutOfStock",
    },
    ...(product.rating?.count
      ? {
          aggregateRating: {
            "@type": "AggregateRating",
            ratingValue: product.rating.average,
            reviewCount: product.rating.count,
          },
        }
      : {}),
  };

  const breadcrumbLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: SITE_URL },
      ...breadcrumb.map((step, index) => ({
        "@type": "ListItem",
        position: index + 2,
        name: step.name,
        item: `${SITE_URL}/c/${step.slug}`,
      })),
      { "@type": "ListItem", position: breadcrumb.length + 2, name: product.name, item: `${SITE_URL}/p/${product.slug}` },
    ],
  };

  return (
    <div className="wrap">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbLd) }}
      />

      <nav className="crumbs" aria-label="Breadcrumb">
        <Link href="/">Home</Link>
        {breadcrumb.map((step) => (
          <span key={step.id}>
            {" › "}
            <Link href={`/c/${step.slug}`}>{step.name}</Link>
          </span>
        ))}
        {" › "}
        <span>{product.name}</span>
      </nav>

      {/* Columns set in CSS, not inline: an inline style outranks the media
          query that stacks them on a phone. */}
      <div className="split pdp">
        {/* Left: photos, then the product information underneath them, so the column is
            as long as the buy column beside it instead of leaving a blank gap. */}
        <div className="pdp-left">
          <div className="pdp-gallery-slot">
            <PdpBackButton fallback={breadcrumb.length ? `/c/${breadcrumb[breadcrumb.length - 1].slug}` : "/"} />
            <span className="pdp-wish">
              <WishlistButton productId={product.id} variantId={product.defaultVariant || variants[0]?.id} />
            </span>
            <ProductGallery
              media={media}
              name={product.name}
              badge={off > 0 ? <span className="badge">{off}% OFF</span> : null}
            />
          </div>

          <div className="panel pdp-tabs-panel pdp-details-slot">
            <ProductTabs product={product} specs={specs} variants={variants} category={category} features={features} />
          </div>
        </div>

        <div className="pdp-info pdp-info-sticky">
          {/* One card: pack picker, price and buttons together. */}
          <div className="panel pdp-buy">
            <div className="pdp-summary">
              <ShareRow name={product.name} />
              {product.brand?.name ? <span className="pdp-brand">{product.brand.name}</span> : null}
              <h1 className="pdp-title">
                {product.name}
                <OtherNames product={product} className="pdp-title-ta" />
              </h1>
              {breadcrumb.length ? (
                <Link className="pdp-similar-link" href={`/c/${breadcrumb[breadcrumb.length - 1].slug}`}>
                  View all similar products
                </Link>
              ) : null}
              {product.rating?.count ? (
                <div className="rating-row">
                  <span className="rating-stars" style={{ "--rating": product.rating.average }} aria-hidden="true" />
                  <span className="rating-value">{Number(product.rating.average).toFixed(1)}</span>
                  <span className="rating-count">
                    ({product.rating.count} review{product.rating.count === 1 ? "" : "s"})
                  </span>
                </div>
              ) : null}
              {product.shortDescription ? <p className="pdp-lede">{product.shortDescription}</p> : null}
              {product.offer?.kind === "combo" && product.offer.details ? (
                <p className="pdp-lede"><strong>Combo includes:</strong> {product.offer.details}</p>
              ) : null}
              <div className="pdp-tags">
                {offerLabel(product.offer) ? <span className="pill save">{offerLabel(product.offer)}</span> : null}
                {features.perishable ? <span className="pill brand">Fresh stock</span> : null}
                {product.attributes?.organic ? <span className="pill save">Organic</span> : null}
                {features.returnable ? (
                  <span className="pill">
                    {product.returnWindowDays ? `${product.returnWindowDays}-day return` : "Returnable"}
                  </span>
                ) : (
                  <span className="pill accent">No returns</span>
                )}
                {features.allowSubstitution ? <span className="pill">Substitution allowed</span> : null}
              </div>
            </div>
            <VariantPicker product={product} variants={variants} />
          </div>

          <PdpPromises />

          {/* Amazon Associates: opens only on the visitor's own click; no prices or discounts, which Amazon changes. */}
          <a className="amz-card" href="https://link.amazon/B08wqJBeM" target="_blank" rel="sponsored nofollow noopener">
            <img src="/amazon-card.webp" alt="Also available on Amazon.in. Shop on Amazon.in" width="706" height="214" loading="lazy" />
          </a>

        </div>
      </div>

      {related.length ? (
        <section className="section pdp-related">
          <div className="section-head">
            <h2>Similar products</h2>
          </div>
          <Carousel label="Similar products">
            {related.map((item) => (
              <ProductCard key={item.id} product={item} />
            ))}
          </Carousel>
        </section>
      ) : null}

      {topInCategory.length ? (
        <section className="section pdp-related">
          <div className="section-head">
            <h2>Top picks in {category?.name || "this category"}</h2>
            {category ? <Link className="section-link" href={`/c/${category.slug}`}>View all</Link> : null}
          </div>
          <Carousel label={`Top picks in ${category?.name || "this category"}`}>
            {topInCategory.map((item) => (
              <ProductCard key={item.id} product={item} />
            ))}
          </Carousel>
        </section>
      ) : null}

      {bestDeals.length ? (
        <section className="section pdp-related">
          <div className="section-head">
            <h2>Best deals today</h2>
            <Link className="section-link" href="/c?sort=discount">View all</Link>
          </div>
          <Carousel label="Best deals today">
            {bestDeals.map((item) => (
              <ProductCard key={item.id} product={item} />
            ))}
          </Carousel>
        </section>
      ) : null}
    </div>
  );
}
