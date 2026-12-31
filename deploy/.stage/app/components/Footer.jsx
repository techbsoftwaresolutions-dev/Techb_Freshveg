import Link from "next/link";
import ContactUs from "./ContactUs";
import CallButton from "./CallButton";
import OpenCartLink from "./OpenCartLink";

const AREAS = [
  "Hosur Busstand",
  "Hosur NGGO Colony",
  "Hosur Basthi",
  "Hosur Checkpost",
  "Hosur Municipality",
  "Hosur Teacher Colony",
  "Hosur Kcc Nagar",
  "Hosur Moovendhar Nagar",
  "Hosur Indira Nagar",
  "Hosur Tirumala Nagar",
  "Hosur Ashok Nagar",
  "Hosur Brindavan Nagar",
  "Hosur Kurinji Nagar",
];

// Only pages that exist are linked. Careers and FAQs have no route yet —
// they join these lists when they do, rather than sitting here as links
// that go nowhere.
export default function Footer({ categories = [] }) {
  return (
    <footer className="footer">
      <div className="wrap">
        <div className="footer-grid">
          <div className="footer-brand">
            <Link href="/" className="footer-logo">
              <img src="/logo-horizontal.png" alt="Hosur Basket — your everyday supermarket" className="footer-logo-img" width="216" height="60" />
            </Link>
            <p>
              Fresh fruit, vegetables, groceries and household essentials, delivered from your
              Hosur Basket store.
            </p>
            <div className="footer-areas">
              <h2 className="footer-heading">Hosur Areas We Serve</h2>
              <ul>
                {AREAS.map((area) => (
                  <li key={area}>{area}</li>
                ))}
              </ul>
            </div>
          </div>

          <div>
            <h2 className="footer-heading">Shop</h2>
            <ul>
              {categories.slice(0, 6).map((category) => (
                <li key={category.id}>
                  <Link href={`/c/${category.slug}`}>{category.name}</Link>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h2 className="footer-heading">Customer Care</h2>
            <ul>
              <li><Link href="/help">Help Center</Link></li>
              <li><Link href="/delivery-areas">Delivery Areas</Link></li>
              <li><Link href="/blog">Blog</Link></li>
              <li><Link href="/picks">Picks on Amazon</Link></li>
              <li><Link href="/track-order">Track Order</Link></li>
              <li><Link href="/returns">Returns &amp; Refunds</Link></li>
              <li><ContactUs /></li>
              <li><Link href="/about">About Us</Link></li>
              <li><Link href="/contact">Contact Details</Link></li>
              <li><Link href="/terms">Terms &amp; Conditions</Link></li>
              <li><Link href="/privacy">Privacy Policy</Link></li>
              <li><Link href="/refund-policy">Cancellation &amp; Refund Policy</Link></li>
              <li><Link href="/delete-account">Delete Account</Link></li>
            </ul>
          </div>

          <div>
            <h2 className="footer-heading">My Account</h2>
            <ul>
              <li><Link href="/account">Account</Link></li>
              <li><Link href="/orders">My Orders</Link></li>
              <li><OpenCartLink>Cart</OpenCartLink></li>
              <li><Link href="/login">Sign In</Link></li>
            </ul>
          </div>

          <div>
            <h2 className="footer-heading">Get in Touch</h2>
            <ul className="footer-contact">
              <li>
                <CallButton phone="+919003597158" label="+91 90035 97158" title="Call Hosur Basket" className="footer-link-btn">
                  +91 90035 97158
                </CallButton>
              </li>
              <li>
                <a href="https://hosurbasket.com">hosurbasket.com</a>
              </li>
              <li>
                <address>#74/22, GKD Nagar, Avalapalli Road, Hosur 635109</address>
              </li>
            </ul>
            <div className="footer-social" role="group" aria-label="Social media">
              <a className="footer-social-icon" href="https://www.facebook.com/share/1CiLbxkfMn/" target="_blank" rel="noopener noreferrer" aria-label="Facebook">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
                  <path d="M13.5 21v-7.5h2.6l.4-3h-3V8.6c0-.9.3-1.5 1.6-1.5h1.6V4.4c-.3 0-1.3-.1-2.4-.1-2.4 0-4 1.4-4 4.1v2.1H7.6v3h2.7V21h3.2z" />
                </svg>
              </a>
              <a className="footer-social-icon" href="https://www.instagram.com/hosurbasket23/" target="_blank" rel="noopener noreferrer" aria-label="Instagram">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                  <rect x="3.5" y="3.5" width="17" height="17" rx="5" />
                  <circle cx="12" cy="12" r="4" />
                  <circle cx="17.4" cy="6.6" r="1" fill="currentColor" stroke="none" />
                </svg>
              </a>
              <a className="footer-social-icon" href="https://www.youtube.com/@Hosurbasket" target="_blank" rel="noopener noreferrer" aria-label="YouTube">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                  <rect x="2.5" y="5.5" width="19" height="13" rx="4" />
                  <path d="m10 9.2 5 2.8-5 2.8z" fill="currentColor" stroke="none" />
                </svg>
              </a>
            </div>
          </div>
        </div>

        <div className="footer-base">
          <span>© {new Date().getFullYear()} Hosur Basket. All rights reserved.</span>
        </div>
      </div>
    </footer>
  );
}
