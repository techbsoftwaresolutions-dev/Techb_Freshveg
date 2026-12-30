// Design fixes that travel with the app, so they show even while the live
// website is an older version: no second blank strip above the header, bigger
// combo pictures, no gap under one-line names, the offer banner like the
// website's, only the logo and the text on the policy pages, and the app
// version under Delete account.
//
// They are copies of the "Customer app" rules in website/app/globals.css. A
// website that has them defines --safe-top, and then these switch themselves
// off, so later design changes on the website are never held back by the app.
const CSS = `
html.hb-app { --safe-bottom: 0px; }
@media (max-width: 720px) { html.hb-app .header, html.hb-app .utility { padding-top: 0 !important; } }
html.hb-app .ae-head { padding-top: 14px !important; }
html.hb-app .placed-toast { top: 12px !important; }
html.hb-app .placed-toast.order-notice-toast { top: 92px !important; }
@media (max-width: 760px), (orientation: portrait) { html.hb-app .hbl-stage { padding-top: 26px !important; } }
@media (max-width: 760px) and (max-height: 720px) { html.hb-app .hbl-stage { padding-top: 12px !important; } }
@media (max-width: 900px) {
  .hb-app .card .card-name:not(:has(.card-name-ta)) { height: auto !important; min-height: 0 !important; }
  .hb-app .card .card-meta { height: 18px !important; min-height: 18px !important; margin: 1px 0 2px !important; }
}
@media (max-width: 900px) {
  .hb-app .card:has(a[href^="/p/combo"]) .card-media-wrap { margin: 0 -7px 4px !important; }
  .hb-app .card:has(a[href^="/p/combo"]) .card-media { aspect-ratio: auto !important; }
  .hb-app .card:has(a[href^="/p/combo"]) .card-media img {
    height: auto !important; aspect-ratio: auto !important; padding: 35px 0 0 !important;
  }
}
@media (max-width: 560px) {
  html.hb-app .op-wrap { padding: 12px; }
  html.hb-app .op-card.op-coupon { min-height: 236px; border-radius: 20px; }
  html.hb-app .op-coupon .op-body { padding: 22px 14px 22px 18px; }
  html.hb-app .op-coupon .op-copy { padding: 0; gap: 8px; max-width: 54%; }
  html.hb-app .op-coupon .op-tag { font-size: 10.5px; padding: 4px 10px; }
  html.hb-app .op-coupon .op-copy strong { font-size: clamp(27px, 8.4vw, 36px); line-height: 1.1; }
  html.hb-app .op-coupon .op-copy > span:not(.op-tag) { font-size: 13px; line-height: 1.35; }
  html.hb-app .op-coupon .op-code { display: flex; width: max-content; max-width: 100%; margin: 5px 0; padding: 4px 6px 4px 9px; gap: 6px; border-radius: 10px; }
  html.hb-app .op-code-icon { flex: none; width: 24px; height: 24px; border-radius: 7px; }
  html.hb-app .op-code-icon svg { width: 13px; height: 13px; }
  html.hb-app .op-code-hint { font-size: 10px; padding-right: 2px; }
  html.hb-app .op-coupon .op-min { font-size: 11px; }
  html.hb-app .op-coupon .op-close { width: 30px; height: 30px; top: 8px; right: 8px; font-size: 19px; }
  html.hb-app .op-art { width: 56%; }
  html.hb-app .op-art img {
    -webkit-mask-image: linear-gradient(to right, transparent 0%, #000 30%);
    mask-image: linear-gradient(to right, transparent 0%, #000 30%);
  }
}
@media (max-width: 345px) { html.hb-app .op-code-hint { display: none; } }
@media (max-width: 900px) {
  body:has(.legal-page) .catbar, body:has(.legal-page) .mobile-nav,
  body:has(.legal-page) .whatsapp-chat { display: none !important; }
  body:has(.legal-page) .location-btn { visibility: hidden !important; }
  html body:has(.legal-page) { padding-bottom: var(--safe-bottom, 0px) !important; }
}
.acct-m::after { content: "Version __VERSION__"; display: block; margin: 16px 0 8px; text-align: center; font-size: 13px; color: var(--text-muted); }
`;

export const siteFixes = (version) => `
(function () {
  try {
    if (!/(^|\\.)hosurbasket\\.com$/.test(location.hostname)) return; // never on bank pages
    var sheet = new CSSStyleSheet();
    sheet.replaceSync(${JSON.stringify(CSS.replace("__VERSION__", version))});
    document.adoptedStyleSheets = [sheet];
    var check = function () {
      if (getComputedStyle(document.documentElement).getPropertyValue("--safe-top").trim()) sheet.disabled = true;
    };
    document.addEventListener("DOMContentLoaded", check);
    window.addEventListener("load", check);
  } catch (e) {}
})();
true;`;
