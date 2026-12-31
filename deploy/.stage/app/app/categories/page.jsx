import Link from "next/link";
import { getCategories } from "@/lib/api";
import { categoryImage, img } from "@/lib/format";
import CategoryIcon from "@/components/CategoryIcon";

export const metadata = {
  title: "Categories",
  description: "Browse every Hosur Basket department: vegetables, fruits, groceries, personal care and more.",
  alternates: { canonical: "/categories" },
};

// The phone's "Categories" tab: one large card per department, photo on the
// left, name in the middle, a chevron on the right. Each opens that
// department's products.
export default async function CategoriesListPage() {
  const catalog = await getCategories();
  const departments = catalog?.categories || [];

  return (
    <div className="wrap cat-list-page">
      <div className="cat-list-head">
        <Link href="/" className="cat-list-icon-btn" aria-label="Back to home">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 5-7 7 7 7" /></svg>
        </Link>
        <h1>Categories</h1>
        <Link href="/search" className="cat-list-icon-btn" aria-label="Search">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></svg>
        </Link>
      </div>

      {departments.length ? (
        <ul className="cat-list">
          {departments.map((department) => (
            <li key={department.id}>
              <Link href={`/c/${department.slug}`} className="cat-list-card">
                <span className="cat-list-photo">
                  {categoryImage(department) ? (
                    <img src={img(categoryImage(department), 240)} alt="" loading="lazy" />
                  ) : (
                    <CategoryIcon name={department.name} />
                  )}
                </span>
                <span className="cat-list-name">{department.name}</span>
                <svg className="cat-list-chevron" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg>
              </Link>
            </li>
          ))}
          <li>
            <Link href="/c" className="cat-list-card cat-list-all">
              <span className="cat-list-photo">
                <svg width="34" height="34" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="7.5" cy="7.5" r="3.2" /><circle cx="16.5" cy="7.5" r="3.2" /><circle cx="7.5" cy="16.5" r="3.2" /><circle cx="16.5" cy="16.5" r="3.2" /></svg>
              </span>
              <span className="cat-list-name">All Products</span>
              <svg className="cat-list-chevron" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg>
            </Link>
          </li>
        </ul>
      ) : (
        <div className="empty"><h2>Categories are unavailable right now</h2><p>Please refresh in a moment.</p></div>
      )}
    </div>
  );
}
