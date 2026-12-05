"use client";

import { useEffect, useRef } from "react";

// The home page's blog posts. On a desktop it is the usual grid; on a phone or
// tablet the same cards become a swipeable row that also moves by itself, one
// card at a time, and starts again from the first after the last. It pauses
// while a finger or the pointer is on it, and does not move at all for people
// who have asked for reduced motion.
export default function BlogCarousel({ children }) {
  const ref = useRef(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;

    const narrow = window.matchMedia("(max-width: 960px)");
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    let paused = false;
    let resume = null;

    const hold = () => {
      paused = true;
      clearTimeout(resume);
    };
    // Give the reader a few seconds after they let go before it moves again.
    const release = () => {
      clearTimeout(resume);
      resume = setTimeout(() => {
        paused = false;
      }, 4000);
    };

    const next = () => {
      if (paused || document.hidden || !narrow.matches || reduce.matches) return;
      const cards = el.children;
      if (cards.length < 2) return;
      const step = cards[1].offsetLeft - cards[0].offsetLeft;
      const atEnd = el.scrollLeft >= el.scrollWidth - el.clientWidth - 4;
      el.scrollTo({ left: atEnd ? 0 : el.scrollLeft + step, behavior: "smooth" });
    };

    const timer = setInterval(next, 3500);
    el.addEventListener("pointerdown", hold);
    el.addEventListener("touchstart", hold, { passive: true });
    el.addEventListener("pointerup", release);
    el.addEventListener("touchend", release, { passive: true });
    el.addEventListener("mouseenter", hold);
    el.addEventListener("mouseleave", release);
    el.addEventListener("focusin", hold);
    el.addEventListener("focusout", release);

    return () => {
      clearInterval(timer);
      clearTimeout(resume);
      el.removeEventListener("pointerdown", hold);
      el.removeEventListener("touchstart", hold);
      el.removeEventListener("pointerup", release);
      el.removeEventListener("touchend", release);
      el.removeEventListener("mouseenter", hold);
      el.removeEventListener("mouseleave", release);
      el.removeEventListener("focusin", hold);
      el.removeEventListener("focusout", release);
    };
  }, []);

  return (
    <div ref={ref} className="blog-grid home-blog blog-rail">
      {children}
    </div>
  );
}
