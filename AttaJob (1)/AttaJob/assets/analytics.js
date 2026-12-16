/* =====================================================================
   AttaJob first-party, aggregated analytics
   ---------------------------------------------------------------------
   - Does nothing until AttaConsent calls AttaAnalytics.start() after
     the visitor grants "analytics" consent.
   - Measures: unique visitors (random ID), page views (path only,
     no query string), traffic source (Instagram / TikTok / LinkedIn /
     Google / other / direct, from the referrer domain and utm_* tags),
     and named events such as "waitlist_signup".
   - Never reads form fields. Event properties are filtered so that
     emails, names, phone numbers, resumes or free text cannot be sent.
   - No precise location, no fingerprinting, no third-party requests.
   - Sends to config.analytics.endpoint (first-party) if one is set;
     otherwise events are kept in memory only and discarded on unload.
   ===================================================================== */
(function () {
  "use strict";
  var cfg = (window.ATTAJOB_PRIVACY_CONFIG || {}).analytics || {};
  var KEYS = { visitor: "aj_vid", session: "aj_sid", source: "aj_an_src" };
  var enabled = false;
  var log = [];

  function rid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    var a = new Uint8Array(16); (window.crypto || {}).getRandomValues ? crypto.getRandomValues(a) : a.forEach(function (_, i) { a[i] = Math.random() * 256; });
    return Array.prototype.map.call(a, function (b) { return ("0" + b.toString(16)).slice(-2); }).join("");
  }
  function ls(k, v) { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { return null; } }
  function ss(k, v) { try { if (v === undefined) return sessionStorage.getItem(k); if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch (e) { return null; } }

  /* ---- Traffic-source classification ---- */
  var SOURCES = [
    ["instagram", /(^|\.)instagram\.com$/, /^(instagram|ig)$/],
    ["tiktok", /(^|\.)tiktok\.com$/, /^(tiktok|tt)$/],
    ["linkedin", /(^|\.)(linkedin\.com|lnkd\.in)$/, /^(linkedin|li)$/],
    ["google", /(^|\.)google\.[a-z.]{2,6}$/, /^google$/]
  ];
  function clean(v, max) {
    if (!v) return null;
    v = String(v).toLowerCase().replace(/[^a-z0-9._\-]/g, "").slice(0, max || 40);
    return v || null;
  }
  function classify() {
    var refHost = null;
    try { refHost = document.referrer ? new URL(document.referrer).hostname.toLowerCase() : null; } catch (e) {}
    if (refHost && refHost === location.hostname) refHost = null; // internal navigation
    var q = new URLSearchParams(location.search);
    var utm = { source: clean(q.get("utm_source")), medium: clean(q.get("utm_medium")), campaign: clean(q.get("utm_campaign"), 60) };
    var source = null, i;
    for (i = 0; i < SOURCES.length && !source; i++) if (utm.source && SOURCES[i][2].test(utm.source)) source = SOURCES[i][0];
    for (i = 0; i < SOURCES.length && !source; i++) if (refHost && SOURCES[i][1].test(refHost)) source = SOURCES[i][0];
    if (!source) source = utm.source ? "campaign_other" : refHost ? "referral_other" : null;
    return { source: source, refHost: refHost, utm: utm };
  }

  function pagePath() {
    // Path only (no query string, no hash). For local file:// previews,
    // only the file name, so a local folder path never leaves the device.
    var p = location.pathname || "/";
    if (location.protocol === "file:") p = "/" + p.split("/").pop();
    return p.slice(0, 120);
  }

  /* ---- Property filter: blocks anything that could be personal data ---- */
  var BLOCKED_KEY = /mail|name|phone|tel|resume|cv|address|birth|ssn|passport|employ|education|school|message|text|note|query|search/i;
  var EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/;
  function safeProps(props) {
    var out = {};
    Object.keys(props || {}).slice(0, 10).forEach(function (k) {
      var v = props[k];
      if (BLOCKED_KEY.test(k)) return;
      if (typeof v === "number" && isFinite(v)) out[k] = v;
      else if (typeof v === "boolean") out[k] = v;
      else if (typeof v === "string" && !EMAIL.test(v) && v.length <= 40) out[k] = v.replace(/[^\w.\-]/g, "");
    });
    return out;
  }

  function send(event, props) {
    if (!enabled) return false;
    var src = {};
    try { src = JSON.parse(ss(KEYS.source) || "{}"); } catch (e) {}
    var payload = {
      e: event,
      path: pagePath(),
      src: src.source || "direct",
      ref: src.refHost || null,
      utm: src.utm || null,
      vid: ls(KEYS.visitor),
      sid: ss(KEYS.session),
      dev: window.matchMedia && matchMedia("(max-width: 760px)").matches ? "mobile" : "desktop",
      ts: new Date().toISOString(),
      p: safeProps(props)
    };
    log.push(payload);
    if (cfg.debug) console.info("[AttaAnalytics]", payload);
    if (cfg.endpoint) {
      var body = JSON.stringify(payload);
      if (navigator.sendBeacon) navigator.sendBeacon(cfg.endpoint, new Blob([body], { type: "application/json" }));
      else fetch(cfg.endpoint, { method: "POST", body: body, headers: { "Content-Type": "application/json" }, keepalive: true, credentials: "same-origin" });
    }
    return true;
  }

  window.AttaAnalytics = {
    start: function () {
      if (enabled) return;
      enabled = true;
      if (!ls(KEYS.visitor)) ls(KEYS.visitor, rid());
      if (!ss(KEYS.session)) ss(KEYS.session, rid());
      var c = classify();
      // Keep the first known source of this visit; a later internal page view must not overwrite it.
      if (!ss(KEYS.source) || c.source) ss(KEYS.source, JSON.stringify(c));
      send("pageview");
    },
    stop: function () {
      enabled = false;
      ls(KEYS.visitor, null); ss(KEYS.session, null); ss(KEYS.source, null);
    },
    /* Named events only, e.g. AttaAnalytics.track("waitlist_signup").
       Returns false (and does nothing) without analytics consent. */
    track: function (name, props) { return send(String(name).slice(0, 40), props); },
    isEnabled: function () { return enabled; },
    /* In-memory copy of what was (or would have been) sent: for testing. */
    get log() { return log.slice(); },
    storageKeys: [KEYS.visitor, KEYS.session, KEYS.source]
  };
})();
