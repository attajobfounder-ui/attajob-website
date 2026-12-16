/* =====================================================================
   AttaJob shared page behaviour (no tracking in this file)
   - Waitlist form, Sign In note, "Get Started" focus, scroll reveal
   - Data-rights request form (data-requests.html)
   ===================================================================== */
(function () {
  "use strict";
  document.documentElement.classList.add("js");
  var cfg = window.ATTAJOB_PRIVACY_CONFIG || {};

  /* Waitlist form. The email is NOT sent to analytics; only a
     "waitlist_signup" count is recorded, and only with analytics consent.
     NOTE: there is no backend yet, so the email is not stored anywhere. */
  document.querySelectorAll("[data-form]").forEach(function (f) {
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      var note = f.parentElement.querySelector("[data-note]");
      var input = f.querySelector("input");
      note.innerHTML = "<b>You’re on the list.</b> We’ll email you when beta opens.";
      input.value = "";
      if (window.AttaAnalytics) AttaAnalytics.track("waitlist_signup");
    });
  });

  /* "Get Started" / "Join the waitlist" links focus the email field */
  document.querySelectorAll("[data-focus-signup]").forEach(function (a) {
    a.addEventListener("click", function () {
      setTimeout(function () { var i = document.querySelector("#signup input"); if (i) i.focus({ preventScroll: true }); }, 450);
    });
  });

  /* Sign In note */
  (function () {
    var btn = document.querySelector("[data-signin]"), pop = document.getElementById("signin-pop");
    if (!btn || !pop) return;
    function set(open) { pop.classList.toggle("open", open); btn.setAttribute("aria-expanded", open); }
    btn.addEventListener("click", function (e) { e.stopPropagation(); set(!pop.classList.contains("open")); });
    pop.addEventListener("click", function (e) { e.stopPropagation(); });
    var close = pop.querySelector("[data-close-pop]");
    if (close) close.addEventListener("click", function () { set(false); });
    document.addEventListener("click", function () { set(false); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") set(false); });
  })();

  /* Nav: clear glass at the top of the page, firmer once scrolled */
  (function () {
    var nav = document.querySelector(".nav");
    if (!nav) return;
    function upd() { nav.classList.toggle("scrolled", window.scrollY > 24); }
    upd();
    window.addEventListener("scroll", upd, { passive: true });
  })();

  /* Gentle entrance on scroll */
  (function () {
    var els = document.querySelectorAll(".reveal");
    if (!("IntersectionObserver" in window)) { els.forEach(function (el) { el.classList.add("in"); }); return; }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add("in"); io.unobserve(en.target); } });
    }, { threshold: 0.12, rootMargin: "0px 0px -40px 0px" });
    els.forEach(function (el) { io.observe(el); });
  })();

  /* Data-rights request form */
  (function () {
    var form = document.querySelector("[data-privacy-request]");
    if (!form) return;
    var rq = cfg.requests || {};
    var mailbox = rq.email && rq.email.charAt(0) !== "[" ? rq.email : null;
    var connected = !!(rq.endpoint || mailbox);
    var status = form.querySelector("[data-status]");
    var setup = document.querySelector("[data-request-setup]");
    if (setup) setup.classList.toggle("show", !connected);

    var type = new URLSearchParams(location.search).get("type");
    if (type) { var r = form.querySelector('input[name="type"][value="' + type.replace(/[^a-z_]/g, "") + '"]'); if (r) r.checked = true; }

    function say(kind, msg) { status.className = "form-status show " + kind; status.textContent = msg; status.focus(); }
    var LABELS = { access: "Copy of my data", deletion: "Delete my data", correction: "Correct my data", optout: "Opt out of sale / sharing / targeted ads", other: "Other privacy request" };

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (!form.reportValidity()) return;
      var data = {
        type: (form.querySelector('input[name="type"]:checked') || {}).value,
        email: form.email.value.trim(),
        name: form.fullname.value.trim(),
        region: form.region.value,
        details: form.details.value.trim().slice(0, 2000),
        submittedAt: new Date().toISOString()
      };
      if (rq.endpoint) {
        var btn = form.querySelector("button[type=submit]"); btn.disabled = true;
        fetch(rq.endpoint, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) })
          .then(function (r) { if (!r.ok) throw new Error(r.status); form.reset(); say("ok", "Request received. We’ll email you to verify your identity before acting on it."); })
          .catch(function () { say("err", "We couldn’t send your request. Please try again later" + (mailbox ? " or email " + mailbox + "." : ".")); })
          .then(function () { btn.disabled = false; });
      } else if (mailbox) {
        var body = ["Request: " + LABELS[data.type], "Email: " + data.email, "Name: " + (data.name || "-"), "Region: " + data.region, "", data.details].join("\n");
        location.href = "mailto:" + mailbox + "?subject=" + encodeURIComponent("Privacy request: " + LABELS[data.type]) + "&body=" + encodeURIComponent(body);
        say("ok", "Your email app should open with the request filled in. Send it to complete your request.");
      } else {
        say("warn", "This form isn’t connected yet, so your request was not sent. Nothing you typed has been stored.");
      }
    });
  })();
})();
