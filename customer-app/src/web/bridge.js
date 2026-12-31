// Small scripts run inside the website's page.

// Before each page: give the website the phone's own Share sheet (Android's web
// view has none).
export const START = `
(function () {
  if (window.__hbApp) return;
  window.__hbApp = true;
  try {
    navigator.share = function (d) {
      d = d || {};
      window.ReactNativeWebView.postMessage(JSON.stringify({ type: "share", title: d.title || "", text: d.text || "", url: d.url || "" }));
      return Promise.resolve();
    };
  } catch (e) {}
})();
true;`;

// Opened without internet, the phone may still have the page saved but not all
// of its code. The website then stops on a bare "Application error" page, which
// is no loading error for the app, so the page is watched for it. The app shows
// its own "Try again" screen, and opens the shop again once internet is back.
export const WATCH = `
(function () {
  if (window.__hbWatch) return;
  window.__hbWatch = true;
  var tell = function (type) { window.ReactNativeWebView.postMessage(JSON.stringify({ type: type })); };
  var timer = setInterval(function () {
    var h = document.querySelector("h2");
    var crashed = h && h.textContent.indexOf("Application error") === 0;
    // The website's own offline page, shown in place of the page asked for.
    var t = document.querySelector("h1");
    var offline = t && /^You.{1,2}re offline/.test(t.textContent.trim());
    if (!crashed && !offline) return;
    clearInterval(timer);
    tell("broken");
    window.addEventListener("online", function () { tell("online"); });
  }, 400);
})();
true;`;

// The phone's Back button: closes an open popup or the cart first, then goes
// back a page. "exit" = nothing left to go back to.
export const BACK = `
(function () {
  var open = document.querySelectorAll("dialog[open]");
  if (open.length) { open[open.length - 1].close(); return; }
  var box = document.querySelector('[role="dialog"][aria-modal="true"]');
  if (box) {
    var key = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    document.dispatchEvent(key);
    setTimeout(function () {
      if (!document.body.contains(box)) return;
      var x = box.querySelector('[aria-label^="Close" i]');
      if (x) x.click(); else history.back();
    }, 80);
    return;
  }
  var p = location.pathname;
  if (p === "/" || p === "/login") { window.ReactNativeWebView.postMessage(JSON.stringify({ type: "exit" })); return; }
  if (history.length > 1) history.back(); else location.assign("/");
})();
true;`;

export const openPath = (path) => `location.assign(${JSON.stringify(path)}); true;`;

export const pushToken = (token, platform) =>
  `window.dispatchEvent(new CustomEvent("hb:app-push-token", { detail: ${JSON.stringify({ token, platform })} })); true;`;

// Keyboard open: is it covering the page? `full` = the page's height without it.
export const checkKeyboard = (full) => `
(function () {
  var v = window.visualViewport;
  var seen = v ? v.height * v.scale : window.innerHeight;
  window.ReactNativeWebView.postMessage(JSON.stringify({ type: "keyboard", covered: seen > ${Number(full) || 0} - 100 }));
})();
true;`;
