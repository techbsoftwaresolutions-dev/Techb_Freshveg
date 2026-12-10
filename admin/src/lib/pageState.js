import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useNavigationType } from "react-router-dom";

// Going Back must land on the page exactly as it was left: same tab, filters,
// page number and scroll. Each entry in the browser's history has its own
// location.key, so what a list looked like is remembered under that key.
const STORE = "commerce.admin.pageState";
const MAX_ENTRIES = 60;

let pages = {};
try {
  pages = JSON.parse(sessionStorage.getItem(STORE)) || {};
  // "default" is the key of any page opened from its URL: after a full reload
  // it no longer says which page it belonged to.
  delete pages.default;
} catch {
  // storage unavailable: Back still works until the tab is reloaded
}

function remember(key, name, value) {
  const { [key]: entry, ...rest } = pages;
  pages = { ...rest, [key]: { ...entry, [name]: value } }; // newest last
  for (const old of Object.keys(pages).slice(0, -MAX_ENTRIES)) delete pages[old];
  try {
    sessionStorage.setItem(STORE, JSON.stringify(pages));
  } catch {
    // same as above
  }
}

// useState for a list's tab, filters or page number, kept for when the person
// comes back. A fresh visit (a menu click) starts from `initial` as usual.
export function usePageState(name, initial) {
  const { key, pathname } = useLocation();
  const slot = `${pathname}|${name}`;
  const [value, setValue] = useState(() => {
    const entry = pages[key];
    if (entry && slot in entry) return entry[slot];
    return typeof initial === "function" ? initial() : initial;
  });
  useEffect(() => remember(key, slot, value), [key, slot, value]);
  return [value, setValue];
}

// Back to the page the person came from; `fallback` is for a page opened
// straight from a link, with nothing before it.
export function useGoBack(fallback) {
  const navigate = useNavigate();
  return () => (window.history.state?.idx > 0 ? navigate(-1) : navigate(fallback, { replace: true }));
}

// Back returns to the same scroll position; opening a page starts at its top.
export function useScrollMemory() {
  const { key, pathname } = useLocation();
  const type = useNavigationType();
  const keyRef = useRef(key);
  const pathRef = useRef(pathname);

  useEffect(() => {
    window.history.scrollRestoration = "manual";
    let timer;
    const onScroll = () => {
      const at = keyRef.current;
      const y = window.scrollY;
      clearTimeout(timer);
      timer = setTimeout(() => remember(at, "scroll", y), 100);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      clearTimeout(timer);
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  useLayoutEffect(() => {
    const moved = pathRef.current !== pathname;
    keyRef.current = key;
    pathRef.current = pathname;
    if (type !== "POP") {
      if (moved) window.scrollTo(0, 0);
      return undefined;
    }
    const target = pages[key]?.scroll || 0;
    if (!target) {
      if (moved) window.scrollTo(0, 0);
      return undefined;
    }
    // The rows load after the page opens, so keep trying until it is tall enough.
    let tries = 0;
    const timer = setInterval(() => {
      window.scrollTo(0, target);
      if (Math.abs(window.scrollY - target) < 2 || ++tries > 40) stop();
    }, 50);
    const stop = () => clearInterval(timer);
    // The person scrolling for themselves wins.
    window.addEventListener("wheel", stop, { once: true, passive: true });
    window.addEventListener("touchstart", stop, { once: true, passive: true });
    return () => {
      stop();
      window.removeEventListener("wheel", stop);
      window.removeEventListener("touchstart", stop);
    };
  }, [key, pathname, type]);
}
