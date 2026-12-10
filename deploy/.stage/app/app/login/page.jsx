"use client";

import { Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/components/Providers";
import { api } from "@/lib/client-api";
import { rupees } from "@/lib/format";

const REF_KEY = "commerce.web.ref";

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="wrap"><div className="empty">Loading…</div></div>}>
      <LoginForm />
    </Suspense>
  );
}

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  // Where to go after signing in. Checkout, orders and the like return the
  // customer to what they were doing; signing in from the Account tab lands on
  // the home page. Only on-site paths are accepted.
  const wanted = params.get("next") || "/";
  const next = !wanted.startsWith("/") || wanted.startsWith("//") || wanted === "/account" ? "/" : wanted;
  const { requestOtp, verifyOtp, signedIn } = useAuth();

  const [step, setStep] = useState("phone");
  // Only Login now: the mobile number, then a one-time code. A first login
  // creates the account. (The Sign Up form below is kept but never shown.)
  const [mode] = useState("login");
  const signup = mode === "signup";
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [devCode, setDevCode] = useState(null);
  const [rolling, setRolling] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [secondsLeft, setSecondsLeft] = useState(0);
  const timer = useRef(null);

  // A friend's code: from an invite link (?ref=CODE, remembered in case the
  // page is reloaded) or typed here. It is only used if this turns out to be
  // a brand-new account.
  const [refCode, setRefCode] = useState("");
  const [refOpen, setRefOpen] = useState(false);
  const [refInfo, setRefInfo] = useState(null);

  useEffect(() => {
    let value = (params.get("ref") || "").trim().toUpperCase();
    try {
      if (value) localStorage.setItem(REF_KEY, value);
      else value = localStorage.getItem(REF_KEY) || "";
    } catch {}
    if (value) {
      setRefCode(value);
      setRefOpen(true);
    }
  }, [params]);

  useEffect(() => {
    const value = refCode.trim();
    if (value.length < 4) {
      setRefInfo(null);
      return undefined;
    }
    const timer2 = setTimeout(() => {
      api
        .get(`/referrals/validate/${encodeURIComponent(value)}`)
        .then((data) => setRefInfo(data))
        .catch(() => setRefInfo(null));
    }, 350);
    return () => clearTimeout(timer2);
  }, [refCode]);

  useEffect(() => {
    if (signedIn) router.replace(next);
  }, [signedIn, next, router]);

  useEffect(() => () => clearInterval(timer.current), []);

  function countdown(seconds) {
    setSecondsLeft(seconds);
    clearInterval(timer.current);
    timer.current = setInterval(() => {
      setSecondsLeft((current) => {
        if (current <= 1) {
          clearInterval(timer.current);
          return 0;
        }
        return current - 1;
      });
    }, 1000);
  }

  async function send(event) {
    event?.preventDefault();
    setBusy(true);
    setError("");
    try {
      const data = await requestOtp(phone);
      // Outside production the API returns the code, so the site is usable
      // before an SMS provider is connected.
      setDevCode(data.devCode || null);
      // dev: the fixed code rolls in by itself, no copy and paste
      setCode("");
      setRolling(Boolean(data.devCode));
      setStep("code");
      countdown(30);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function verify(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await verifyOtp(
        phone,
        code,
        signup ? name.trim() : undefined,
        refCode.trim() || undefined, // from an invite link; only counts for a new account
        signup ? email.trim() || undefined : undefined
      );
      try {
        localStorage.removeItem(REF_KEY);
      } catch {}
      router.replace(next);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  // One screen, never a scroll: the whole design shrinks evenly to fit the
  // window's height (same layout, just smaller). Not while typing, so a
  // phone keyboard opening doesn't shrink it under the shopper's thumb.
  const frameRef = useRef(null);
  const useIsoLayout = typeof window === "undefined" ? useEffect : useLayoutEffect;
  useIsoLayout(() => {
    const el = frameRef.current;
    if (!el) return undefined;
    // A resize while typing is the phone keyboard opening: leave the size be.
    // Switching Login / Sign Up or showing an error always re-fits.
    const fit = (fromResize) => {
      if (fromResize === true && el.contains(document.activeElement) && document.activeElement?.tagName === "INPUT" && el.style.zoom) return;
      el.style.zoom = "";
      el.style.minHeight = "";
      el.style.width = "";
      el.style.maxWidth = "";
      el.style.height = "";
      el.style.backgroundSize = "";
      const card = el.querySelector(".lg-card");
      if (card) {
        card.style.transform = "";
        card.style.minHeight = "";
        card.style.width = "";
      }
      // Desktop: the scene is the designed picture (1672 x 941) filling a
      // frame as wide as the website's content (logo to cart) and as tall as
      // the window. The picture may stretch up to 12% taller; past that it
      // grows evenly and loses a little at the sides. The card follows the
      // painted card in it.
      if (window.innerWidth > 760) {
        const maxW = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--max")) || 1240;
        const W = Math.min(window.innerWidth - 32, maxW);
        const H = window.innerHeight; // top to bottom, no gap
        const sy = H / 941;
        const sx = Math.max(W / 1672, sy / 1.12);
        const ox = (W - 1672 * sx) / 2;
        el.style.width = `${W}px`;
        el.style.height = `${H}px`;
        el.style.backgroundSize = `${1672 * sx}px ${941 * sy}px`;
        const logo = el.querySelector(".lg-desk-logo");
        if (logo) {
          // the painted logo tile: x 309-469, y 85-240 of the picture
          logo.style.left = `${ox + 309 * sx}px`;
          logo.style.top = `${85 * sy}px`;
          logo.style.width = `${160 * sx}px`;
          logo.style.height = `${155 * sy}px`;
          logo.style.borderRadius = `${34 * sx}px`;
        }
        if (card) {
          const left = ox + 306 * sx;
          const top = 406 * sy;
          // Wider than the painted card (936 x 412 at x 368) and centred on it.
          const place = (s) => {
            card.style.width = `${(1060 * sx) / s}px`;
            card.style.minHeight = `${(412 * sy) / s}px`;
          };
          place(sx);
          // A long Sign Up form shrinks a little more to stay on screen, and
          // gets wider inside so it still covers the painted card.
          let s = sx;
          if (top + card.offsetHeight * s > H - 12) {
            s = (H - top - 12) / card.offsetHeight;
            place(s);
            s = Math.min(s, (H - top - 12) / card.offsetHeight);
            place(s);
          }
          card.style.transform = `translate(${left}px, ${top}px) scale(${s})`;
        }
        return;
      }
      // The frame keeps the website's content width (logo to cart) whatever
      // the zoom: only what is inside it gets smaller.
      const width = el.getBoundingClientRect().width;
      const gap = window.innerWidth <= 760 ? 0 : 32; // the frame's margin on wide screens
      const avail = window.innerHeight - gap;
      // How tall the design really is: down to the card and the space under it
      // (the hill and the hills picture behind are decoration, cut to fit).
      const top = el.getBoundingClientRect().top;
      const natural = card
        ? card.getBoundingClientRect().bottom - top + (parseFloat(getComputedStyle(card).marginBottom) || 0)
        : el.scrollHeight;
      if (natural > avail + 1) {
        const z = Math.max(0.5, avail / natural);
        el.style.zoom = String(z);
        el.style.minHeight = `${avail / z}px`;
        el.style.width = `${width / z}px`;
        el.style.maxWidth = "none";
      }
    };
    fit();
    const late = setTimeout(fit, 300); // once fonts and pictures have sized
    const onResize = () => fit(true);
    window.addEventListener("resize", onResize);
    return () => {
      clearTimeout(late);
      window.removeEventListener("resize", onResize);
    };
  }, [step, refOpen, error, mode, Boolean(refInfo)]);

  const arrow = (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
  );

  return (
    <div className="auth-page auth-v4">
      {/* The welcome screen every visitor sees before the shop, laid out like
          the design: sky and leaves, the title with three promises on the
          left, the basket on the right, the login card on a green hill, and
          the shop-to-door delivery scene along the bottom. Kept to the same
          width as the rest of the website. */}
      <div className="lg-frame" ref={frameRef}>
      <img className="lg-leaves" src="/login-art/leaves.webp" alt="" width="315" height="170" />
      <img className="lg-basket" src="/login-art/basket.webp" alt="" width="480" height="315" />
      <span className="lg-hill" aria-hidden="true" />

      {/* desktop: our own logo over the one painted in the picture */}
      <span className="lg-desk-logo" aria-hidden="true">
        <img src="/logo-mark.png" alt="" width="512" height="423" />
      </span>
      <header className="lg-hero">
        <span className="lg-logo">
          <img src="/logo-mark.png" alt="Hosur Basket" width="92" height="76" />
        </span>
        <h1 className="lg-title">
          <span className="lg-title-small">Welcome to</span>
          <span className="lg-title-big">
            Hosur <em>Basket</em>
            <svg className="lg-title-leaf" viewBox="0 0 40 34" width="40" height="34" aria-hidden="true">
              <path d="M4 30C6 14 18 4 36 3c-2 16-14 27-32 27z" fill="#3fae2a" />
              <path d="M6 28C14 18 22 12 32 7" stroke="#e8f6dc" strokeWidth="2" fill="none" strokeLinecap="round" />
            </svg>
          </span>
        </h1>
        <p className="lg-tagline">
          Fresh Groceries at Your <span>Doorstep</span>
        </p>
        <ul className="lg-chips">
          <li>
            <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d="M13 2 4 14h7l-1 8 9-12h-7z" fill="#f5b400" /></svg>
            Fast Delivery
          </li>
          <li>
            <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d="M3 20c0-8 5-13 13-14-1 8-6 13-13 14z" fill="#43a047" /><path d="M10 19c1-7 5-12 11-13-1 7-5 11-11 13z" fill="#7cc35a" /></svg>
            Farm Fresh
          </li>
          <li>
            <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d="M12 2 4 5v6c0 5 3.4 9.3 8 11 4.6-1.7 8-6 8-11V5z" fill="#2e9b3a" /><path d="m8.5 12 2.5 2.5 4.5-5" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
            Trusted Quality
          </li>
        </ul>
        <img className="lg-scooter" src="/login-art/scooter-small.webp" alt="" width="148" height="95" />
      </header>

      <div className="auth-card lg-card">
        {step === "phone" ? (
          <div className="lg-tabs lg-tabs-one">
            <span className="on">Login</span>
          </div>
        ) : null}

        {step === "code" ? (
          <div className="lg-card-head">
            <h2>Enter your code</h2>
            <p>
              We sent a 6-digit code to <span className="auth-nowrap">+91 {phone}.</span>
            </p>
          </div>
        ) : null}

        {error ? <p className="notice error">{error}</p> : null}

        {step === "phone" ? (
          <form onSubmit={send} className={signup ? "lg-signup" : undefined}>
            <div className={signup ? "lg-row" : undefined}>
            {signup ? (
              <div className="field lg-field">
                <label htmlFor="name">Full name<b className="req"> *</b></label>
                <div className="lg-input">
                  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></svg>
                  <input
                    id="name"
                    value={name}
                    onChange={(e) => setName(e.target.value.slice(0, 60))}
                    placeholder="Your name"
                    autoComplete="name"
                    autoFocus
                    required
                  />
                </div>
              </div>
            ) : null}
            <div className="field lg-field">
              <label htmlFor="phone" className={signup ? undefined : "sr-only"}>
                Mobile number{signup ? <b className="req"> *</b> : null}
              </label>
              <div className="phone-input lg-phone">
                <span>+91</span>
                <svg className="lg-phone-icon" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 4h3l2 5-2.5 1.5a11 11 0 0 0 6 6L15 14l5 2v3a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" /></svg>
                <input
                  id="phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value.replace(/\D/g, "").slice(0, 10))}
                  placeholder={signup ? "10-digit number" : "10-digit mobile number"}
                  inputMode="numeric"
                  autoComplete="tel-national"
                  autoFocus={!signup}
                  required
                />
              </div>
            </div>
            </div>

            {signup ? (
              <>
                <div className="field lg-field">
                  <label htmlFor="email">Email <span className="lg-optional">(optional)</span></label>
                  <div className="lg-input">
                    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></svg>
                    <input
                      id="email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value.trim().slice(0, 120))}
                      placeholder="you@example.com"
                      autoComplete="email"
                    />
                  </div>
                </div>
                <div className="ref-field">
                  {/* The heading stays and opens or closes the box below it. */}
                  <button
                    type="button"
                    className={`lg-ref-toggle${refOpen ? " open" : ""}`}
                    onClick={() => setRefOpen((v) => !v)}
                    aria-expanded={refOpen}
                    aria-controls="refcode"
                  >
                    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 12V5a2 2 0 0 1 2-2h7l9 9-9 9z" /><circle cx="8" cy="8" r="1.6" /></svg>
                    <span>Have a referral code? <span className="lg-optional">(optional)</span></span>
                    <svg className="lg-ref-chev" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
                  </button>
                  {refOpen ? (
                    <div className="lg-ref-body">
                      <input
                        id="refcode"
                        aria-label="Referral code"
                        value={refCode}
                        onChange={(e) => setRefCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12))}
                        placeholder="Friend's code"
                        autoComplete="off"
                        spellCheck={false}
                        autoFocus={!refCode}
                      />
                      {refInfo?.valid ? (
                        <p className="ref-ok">
                          Invited by <strong>{refInfo.referrerName}</strong> — you get {rupees(refInfo.friendReward)} after your first delivered order
                          {refInfo.minFirstOrderValue ? ` of ${rupees(refInfo.minFirstOrderValue)} or more` : ""}.
                        </p>
                      ) : refInfo && refCode.trim().length >= 4 ? (
                        <p className="ref-bad">This code isn&apos;t valid. You can still continue without it.</p>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </>
            ) : (
              <div className="lg-login-gap" />
            )}

            <button className="lg-btn" disabled={phone.length !== 10 || (signup && name.trim().length < 2) || busy}>
              {busy ? "Sending code…" : signup ? "Create account" : "Continue"} {busy ? null : arrow}
            </button>
            <p className="auth-terms">
              By continuing you agree to our <Link href="/terms">Terms &amp; Conditions</Link>
            </p>
          </form>
        ) : (
          <form onSubmit={verify} className="lg-code">
            <button type="button" className="link-btn auth-change" onClick={() => setStep("phone")}>
              ← Change number
            </button>

            <div className="field">
              <label htmlFor="code">One-time code<b className="req"> *</b></label>
              {rolling ? (
                <OtpRoll
                  code={devCode}
                  onDone={() => {
                    setCode(devCode);
                    setRolling(false);
                  }}
                />
              ) : (
              <input
                id="code"
                type="tel"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="······"
                autoFocus
                autoComplete="one-time-code"
                inputMode="numeric"
                className="otp-input"
                required
              />
              )}
            </div>

            <button className="lg-btn" disabled={code.length !== 6 || busy || rolling}>
              {busy ? "Verifying…" : "Verify & continue"} {busy ? null : arrow}
            </button>

            <button
              type="button"
              className="link-btn auth-resend"
              onClick={secondsLeft > 0 ? undefined : send}
              disabled={secondsLeft > 0}
            >
              {secondsLeft > 0 ? `Resend code in ${secondsLeft}s` : "Resend code"}
            </button>
          </form>
        )}
      </div>

      <img className="lg-ground" src="/login-art/ground.webp" alt="" width="1120" height="255" />
      </div>
    </div>
  );
}

// Dev-only flourish: instead of the code just appearing, each digit rolls
// through 10-15 random numbers, one column after another, and settles on the
// real (fixed) code before the field becomes editable.
function OtpRoll({ code, onDone }) {
  const [go, setGo] = useState(false);
  const strips = useRef(
    code.split("").map((digit) => {
      const count = 10 + Math.floor(Math.random() * 6); // 10-15 numbers scroll past
      const numbers = Array.from({ length: count - 1 }, () => Math.floor(Math.random() * 10));
      return [...numbers, Number(digit)];
    })
  ).current;

  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      onDone();
      return undefined;
    }
    const start = setTimeout(() => setGo(true), 40);
    const done = setTimeout(onDone, 900 + (strips.length - 1) * 220 + 250);
    return () => {
      clearTimeout(start);
      clearTimeout(done);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="otp-roll" role="img" aria-label="Filling in your code">
      {strips.map((numbers, i) => (
        <span className="otp-roll-col" key={i}>
          <span
            className="otp-roll-strip"
            style={{
              transform: go ? `translateY(-${(numbers.length - 1) * 1.3}em)` : "translateY(0)",
              transitionDuration: `${900 + i * 220}ms`,
            }}
          >
            {numbers.map((n, j) => (
              <span key={j}>{n}</span>
            ))}
          </span>
        </span>
      ))}
    </div>
  );
}
