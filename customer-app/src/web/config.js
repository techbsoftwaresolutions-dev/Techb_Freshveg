import Constants from "expo-constants";

const LIVE = "https://hosurbasket.com";
const configured = String(Constants.expoConfig?.extra?.webBaseUrl || "").replace(/\/+$/, "");

// The website this app shows.
//  - While developing (Expo on your computer): the website running on that same
//    computer, port 3100, so changes show before they are published.
//  - In the "HB Test" app (npm run build:test): the website on the computer
//    that built it, so changes can be tried on a phone before they are published.
//  - In an installed build: WEB_BASE_URL, or the live site.
function resolveSite() {
  const testSite = Constants.expoConfig?.extra?.testSite;
  if (testSite) return testSite;
  if (__DEV__) {
    const host = String(Constants.expoConfig?.hostUri || "").split(":")[0];
    if (/^(localhost|\d{1,3}(\.\d{1,3}){3})$/.test(host)) return `http://${host}:3100`;
  }
  return /^https:\/\//.test(configured) ? configured : LIVE;
}

export const SITE = resolveSite();

const hostOf = (url) => (/^https?:\/\/([^/?#]+)/i.exec(url)?.[1] || "").toLowerCase().replace(/^www\./, "");

export const isOurs = (url) => hostOf(url) === hostOf(SITE);

// Links that belong in another app, even when tapped as ordinary links.
const ELSEWHERE = /(^|\.)(wa\.me|whatsapp\.com|facebook\.com|instagram\.com|youtube\.com|youtu\.be|sharechat\.com|maps\.google\.com|maps\.app\.goo\.gl|play\.google\.com)$/;

export const isElsewhere = (url) => ELSEWHERE.test(hostOf(url)) || /^https?:\/\/(www\.)?google\.[a-z.]+\/maps/i.test(url);
