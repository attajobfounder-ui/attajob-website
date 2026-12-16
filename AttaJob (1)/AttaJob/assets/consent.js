/* =====================================================================
   AttaJob consent manager
   ---------------------------------------------------------------------
   - Shows the consent banner until the visitor makes a choice.
     Continued browsing is never treated as consent.
   - Three equal choices: Accept all / Reject optional / Customize.
   - Optional categories are never preselected.
   - Stores: random consent ID, choices, timestamp, notice version,
     method, and whether a Global Privacy Control signal was present.
   - Re-asks when config.consentVersion changes or the record expires.
   - Gates optional scripts: any <script type="text/plain"
     data-consent="analytics|marketing"> stays inert until that
     category is granted. Withdrawal clears known tracking cookies and
     storage and reloads the page so already-loaded scripts stop.
   Public API: window.AttaConsent (see bottom of file).
   ===================================================================== */
(function () {
  "use strict";
  var cfg = window.ATTAJOB_PRIVACY_CONFIG || {};
  var VERSION = String(cfg.consentVersion || "1.0");
  var KEY = cfg.storageKey || "aj_consent";
  var COOKIE = cfg.cookieName || "aj_consent";
  var MAX_AGE_DAYS = cfg.consentMaxAgeDays || 365;
  var GPC = !!(cfg.honorGlobalPrivacyControl && navigator.globalPrivacyControl === true);
  var OPTIONAL = ["analytics", "marketing"];
  /* Site root, worked out from this script's own URL (assets/consent.js),
     so policy links work from the home page and from the legal/ folder. */
  var ROOT = (function () {
    var s = document.currentScript && document.currentScript.src;
    return s ? s.replace(/assets\/consent\.js(\?.*)?$/, "") : "";
  })();
  var LEGAL = ROOT + "legal/";

  var CATEGORIES = [
    { id: "essential", name: "Essential", required: true,
      desc: "Needed for the site to work and stay secure. These can’t be switched off here.",
      items: ["Remembering your cookie choices", "Login sessions and authentication (when accounts launch)", "Security and fraud prevention", "Session management and core site features"] },
    { id: "analytics", name: "Analytics",
      desc: "Helps us understand how many people visit, where they come from and which pages are used, in aggregate. Never your resume, name or email.",
      items: ["Counting unique visitors with a random ID", "Traffic sources, including Instagram, TikTok, LinkedIn and Google", "Page views and interactions such as joining the waitlist", "General site performance"] },
    { id: "marketing", name: "Marketing",
      desc: "Lets us measure our ads and show relevant ads elsewhere. Off unless you switch it on.",
      items: ["Advertising attribution", "Ad conversion tracking", "Third-party marketing pixels", "Retargeting"] }
  ];

  /* Known tracking cookies / storage keys removed when a category is off. */
  var CLEANUP = {
    analytics: { cookies: [/^_ga/, /^_gid$/, /^_gat/, /^_pk_/, /^_hj/, /^_clck$/, /^_clsk$/, /^plausible/],
                 storage: [/^aj_vid$/, /^aj_sid$/, /^aj_an_/, /^_hj/, /^plausible/] },
    marketing: { cookies: [/^_fbp$/, /^_fbc$/, /^_ttp$/, /^_tt_/, /^tt_/, /^_gcl_/, /^li_/, /^_uet/, /^_rdt/, /^_pin/, /^_scid/],
                 storage: [/^_ttp/, /^tt_/, /^_fb/, /^_uet/, /^li_/] }
  };

  var current = null;            // valid consent record, or null
  var reason = "none";           // why there is no record: none | version | expired
  var activated = { analytics: false, marketing: false };
  var els = {};
  var lastFocus = null;

  /* ---------------- storage ---------------- */
  function rid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }
  function setCookie(name, value, days) {
    var c = name + "=" + encodeURIComponent(value) + "; Max-Age=" + Math.round(days * 86400) + "; Path=/; SameSite=Lax";
    if (location.protocol === "https:") c += "; Secure";
    try { document.cookie = c; } catch (e) {}
  }
  function getCookie(name) {
    var m = ("; " + document.cookie).split("; " + name + "=");
    return m.length > 1 ? decodeURIComponent(m.pop().split(";")[0]) : null;
  }
  function cookieDomains() {
    var parts = location.hostname.split("."), out = [""];
    for (var i = 0; i < parts.length - 1; i++) out.push("." + parts.slice(i).join("."));
    return out;
  }
  function deleteCookie(name) {
    cookieDomains().forEach(function (d) {
      document.cookie = name + "=; Max-Age=0; Path=/" + (d ? "; Domain=" + d : "");
    });
  }
  function validate(r) {
    if (!r || typeof r !== "object" || !r.categories || !r.timestamp) return null;
    if (String(r.version) !== VERSION) { reason = "version"; return null; }
    var age = (Date.now() - Date.parse(r.timestamp)) / 86400000;
    if (!(age >= 0 && age <= MAX_AGE_DAYS)) { reason = "expired"; return null; }
    return { id: String(r.id || rid()).slice(0, 64), version: VERSION, timestamp: r.timestamp, method: r.method || "unknown", gpc: !!r.gpc,
             categories: { essential: true, analytics: r.categories.analytics === true, marketing: r.categories.marketing === true } };
  }
  function read() {
    var raw = null;
    try { raw = JSON.parse(localStorage.getItem(KEY)); } catch (e) { raw = null; }
    if (!raw) {
      // Fallback: compact cookie mirror (used if localStorage is unavailable).
      var c = getCookie(COOKIE);
      if (c) {
        var o = {}; c.split("|").forEach(function (kv) { var i = kv.indexOf(":"); if (i > 0) o[kv.slice(0, i)] = kv.slice(i + 1); });
        raw = { id: o.id, version: o.v, timestamp: o.t ? new Date(+o.t).toISOString() : null, method: o.mt,
                categories: { analytics: o.a === "1", marketing: o.m === "1" } };
      }
    }
    return validate(raw);
  }
  function write(rec) {
    try { localStorage.setItem(KEY, JSON.stringify(rec)); } catch (e) {}
    setCookie(COOKIE, ["v:" + rec.version, "a:" + (rec.categories.analytics ? 1 : 0), "m:" + (rec.categories.marketing ? 1 : 0),
      "t:" + Date.parse(rec.timestamp), "mt:" + rec.method, "id:" + rec.id].join("|"), MAX_AGE_DAYS);
  }
  function logRemote(rec) {
    if (!cfg.consentLogEndpoint) return;
    try {
      fetch(cfg.consentLogEndpoint, { method: "POST", keepalive: true, credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: rec.id, version: rec.version, timestamp: rec.timestamp, method: rec.method, gpc: rec.gpc, categories: rec.categories }) })
        .catch(function () {});
    } catch (e) {}
  }

  /* ---------------- enforcement ---------------- */
  function activateScripts(cat) {
    var list = document.querySelectorAll('script[type="text/plain"][data-consent="' + cat + '"]:not([data-cc-done])');
    Array.prototype.forEach.call(list, function (s) {
      s.setAttribute("data-cc-done", "1");
      var n = document.createElement("script");
      Array.prototype.forEach.call(s.attributes, function (a) {
        if (["type", "data-consent", "data-src", "data-cc-done"].indexOf(a.name) === -1) n.setAttribute(a.name, a.value);
      });
      if (s.getAttribute("data-src")) n.src = s.getAttribute("data-src"); else n.text = s.text;
      n.setAttribute("data-cc-active", cat);
      s.parentNode.insertBefore(n, s.nextSibling);
      activated[cat] = true;
    });
  }
  function cleanup(cat) {
    var rules = CLEANUP[cat];
    document.cookie.split(";").forEach(function (p) {
      var name = p.split("=")[0].trim();
      if (name && rules.cookies.some(function (r) { return r.test(name); })) deleteCookie(name);
    });
    [window.localStorage, window.sessionStorage].forEach(function (store) {
      try {
        Object.keys(store).forEach(function (k) { if (rules.storage.some(function (r) { return r.test(k); })) store.removeItem(k); });
      } catch (e) {}
    });
  }
  function apply(prev, rec) {
    var cats = rec ? rec.categories : { analytics: false, marketing: false };
    var reload = false;
    OPTIONAL.forEach(function (c) {
      if (cats[c]) {
        activateScripts(c);
        if (c === "analytics" && window.AttaAnalytics) AttaAnalytics.start();
      } else {
        if (c === "analytics" && window.AttaAnalytics) AttaAnalytics.stop();
        cleanup(c);
        if (activated[c]) reload = true; // a third-party script already ran on this page
      }
    });
    document.documentElement.setAttribute("data-consent-analytics", cats.analytics ? "granted" : "denied");
    document.documentElement.setAttribute("data-consent-marketing", cats.marketing ? "granted" : "denied");
    return reload;
  }

  function save(choice, method) {
    var prev = current;
    var rec = {
      id: (prev && prev.id) || rid(),
      version: VERSION,
      timestamp: new Date().toISOString(),
      method: method,
      gpc: GPC,
      categories: { essential: true, analytics: choice.analytics === true, marketing: choice.marketing === true }
    };
    write(rec);
    current = rec;
    logRemote(rec);
    var reload = apply(prev, rec);
    hideBanner();
    closeModal();
    syncUI();
    try { document.dispatchEvent(new CustomEvent("attaconsent:change", { detail: JSON.parse(JSON.stringify(rec)) })); } catch (e) {}
    var withdrew = prev && OPTIONAL.some(function (c) { return prev.categories[c] && !rec.categories[c]; });
    var msg = withdrew ? "Consent withdrawn. Optional tracking has stopped." : "Your cookie preferences are saved.";
    if (reload) {
      try { sessionStorage.setItem("aj_cc_toast", msg); } catch (e) {}
      location.reload();
    } else toast(msg);
    return rec;
  }
  function acceptAll() { return save({ analytics: true, marketing: !GPC }, GPC ? "accept_all_gpc" : "accept_all"); }
  function rejectOptional() { return save({ analytics: false, marketing: false }, "reject_optional"); }
  function withdraw() { return save({ analytics: false, marketing: false }, "withdraw"); }

  /* ---------------- UI ---------------- */
  function h(html) { var t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstChild; }

  function catsHTML(prefix) {
    return CATEGORIES.map(function (c) {
      var ctl = c.required
        ? '<span class="cc-always">Always on</span>'
        : '<label class="cc-switch"><span class="sr-only">' + c.name + ' cookies</span><input type="checkbox" data-cat="' + c.id + '" id="' + prefix + c.id + '"><span class="track" aria-hidden="true"></span></label>';
      var gpc = (c.id === "marketing" && GPC) ? '<p class="cc-gpc">Your browser sent a Global Privacy Control signal, so we keep marketing off by default. You can still switch it on yourself.</p>' : "";
      return '<div class="cc-cat"><div class="cc-cat-head"><b id="' + prefix + c.id + '-l">' + c.name + '</b>' + ctl + '</div>' +
        '<p>' + c.desc + '</p>' + gpc +
        '<details><summary>What this covers</summary><ul>' + c.items.map(function (i) { return "<li>" + i + "</li>"; }).join("") + '</ul></details></div>';
    }).join("");
  }
  function readToggles(root) {
    var out = {};
    Array.prototype.forEach.call(root.querySelectorAll("input[data-cat]"), function (i) { out[i.getAttribute("data-cat")] = i.checked; });
    return out;
  }
  function setToggles(root) {
    Array.prototype.forEach.call(root.querySelectorAll("input[data-cat]"), function (i) {
      i.checked = !!(current && current.categories[i.getAttribute("data-cat")]); // never preselected
    });
  }

  function buildBanner() {
    var note = reason === "version" ? '<span class="cc-note">We’ve updated our cookie notice, so we’re asking again.</span>'
             : reason === "expired" ? '<span class="cc-note">It’s been a while, so we’re checking your choices again.</span>' : "";
    els.banner = h(
      '<section class="cc-banner" role="dialog" aria-modal="false" aria-labelledby="cc-b-title" aria-describedby="cc-b-desc" hidden>' +
        '<h2 id="cc-b-title">Cookies</h2>' +
        '<p id="cc-b-desc">We use cookies and similar technologies for security, site functionality, analytics and marketing. Analytics and marketing stay off unless you allow them. <a href="' + LEGAL + 'cookies.html">Cookie Policy</a></p>' + note +
        '<div class="cc-actions">' +
          '<button type="button" class="btn-sm" data-cc="accept">Accept all</button>' +
          '<button type="button" class="btn-sm" data-cc="reject">Reject optional</button>' +
          '<button type="button" class="btn-sm" data-cc="customize">Customize</button>' +
        '</div></section>');
    document.body.appendChild(els.banner);
  }
  function buildModal() {
    els.modal = h(
      '<div class="cc-modal" hidden><div class="cc-panel" role="dialog" aria-modal="true" aria-labelledby="cc-m-title" tabindex="-1">' +
        '<header style="display:flex;justify-content:space-between;gap:16px;align-items:flex-start"><div><h2 id="cc-m-title">Cookie preferences</h2>' +
        '<p>Choose which optional cookies and similar technologies we may use. Nothing optional is on until you switch it on. You can change this any time from “Cookie preferences” in the footer.</p></div>' +
        '<button type="button" class="btn-ghost" data-cc="close" aria-label="Close without saving" style="font-size:22px;line-height:1;padding:8px 12px">×</button></header>' +
        '<div class="cc-body">' + catsHTML("cc-m-") + '</div>' +
        '<div class="cc-foot">' +
          '<button type="button" class="btn-line" data-cc="reject">Reject optional</button>' +
          '<button type="button" class="btn-line" data-cc="save">Save choices</button>' +
          '<button type="button" class="btn-line" data-cc="accept">Accept all</button>' +
        '</div>' +
        '<div class="cc-links"><a href="' + LEGAL + 'privacy-settings.html">Privacy settings</a><a href="' + LEGAL + 'privacy.html">Privacy Policy</a><a href="' + LEGAL + 'cookies.html">Cookie Policy</a></div>' +
      '</div></div>');
    document.body.appendChild(els.modal);
    els.modal.addEventListener("click", function (e) { if (e.target === els.modal) closeModal(); });
    els.modal.addEventListener("keydown", function (e) {
      if (e.key === "Escape") { e.preventDefault(); closeModal(); }
      if (e.key === "Tab") trap(e);
    });
  }
  function trap(e) {
    var f = els.modal.querySelectorAll('button, a[href], input:not([disabled]), summary');
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
  function showBanner() { els.banner.hidden = false; }
  function hideBanner() { if (els.banner) els.banner.hidden = true; }
  function openModal() {
    lastFocus = document.activeElement;
    setToggles(els.modal);
    els.modal.hidden = false;
    document.documentElement.style.overflow = "hidden";
    var first = els.modal.querySelector("input[data-cat]") || els.modal.querySelector("button");
    setTimeout(function () { first.focus(); }, 30);
  }
  function closeModal() {
    if (!els.modal || els.modal.hidden) return;
    els.modal.hidden = true;
    document.documentElement.style.overflow = "";
    if (lastFocus && lastFocus.focus && document.contains(lastFocus)) lastFocus.focus();
  }
  function toast(msg) {
    if (!els.toast) { els.toast = h('<div class="cc-toast" role="status" aria-live="polite"></div>'); document.body.appendChild(els.toast); }
    els.toast.textContent = msg;
    els.toast.classList.add("show");
    clearTimeout(els.toastT);
    els.toastT = setTimeout(function () { els.toast.classList.remove("show"); }, 3200);
  }

  /* Privacy settings page: inline panel + consent record view */
  function buildInline() {
    var box = document.querySelector("[data-cc-inline]");
    if (!box) return;
    box.innerHTML = '<div class="cc-body">' + catsHTML("cc-i-") + '</div>' +
      '<div class="card-actions">' +
        '<button type="button" class="btn-line" data-cc="reject">Reject optional</button>' +
        '<button type="button" class="btn-line" data-cc="save-inline">Save choices</button>' +
        '<button type="button" class="btn-line" data-cc="accept">Accept all</button>' +
      '</div>';
    els.inline = box;
  }
  function fmt(ts) { try { return new Date(ts).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }); } catch (e) { return ts; } }
  function syncUI() {
    if (els.inline) setToggles(els.inline);
    Array.prototype.forEach.call(document.querySelectorAll("[data-consent-version]"), function (n) { n.textContent = VERSION; });
    var rec = document.querySelector("[data-cc-record]");
    if (rec) {
      var on = function (b) { return '<span class="pill-state' + (b ? " on" : "") + '">' + (b ? "Allowed" : "Off") + "</span>"; };
      rec.innerHTML = current
        ? "<dt>Status</dt><dd>Choice recorded</dd>" +
          "<dt>Analytics</dt><dd>" + on(current.categories.analytics) + "</dd>" +
          "<dt>Marketing</dt><dd>" + on(current.categories.marketing) + "</dd>" +
          "<dt>Recorded</dt><dd>" + fmt(current.timestamp) + "</dd>" +
          "<dt>Notice version</dt><dd>" + current.version + "</dd>" +
          "<dt>How</dt><dd>" + current.method.replace(/_/g, " ") + "</dd>" +
          "<dt>Consent ID</dt><dd><code>" + current.id + "</code></dd>" +
          "<dt>GPC signal</dt><dd>" + (GPC ? "Detected" : "Not detected") + "</dd>"
        : "<dt>Status</dt><dd>No choice recorded yet. Optional cookies are off.</dd>" +
          "<dt>Notice version</dt><dd>" + VERSION + "</dd>" +
          "<dt>GPC signal</dt><dd>" + (GPC ? "Detected" : "Not detected") + "</dd>";
    }
    Array.prototype.forEach.call(document.querySelectorAll("[data-cc-withdraw]"), function (b) {
      b.disabled = !(current && (current.categories.analytics || current.categories.marketing));
    });
  }

  function onClick(e) {
    var t = e.target.closest("[data-cc], [data-cc-open], [data-cc-withdraw]");
    if (!t) return;
    if (t.hasAttribute("data-cc-open")) { e.preventDefault(); openModal(); return; }
    if (t.hasAttribute("data-cc-withdraw")) { e.preventDefault(); withdraw(); return; }
    switch (t.getAttribute("data-cc")) {
      case "accept": acceptAll(); break;
      case "reject": rejectOptional(); break;
      case "customize": openModal(); break;
      case "close": closeModal(); break;
      case "save": { var c = readToggles(els.modal); save(c, "custom"); break; }
      case "save-inline": { var d = readToggles(els.inline); save(d, "custom"); break; }
    }
  }

  /* ---------------- init ---------------- */
  function init() {
    current = read();
    buildBanner();
    buildModal();
    buildInline();
    apply(null, current);
    syncUI();
    if (!current) showBanner();
    document.addEventListener("click", onClick);
    try {
      var m = sessionStorage.getItem("aj_cc_toast");
      if (m) { sessionStorage.removeItem("aj_cc_toast"); toast(m); }
    } catch (e) {}
  }

  window.AttaConsent = {
    version: VERSION,
    categories: CATEGORIES.map(function (c) { return { id: c.id, name: c.name, required: !!c.required }; }),
    get: function () { return current ? JSON.parse(JSON.stringify(current)) : null; },
    has: function (cat) { return cat === "essential" || !!(current && current.categories[cat]); },
    open: function () { openModal(); },
    acceptAll: acceptAll,
    rejectOptional: rejectOptional,
    withdraw: withdraw,
    save: function (choice) { return save(choice || {}, "custom"); },
    gpc: GPC
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
