"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/Providers";

const REF_KEY = "commerce.web.ref";

// Where to go after signing in. Checkout, orders and the like return the
// customer to what they were doing; signing in from the Account tab lands on
// the home page. Only on-site paths are accepted.
function nextPath() {
  const wanted = new URLSearchParams(window.location.search).get("next") || "/";
  return !wanted.startsWith("/") || wanted.startsWith("//") || wanted === "/account" ? "/" : wanted;
}

// The address is read in the browser (not with useSearchParams), so the server
// sends the finished page and nothing jumps while it loads.
export default function LoginPage() {
  const router = useRouter();
  const { requestOtp, verifyOtp, signedIn } = useAuth();

  const [step, setStep] = useState("phone");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [devCode, setDevCode] = useState(null);
  const [rolling, setRolling] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [secondsLeft, setSecondsLeft] = useState(0);
  const timer = useRef(null);

  // A friend's code: from an invite link (?ref=CODE, remembered in case the
  // page is reloaded). It is only used if this turns out to be a brand-new
  // account.
  const [refCode, setRefCode] = useState("");

  useEffect(() => {
    let value = (new URLSearchParams(window.location.search).get("ref") || "").trim().toUpperCase();
    try {
      if (value) localStorage.setItem(REF_KEY, value);
      else value = localStorage.getItem(REF_KEY) || "";
    } catch {}
    if (value) setRefCode(value);
  }, []);

  useEffect(() => {
    if (signedIn) router.replace(nextPath());
  }, [signedIn, router]);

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
        undefined, // a first login creates the account; the name is added later
        refCode.trim() || undefined // from an invite link; only counts for a new account
      );
      try {
        localStorage.removeItem(REF_KEY);
      } catch {}
      router.replace(nextPath());
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const arrow = (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 12h16M14 6l6 6-6 6" /></svg>
  );

  // The layout and both sizes (desktop scene, phone column) are in login.css.
  return (
    <div className="hbl">
      <div className="hbl-stage">
        <img className="hbl-leaves left" src="/login-art/v5-leaves.webp" alt="" width="630" height="340" />
        <img className="hbl-leaves right" src="/login-art/v5-leaves.webp" alt="" width="630" height="340" />

        <div className="hbl-logo">
          <img className="hbl-logo-wide" src="/logo-horizontal.png" alt="Hosur Basket, your everyday supermarket" width="1200" height="370" />
          <img className="hbl-logo-mark" src="/logo-mark.png" alt="" width="512" height="423" />
          <img className="hbl-logo-word" src="/login-art/v5-wordmark.webp" alt="Hosur Basket, your everyday supermarket" width="743" height="132" />
        </div>

        <section className="hbl-hero">
          <p className="hbl-title">
            Fresh Groceries
          </p>
          <p className="hbl-script">
            at Your Doorstep
            <svg viewBox="0 0 170 22" aria-hidden="true"><path d="M3 18C50 6 110 3 167 5 120 7 90 10 62 17" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" /></svg>
          </p>
          <ul className="hbl-chips">
            <li>
              <svg viewBox="0 0 48 40" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M1 12h8M3 18h6M1 24h6" /><rect x="12" y="12" width="11" height="10" rx="1.5" fill="currentColor" /><path d="M11 33c0-5 3-8 8-8h10l3 4h5l-3-15h5M29 25l-3-7 4-3 5 4" /><circle cx="29" cy="6" r="4" fill="currentColor" stroke="none" /><circle cx="16" cy="34" r="4" /><circle cx="40" cy="34" r="4" /><path d="M20 34h12c0-4 2-6 5-6" /></svg>
              <span>Fast<br />Delivery</span>
            </li>
            <li>
              <svg viewBox="0 0 48 40" aria-hidden="true"><path d="M13 17 20 4M35 17 28 4" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" /><path fill="currentColor" d="M4 15h40v5h-2l-4 15a3 3 0 0 1-3 2H13a3 3 0 0 1-3-2L6 20H4z" /><path d="M17 24v8M24 24v8M31 24v8" stroke="#14532a" strokeWidth="2.6" strokeLinecap="round" /></svg>
              <span>Farm<br />Fresh</span>
            </li>
            <li>
              <svg viewBox="0 0 40 40" aria-hidden="true"><path fill="currentColor" d="M20 1 4 7v12c0 10 7 17 16 20 9-3 16-10 16-20V7z" /><path d="m13 20 5 5 10-11" fill="none" stroke="#14532a" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" /></svg>
              <span>Trusted<br />Quality</span>
            </li>
          </ul>
        </section>

        <img className="hbl-basket" src="/login-art/v5-m-basket.webp" alt="" width="1014" height="501" />

        <div className="hbl-card">
          {step === "phone" ? (
            <Welcome />
          ) : (
            <h1 className="hbl-h">Enter your code</h1>
          )}

          {step === "code" ? (
            <p className="hbl-sub">
              We sent a 6-digit code to <span>+91 {phone}</span>
            </p>
          ) : null}

          {error ? <p className="notice error" role="alert">{error}</p> : null}

          {step === "phone" ? (
            <form onSubmit={send}>
              <label htmlFor="phone">Mobile number</label>
              <div className="hbl-phone">
                <b>+91</b>
                <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6.600 2.500 9.500 3l1.500 5-2.300 2a14 14 0 0 0 5.300 5.300l2-2.300 5 1.500.500 2.900c0 2-1.500 3.600-3.500 3.600C9.500 21 3 14.500 3 6c0-2 1.600-3.500 3.600-3.500z" /></svg>
                <input
                  id="phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value.replace(/\D/g, "").slice(0, 10))}
                  placeholder="Enter mobile number"
                  inputMode="numeric"
                  autoComplete="tel-national"
                  autoFocus
                  required
                />
              </div>
              <button className="hbl-btn" disabled={phone.length !== 10 || busy}>
                {busy ? "Sending code…" : "Continue with OTP"} {busy ? null : arrow}
              </button>
            </form>
          ) : (
            <form onSubmit={verify}>
              <div className="hbl-row">
                <label htmlFor="code">One-time code</label>
                <button type="button" className="link-btn" onClick={() => setStep("phone")}>
                  Change number
                </button>
              </div>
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
              <button className="hbl-btn" disabled={code.length !== 6 || busy || rolling}>
                {busy ? "Verifying…" : "Verify & continue"} {busy ? null : arrow}
              </button>
              <button
                type="button"
                className="link-btn hbl-resend"
                onClick={secondsLeft > 0 ? undefined : send}
                disabled={secondsLeft > 0}
              >
                {secondsLeft > 0 ? `Resend code in ${secondsLeft}s` : "Resend code"}
              </button>
            </form>
          )}

          <p className="hbl-secure">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1 3 4.500V11c0 6 4 10 9 12 5-2 9-6 9-12V4.500z" fill="#1d6b2c" /><path d="M12 3.200 5 6v5c0 4.800 3 8 7 9.700 4-1.700 7-4.900 7-9.700V6z" fill="#8cc21f" /><path d="m8 11.500 3 3 5.500-6" fill="none" stroke="#fff" strokeWidth="2.400" strokeLinecap="round" strokeLinejoin="round" /></svg>
            Secure OTP verification
          </p>
          <p className="hbl-links">
            <Link href="/terms">Terms &amp; Conditions</Link>
            <i aria-hidden="true" />
            <Link href="/privacy">Privacy Policy</Link>
          </p>
        </div>

        <div className="hbl-foot">
          <img src="/login-art/v5-scooter.webp" alt="" width="730" height="235" />
          <i aria-hidden="true" />
          <p>Made for Hosur.<br />Delivered to your home.</p>
        </div>
        <img className="hbl-ground" src="/login-art/v5-m-ground.webp" alt="" width="984" height="300" />
      </div>
    </div>
  );
}

// "Welcome": the word rises in, and a line draws itself underneath. Each moving part is its own element, moved only by transform and
// opacity, so the graphics chip runs it and it stays smooth while the page is
// still loading (see login.css).
//
// The word (class "on") comes in as soon as the handwritten font is ready, from a
// script in the HTML, so the heading isn't blank while a slow page loads. The
// vine (class "grow") waits until the page is loaded and the browser is idle, so
// it never shares its frames with loading work.
const START_WELCOME = `(function(){
  var h=document.querySelector(".hbl-welcome"),done=false;if(!h)return;
  function go(){if(done)return;done=true;requestAnimationFrame(function(){requestAnimationFrame(function(){h.classList.add("on")})})}
  setTimeout(go,3000);
  try{document.fonts.load("40px "+getComputedStyle(h.firstElementChild).fontFamily,"Welcome").then(go,go)}catch(e){go()}
})()`;

function Welcome() {
  const ref = useRef(null);

  useEffect(() => {
    let alive = true;
    let frame;
    const wait = (ms) => new Promise((done) => setTimeout(done, ms));
    const loaded = new Promise((done) => {
      if (document.readyState === "complete") done();
      else window.addEventListener("load", done, { once: true });
    });
    const family = getComputedStyle(ref.current.firstElementChild).fontFamily;
    const font = document.fonts ? document.fonts.load(`40px ${family}`, "Welcome").catch(() => {}) : null;
    // Resolves after 12 frames in a row arrive on time.
    const calm = () =>
      new Promise((done) => {
        let last = 0;
        let good = 0;
        const tick = (now) => {
          if (!alive) return;
          good = last && now - last < 34 ? good + 1 : 0;
          last = now;
          if (good >= 12) done();
          else frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
      });

    (async () => {
      await Promise.race([font, wait(3000)]);
      if (!alive) return;
      ref.current?.classList.add("on"); // also covers arriving from another page
      await Promise.race([loaded, wait(5000)]);
      await Promise.race([calm(), wait(4000)]); // a very slow device still gets its vine
      cancelAnimationFrame(frame);
      if (alive) ref.current?.classList.add("grow");
    })();
    return () => {
      alive = false;
      cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <>
    <h1 className="hbl-welcome" ref={ref} suppressHydrationWarning>
      <span className="hbl-word">Welcome</span>
      <span className="hbl-vine" aria-hidden="true">
        {/* the line slides out from behind its own window, so it looks drawn */}
        <span className="hbl-draw">
          <svg viewBox="-11 0 260 40">
            <defs>
              <linearGradient id="hbl-vine" x1="0" x2="1">
                <stop offset="0" stopColor="#0f5a28" />
                <stop offset="1" stopColor="#8cc21f" />
              </linearGradient>
            </defs>
            <path d="M8 27C52 12 104 12 138 21s64 8 92-5" fill="none" stroke="url(#hbl-vine)" strokeWidth="4" strokeLinecap="round" />
          </svg>
        </span>
      </span>
    </h1>
    <script dangerouslySetInnerHTML={{ __html: START_WELCOME }} />
    </>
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
