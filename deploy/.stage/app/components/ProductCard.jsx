import Link from "next/link";
import { discountPct, img, offerLabel, placeholderArt, productMedia, rupees } from "@/lib/format";
import AddToCart from "./AddToCart";
import WishlistButton from "./WishlistButton";

// Server-rendered: the card itself is HTML a crawler can read, with only the
// add-to-cart control hydrated as a client island.
export default function ProductCard({ product }) {
  const price = product.priceFrom;
  const mrp = product.mrpFrom;
  const off = discountPct(mrp, price);
  const primaryMedia = productMedia(product)[0];
  const image = primaryMedia?.url;
  // Falls back to dead-center for older photos saved before this existed.
  const focalX = primaryMedia?.focalX ?? 50;
  const focalY = primaryMedia?.focalY ?? 50;
  const objectPosition = product.slug === "pencil-sharpener" ? "53% 50%" : `${focalX}% ${focalY}%`;
  const outOfStock = product.inStock === false;

  const multi = product.variantCount > 1;
  // What the price actually buys. A figure with no size beside it cannot be
  // compared — ₹155 means nothing until you know it is 5 kg. The API sends the
  // default variant's pack size; the unit is the fallback for older payloads.
  const size = product.packLabel || product.unit || "";

  // Sold out means there's nothing to view — a details page for a product
  // you can't buy just wastes the tap, so the card stops navigating and only
  // the built-in "Out of stock" pill/overlay is left to look at.
  const MediaWrap = outOfStock ? "div" : Link;
  const mediaProps = outOfStock ? {} : { href: `/p/${product.slug}` };
  const NameWrap = outOfStock ? "div" : Link;
  const nameProps = outOfStock ? {} : { href: `/p/${product.slug}` };

  return (
    <article className={`card${product.offer?.kind === "combo" ? " card-combo" : ""}`}>
      <div className="card-media-wrap">
        <MediaWrap {...mediaProps} className="card-media" aria-label={product.name}>
          {image ? (
            <img
              src={img(image, 500)}
              alt={product.name}
              loading="lazy"
              decoding="async"
              style={{ objectPosition }}
            />
          ) : (
            <span className="card-noimg">
              <span className="card-noimg-art" aria-hidden="true">{placeholderArt(product)}</span>
              <span>No Image Available</span>
            </span>
          )}
          {off > 0 && !outOfStock ? <span className="badge">{off}%<br />OFF</span> : null}
          {outOfStock ? (
            <span className="out-overlay">
              <span className="pill danger">Out of stock</span>
            </span>
          ) : null}
        </MediaWrap>
        <WishlistButton productId={product.id} variantId={product.defaultVariant} />
      </div>

      <NameWrap {...nameProps}>
        {/* English / Tamil on one line: "Onion / வெங்காயம்". */}
        <h3 className="card-name" title={fullName(product)}>
          {product.name}
          <OtherNames product={product} />
        </h3>
      </NameWrap>
      <div className="card-meta">
        <span className="card-pack">{size}</span>
        {offerLabel(product.offer) ? <span className={`offer-tag ${product.offer.kind}`}>{offerLabel(product.offer)}</span> : null}
      </div>

      <div className="card-foot">
        <div>
          <span className="price">{rupees(price)}</span>
          {off > 0 ? <span className="mrp">{rupees(mrp)}</span> : null}
        </div>
        <AddToCart variantId={product.defaultVariant} disabled={outOfStock} />
      </div>
    </article>
  );
}

// The Tamil and/or Tanglish names after the English one, as the store chose in
// Settings → Website, always in the order English / Tanglish / Tamil:
// "Onion / vengaayam / வெங்காயம்".
export function fullName(product) {
  const ta = product?.nameTa || "";
  const tg = product?.nameTanglish || "";
  return [product?.name || "", tg ? ` / ${tg}` : "", ta ? ` / ${ta}` : ""].join("");
}

export function OtherNames({ product, className = "card-name-ta" }) {
  const ta = product?.nameTa || "";
  const tg = product?.nameTanglish || "";
  if (!ta && !tg) return null;
  return (
    <span className={className}>
      {tg ? ` / ${tg}` : null}
      {ta ? (
        <>
          {" / "}
          <span lang="ta">{ta}</span>
        </>
      ) : null}
    </span>
  );
}
