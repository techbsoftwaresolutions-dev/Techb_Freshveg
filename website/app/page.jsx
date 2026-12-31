import Link from "next/link";
import { categoryImage, img, imgNoBackground } from "@/lib/format";
import { getBanners, getHome, getPosts, getProducts } from "@/lib/api";
import ProductCard from "@/components/ProductCard";
import Carousel from "@/components/Carousel";
import LazySection from "@/components/LazySection";
import BlogCard from "@/components/BlogCard";
import BlogCarousel from "@/components/BlogCarousel";
import CategoryIcon from "@/components/CategoryIcon";
import HomeSidebar from "@/components/HomeSidebar";
import HeroCarousel from "@/components/HeroCarousel";
import HomeWishlist from "@/components/HomeWishlist";
import PromoRow from "@/components/PromoRow";
import PromoShopLink from "@/components/PromoShopLink";
import FlashDeal from "@/components/FlashDeal";
import TrustStrip from "@/components/TrustStrip";
import AppDownload from "@/components/AppDownload";
import AfterHoursBanner from "@/components/AfterHoursBanner";

// Flip to true to bring the left department sidebar back on the homepage —
// see the comment beside its render call for what else that involves.
const SHOW_HOME_SIDEBAR = false;

export const metadata = {
  // The layout's title template deliberately does not apply to the root
  // segment, so the brand is spelled out here rather than appended.
  title: "Hosur Basket — fresh fruit, vegetables & groceries delivered",
  description:
    "Same-day delivery on fresh produce, groceries, personal care and household essentials from your Hosur Basket store.",
  alternates: { canonical: "/" },
};

// Hand-made art for the launch coupons, used only until the admin uploads a
// picture for them. The admin's picture always wins.
const PROMO_ART = {
  WEEKEND100: "/promo-weekend-grocery.jpg",
  FIRST30: "/promo-fresh-vegetables-replacement.jpg",
};

// Sold-out products sink to the end of a row rather than leading it — a shelf
// that opens on "Sold out" reads as an empty store.
const inStockFirst = (products) =>
  [...products].sort((a, b) => Number(a.inStock === false) - Number(b.inStock === false));

// Server-rendered, so the whole shelf is in the HTML a crawler receives — no
// spinner, no client fetch waterfall.
export default async function HomePage() {
  const [home, heroBannerData, postData, dealData] = await Promise.all([
    getHome(),
    getBanners("home_hero"),
    getPosts({ limit: 3 }),
    getProducts({ sort: "discount", limit: 24 }),
  ]);
  const latestPosts = postData?.items || [];

  if (!home) {
    return (
      <div className="wrap">
        <div className="empty">
          <h2>The store is unreachable right now</h2>
          <p>Please refresh in a moment.</p>
        </div>
      </div>
    );
  }

  const { offers = [], featured = [], rails = [], offerRails = [], store, categories = [], flashDeal = null } = home;
  // The admin's own empty-state hint is the spec here: "falls back to its
  // built-in hero until you add one" — so a hero banner is optional, and
  // HeroArt below is that fallback, not a placeholder to delete. Every
  // home_hero banner is passed through (not just the first) so more than
  // one rotates.
  const heroBanners = heroBannerData?.banners || [];
  const departments = categories;
  // Customer app only (see globals.css): the grid is two rows of four — Combo
  // Offers first, the next departments, then "All Categories", which holds the
  // rest. The website still shows every department in the admin's order.
  const APP_TILES = 7;
  const comboTile = departments.find((department) => department.slug === "combo-offers");
  const appTiles = departments.filter((department) => department !== comboTile).slice(0, comboTile ? APP_TILES - 1 : APP_TILES);
  const appTileClass = (department) =>
    department === comboTile ? " top-cat-combo" : appTiles.includes(department) ? "" : " top-cat-extra";
  // Below this many products, a row reads as empty rather than curated.
  const MIN_ROW_ITEMS = 4;
  // Best sellers are things you can buy right now — a sold-out item has no
  // place in the row that sells hardest.
  const bestSellers = featured.filter((product) => product.inStock !== false).slice(0, 10);
  const trending = inStockFirst(featured.slice(10));
  // The biggest discounts you can buy right now (same row as on product pages),
  // without repeating the combos shown just above it.
  const comboIds = new Set(offerRails.filter((rail) => rail.kind === "combo").flatMap((rail) => rail.products.map((product) => product.id)));
  const bestDeals = (dealData?.items || []).filter((product) => product.inStock !== false && !comboIds.has(product.id)).slice(0, 12);

  const promoSlider = offers.length ? (
            <PromoRow count={Math.min(offers.length, 6)}>
              {offers.slice(0, 6).map((offer, index) => (
                <article key={offer.id} className={`promo tone-${index % 3}`}>
                  {offer.image || PROMO_ART[offer.code] ? (
                    <img
                      src={offer.image ? img(offer.image, 600) : PROMO_ART[offer.code]}
                      alt=""
                      className="promo-image"
                    />
                  ) : null}
                  <div className="promo-copy">
                    <h2 className="promo-title">{offer.title}</h2>
                    {offer.badge ? <span className="promo-badge">{offer.badge}</span> : null}
                    <p>
                      {offer.description}
                      {offer.code ? (
                        <>
                          {" "}Use code <strong>{offer.code}</strong>.
                        </>
                      ) : null}
                    </p>
                    <PromoShopLink
                      href={offer.categorySlug ? `/c/${offer.categorySlug}` : "/c?sort=discount"}
                      code={offer.code}
                      className="pill-btn"
                    >
                      Shop Now
                      <IconArrow />
                    </PromoShopLink>
                  </div>
                </article>
              ))}
            </PromoRow>
          ) : null;

  // One row of products the admin tagged with an offer kind.
  const offerRow = (rail) => (
    <section key={rail.kind} className="section offer-section" id={`offers-${rail.kind}`}>
      <SectionHead title={rail.title} href={rail.kind === "combo" && categories.some((c) => c.slug === "combo-offers") ? "/c/combo-offers" : `/c?offer=${rail.kind}`} linkLabel="View All" />
      <Carousel label={rail.title}>
        {inStockFirst(rail.products).map((product) => (
          <ProductCard key={product.id} product={product} />
        ))}
      </Carousel>
    </section>
  );

  // Fancy and General Store sit straight under Discounts, in this order, whatever
  // the admin names them. Other departments named "Top Pick ..." sit together
  // under the deals; the rest keep their place further down.
  const AFTER_DISCOUNTS = ["fancy-personal-care", "general-store"];
  const shownRails = rails.filter((rail) => rail.products.length >= MIN_ROW_ITEMS);
  const afterDiscountRails = AFTER_DISCOUNTS.map((slug) => shownRails.find((rail) => rail.category.slug === slug)).filter(Boolean);
  const remainingRails = shownRails.filter((rail) => !afterDiscountRails.includes(rail));
  const isTopPick = (rail) => /^top picks?\b/i.test(rail.category.name.trim());
  const topPickRails = remainingRails.filter(isTopPick);
  const otherRails = remainingRails.filter((rail) => !isTopPick(rail));
  const departmentRow = (rail) => (
    <section key={rail.category.id} className="section">
      <SectionHead title={rail.category.name} href={`/c/${rail.category.slug}`} linkLabel="View All" />
      <Carousel label={rail.category.name}>
        {inStockFirst(rail.products).map((product) => (
          <ProductCard key={product.id} product={product} />
        ))}
      </Carousel>
    </section>
  );

  return (
    <div className="wrap">
      <div className="home-layout">
        {SHOW_HOME_SIDEBAR ? (
          <HomeSidebar departments={departments} hasOffers={offers.length > 0} />
        ) : null}

        <div className="home-main">
          <AfterHoursBanner />
          {/* Customer app only (html.hb-app): the offers slider replaces the
              hero banner at the top. Hidden on the website. */}
          <div className="promo-app-top">{promoSlider}</div>
          <HeroCarousel banners={heroBanners} categories={categories} fallbackArt={<HeroArt />} />

          <TrustStrip prepTimeMinutes={store?.prepTimeMinutes} />

          {/* Departments as tiles — the one grid a returning shopper scans
              before typing a search. */}
          {departments.length ? (
            <section className="section home-categories">
              <SectionHead title="Shop by Category" href="/c" linkLabel="View All" />
              <nav className="top-cats" aria-label="Departments">
                {departments.map((department) => (
                  <Link key={department.id} href={`/c/${department.slug}`} className={`top-cat${appTileClass(department)}`}>
                    <span className="top-cat-icon">
                      {categoryImage(department) ? (
                        <>
                          <img src={img(categoryImage(department), 160)} alt="" className="top-cat-photo" />
                          {/* Customer app only: the photo without its backdrop, so the
                              tile's own colour shows. Lazy, so the website (where it is
                              hidden) never downloads it. */}
                          <img src={imgNoBackground(categoryImage(department), 300)} alt="" className="top-cat-photo-app" loading="lazy" />
                        </>
                      ) : (
                        <CategoryIcon name={department.name} />
                      )}
                    </span>
                    <span className="top-cat-name">{department.name}</span>
                  </Link>
                ))}
                <Link href="/categories" className="top-cat top-cat-all">
                  <span className="top-cat-icon">
                    <svg width="34" height="34" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                      <circle cx="7.5" cy="7.5" r="3.3" />
                      <circle cx="16.5" cy="7.5" r="3.3" />
                      <circle cx="7.5" cy="16.5" r="3.3" />
                      <circle cx="16.5" cy="16.5" r="3.3" />
                    </svg>
                  </span>
                  <span className="top-cat-name">All Categories</span>
                </Link>
              </nav>
            </section>
          ) : null}

          {/* Combo Offers come first, straight under the categories. */}
          {offerRails.filter((rail) => rail.kind === "combo").map(offerRow)}

          {bestDeals.length ? (
            <section className="section" id="best-deals">
              <SectionHead title="Best deals today" href="/c?sort=discount" linkLabel="View All" />
              <Carousel label="Best deals today">
                {bestDeals.map((product) => (
                  <ProductCard key={product.id} product={product} />
                ))}
              </Carousel>
            </section>
          ) : null}

          {topPickRails.map(departmentRow)}

          {/* Website: the offers slider sits here, under the top picks.
              The customer app shows it at the top instead (see above). */}
          <div className="promo-site">{promoSlider}</div>

          <HomeWishlist />

          {bestSellers.length ? (
            <section className="section">
              <SectionHead title="Best Sellers" href="/c" linkLabel="View All" />
              <Carousel label="Best Sellers">
                {bestSellers.map((product) => (
                  <ProductCard key={product.id} product={product} />
                ))}
              </Carousel>
            </section>
          ) : null}

          {/* Products the admin tagged Discount / Special offer (combos are above),
              each kind in its own row. A kind with no products has no row. */}
          {offerRails.filter((rail) => rail.kind !== "combo").map(offerRow)}

          {afterDiscountRails.map(departmentRow)}

          {flashDeal ? <FlashDeal deal={flashDeal} /> : null}

          {trending.length >= MIN_ROW_ITEMS ? (
            <section className="section">
              <SectionHead title="Trending Now" />
              <Carousel label="Trending Now">
                {trending.map((product) => (
                  <ProductCard key={product.id} product={product} />
                ))}
              </Carousel>
            </section>
          ) : null}

          {/* The other departments build only as you scroll to them. */}
          {otherRails.map((rail) => (
            <LazySection key={rail.category.id}>{departmentRow(rail)}</LazySection>
          ))}

          {latestPosts.length ? (
            <section className="section">
              <div className="section-head home-blog-head">
                <div>
                  <h2>From Our Blog</h2>
                </div>
                <Link href="/blog" className="section-link">
                  All Posts
                  <IconArrow />
                </Link>
              </div>
              <BlogCarousel>
                {latestPosts.map((post) => (
                  <BlogCard key={post.id} post={post} arrow />
                ))}
              </BlogCarousel>
            </section>
          ) : null}

          <AppDownload />
        </div>
      </div>
    </div>
  );
}

function SectionHead({ title, href, linkLabel, accent = false }) {
  return (
    <div className="section-head">
      <h2 className={accent ? "accent" : undefined}>{title}</h2>
      {href ? (
        <Link href={href} className="section-link">
          {linkLabel}
          <IconArrow />
        </Link>
      ) : null}
    </div>
  );
}

// A small abstract mark for the hero — layered, tinted shapes rather than a
// stand-in product photo the store doesn't have. Shown only when there is no
// admin-managed hero banner.
function HeroArt() {
  return (
    <svg className="hero-art" viewBox="0 0 220 190" fill="none" aria-hidden="true">
      <ellipse cx="110" cy="168" rx="88" ry="14" fill="var(--brand-soft)" />
      <circle cx="70" cy="88" r="52" fill="var(--brand-soft)" />
      <circle cx="150" cy="70" r="34" fill="var(--accent)" fillOpacity="0.85" />
      <circle cx="72" cy="92" r="40" fill="var(--brand)" fillOpacity="0.9" />
      <circle cx="118" cy="122" r="24" fill="var(--save)" fillOpacity="0.85" />
      <circle cx="150" cy="70" r="34" fill="none" stroke="var(--surface)" strokeWidth="3" />
      <circle cx="72" cy="92" r="40" fill="none" stroke="var(--surface)" strokeWidth="3" />
      <circle cx="118" cy="122" r="24" fill="none" stroke="var(--surface)" strokeWidth="3" />
    </svg>
  );
}

const iconProps = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
};

function IconArrow() {
  return (
    <svg {...iconProps} width="15" height="15" className="icon-arrow">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

function IconGrid() {
  return (
    <svg {...iconProps} width="18" height="18">
      <rect x="4" y="4" width="6.5" height="6.5" rx="2" />
      <rect x="13.5" y="4" width="6.5" height="6.5" rx="2" />
      <rect x="4" y="13.5" width="6.5" height="6.5" rx="2" />
      <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="2" />
    </svg>
  );
}

function IconLeafBadge() {
  return (
    <svg {...iconProps} width="24" height="24">
      <path d="M5 19c0-8 5-13 15-14-1 10-6 15-14 15" />
      <path d="M5 19c3-4 6-7 10-9" />
    </svg>
  );
}

function IconTruck() {
  return (
    <svg {...iconProps} width="24" height="24">
      <path d="M2 6.5h11.5v9.5H2z" />
      <path d="M13.5 10h4.2l3.3 3.2V16h-7.5" />
      <circle cx="6.5" cy="17.8" r="1.7" />
      <circle cx="17" cy="17.8" r="1.7" />
    </svg>
  );
}

function IconShield() {
  return (
    <svg {...iconProps} width="24" height="24">
      <path d="M12 3 4 6v6c0 5 3.4 8.4 8 9 4.6-.6 8-4 8-9V6l-8-3Z" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  );
}
