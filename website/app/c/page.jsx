import Link from "next/link";
import { Suspense } from "react";
import { getCategories, getFacets, getProducts } from "@/lib/api";
import ProductCard from "@/components/ProductCard";
import Filters, { ActiveFilters, SortBar } from "@/components/Filters";
import DepartmentNav from "@/components/DepartmentNav";
import InfiniteProducts from "@/components/InfiniteProducts";
import ListingScrollMemory from "@/components/ListingScrollMemory";
import { DeliveryBar, MobileChips, MobileRail } from "@/components/MobileBrowse";
import { SearchHead, SearchProvider, SearchSwap } from "@/components/ListingSearch";
import NoProducts from "@/components/NoProducts";

export const metadata = {
  title: "All categories",
  description:
    "Every department at Hosur Basket — fruit and vegetables, grocery, personal care, household and general store.",
  alternates: { canonical: "/c" },
};

// ?offer=<kind> opens the page as that offer's own listing.
const OFFER_TITLES = { discount: "Discounts", special: "Special Offers", combo: "Combo Offers" };

// Twelve fills the four-column grid exactly three times, so the last row of
// a full page is never a ragged one or two cards.
const PER_PAGE = 12;

export default async function CategoriesPage({ searchParams }) {
  const query = (await searchParams) || {};
  const page = Number(query.page) || 1;
  const offerTitle = Object.hasOwn(OFFER_TITLES, query.offer) ? OFFER_TITLES[query.offer] : "";

  // Everything but the page number: the phone's infinite scroll reuses it to
  // fetch the pages after this one.
  const listQuery = {
    limit: PER_PAGE,
    ...(query.category ? { category: query.category } : {}),
    ...(query.sort ? { sort: query.sort } : {}),
    ...(query.offers === "true" ? { offers: "true" } : {}),
    ...(offerTitle ? { offer: query.offer } : {}),
    // The filter panel's choices: brands and price ranges (any number ticked),
    // in stock only.
    ...(query.brand ? { brand: query.brand } : {}),
    ...(query.price ? { price: query.price } : {}),
    ...(query.inStock === "true" ? { inStock: "true" } : {}),
  };

  const [catalog, result, facetData] = await Promise.all([
    getCategories(),
    getProducts({ ...listQuery, page }),
    getFacets(query.category),
  ]);
  const facets = {
    filters: [],
    brands: facetData?.brands || [],
    priceBands: facetData?.priceBands || [],
    availability: facetData?.availability,
  };

  const departments = catalog?.categories || [];
  const products = result?.items || [];
  const meta = result?.meta;

  // "All Fresh Fruits" in the side panel lands here as ?category=<department>:
  // the same page, just the product list narrowed to that department.
  const activeDepartment = query.category
    ? departments.find((d) => d.slug === query.category) || null
    : null;
  const heading = offerTitle || (activeDepartment ? activeDepartment.name : "All products");

  return (
    <SearchProvider className="wrap">
      <SearchHead title={heading} searchName={activeDepartment || offerTitle ? heading : ""} backHref={activeDepartment ? "/c" : "/"} />

      <nav className="crumbs" aria-label="Breadcrumb">
        <Link href="/">Home</Link>
        {" › "}
        {activeDepartment || offerTitle ? (
          <>
            <Link href="/c">All categories</Link>
            {" › "}
            <span>{heading}</span>
          </>
        ) : (
          <span>All categories</span>
        )}
      </nav>

      <div className="split cat-layout has-rail">
        <ListingScrollMemory />
        <MobileRail departments={departments} activeSlug={activeDepartment?.slug || null} />

        {/* Same dropdown panel as the category pages: All products opens to
            every department, each department opens to its aisles. Real links,
            so a crawler can follow them. */}
        <div className="cat-side">
          <DepartmentNav
            departments={departments}
            activeSlug={activeDepartment?.slug || null}
            total={activeDepartment ? null : meta?.total}
          />
          <Suspense fallback={<aside />}>
            <Filters {...facets} />
          </Suspense>
        </div>

        <div>
          <MobileChips facets={facets} />

          <SearchSwap query={listQuery}>
          <div className="browse-head">
            <h1>
              {heading}
              {meta?.total ? <span className="browse-count">{meta.total} items</span> : null}
            </h1>
            <Suspense fallback={null}>
              <SortBar />
            </Suspense>
          </div>

          <Suspense fallback={null}>
            <ActiveFilters {...facets} />
          </Suspense>

          {products.length ? (
            <>
              <div className="product-grid wide">
                {products.map((product) => (
                  <ProductCard key={product.id} product={product} />
                ))}
              </div>

              {meta && meta.pages > page ? (
                <InfiniteProducts
                  key={JSON.stringify(listQuery)}
                  query={listQuery}
                  startPage={page + 1}
                  pages={meta.pages}
                  seenIds={products.map((p) => p.id)}
                />
              ) : null}
            </>
          ) : query.brand || query.price || query.inStock === "true" ? (
            <NoProducts
              compact
              text="Try another price range or brand."
              cta="Clear filters"
              href={query.category ? `/c?category=${query.category}` : "/c"}
            />
          ) : (
            <NoProducts compact after="yet" cta="Go to home" href="/" />
          )}
          </SearchSwap>
        </div>
      </div>

      <DeliveryBar />
    </SearchProvider>
  );
}
