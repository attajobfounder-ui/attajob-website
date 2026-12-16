"""
AttaJob consent system tests (Playwright, Chromium).

Run from the site folder:
    pip install playwright && python -m playwright install chromium
    python tests/test_consent.py

Starts a local web server for the site, then checks the 8 required scenarios
plus re-consent on version change, Global Privacy Control, the audit of
storage and network requests, and mobile layout. Exits non-zero on failure.
"""
import http.server, json, os, socketserver, sys, threading, functools
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8765
BASE = f"http://localhost:{PORT}"
results = []

def check(name, cond, detail=""):
    results.append((name, bool(cond), detail))
    print(("PASS " if cond else "FAIL ") + name + (f"  ({detail})" if detail and not cond else ""))

def serve():
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
    handler = functools.partial(Quiet, directory=ROOT)
    socketserver.TCPServer.allow_reuse_address = True
    httpd = socketserver.TCPServer(("localhost", PORT), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd

def state(page):
    return page.evaluate("""() => ({
      cookies: document.cookie.split(';').map(s => s.split('=')[0].trim()).filter(Boolean),
      local: Object.keys(localStorage), session: Object.keys(sessionStorage),
      consent: window.AttaConsent && AttaConsent.get(),
      analyticsOn: !!(window.AttaAnalytics && AttaAnalytics.isEnabled()),
      fakeAnalytics: window.__fakeAnalyticsRan || 0, fakePixel: window.__fakePixelRan || 0, inlinePixel: !!window.__inlinePixelRan,
      bannerVisible: !!document.querySelector('.cc-banner') && !document.querySelector('.cc-banner').hidden
    })""")

def main():
    httpd = serve()
    with sync_playwright() as p:
        b = p.chromium.launch()
        errors = []
        _nc = b.new_context
        def nc(**kw):
            c = _nc(**kw)
            c.on("page", lambda pg: pg.on("pageerror", lambda e: errors.append(str(e))))
            return c
        b.new_context = nc

        # 1. First-time visitor sees the banner; nothing optional runs; only first-party requests
        ctx = b.new_context(viewport={"width": 1280, "height": 860})
        page = ctx.new_page()
        hosts = set()
        page.on("request", lambda r: hosts.add(r.url.split("/")[2]))
        page.goto(BASE + "/index.html"); page.wait_for_timeout(300)
        s = state(page)
        check("1 First visit shows banner", s["bannerVisible"])
        check("1 No consent stored before a choice", s["consent"] is None and "aj_consent" not in s["local"])
        check("1 Analytics off before a choice", not s["analyticsOn"] and "aj_vid" not in s["local"])
        check("Audit: only first-party network requests (no Google Fonts / trackers)", hosts == {f"localhost:{PORT}"}, str(hosts))
        check("Audit: no cookies or storage before a choice", not s["cookies"] and not s["local"] and not s["session"], json.dumps(s))
        btns = page.eval_on_selector_all(".cc-banner .cc-actions button", "els => els.map(e => [e.textContent, e.className, Math.round(e.getBoundingClientRect().height)])")
        check("Banner offers 3 equally styled choices", len(btns) == 3 and len({(c, h) for _, c, h in btns}) == 1, str(btns))
        nav_bottom = page.eval_on_selector(".nav-bar", "e => e.getBoundingClientRect().bottom")
        ban_top = page.eval_on_selector(".cc-banner", "e => e.getBoundingClientRect().top")
        check("Banner does not overlap navigation", ban_top > nav_bottom)
        # Browsing on is not consent
        page.mouse.wheel(0, 1500); page.wait_for_timeout(300); page.goto(BASE + "/legal/privacy.html"); page.wait_for_timeout(200)
        check("Continued browsing is not consent", state(page)["consent"] is None and state(page)["bannerVisible"])
        ctx.close()

        # 2. Reject optional -> no non-essential tracking
        ctx = b.new_context(); page = ctx.new_page()
        page.goto(BASE + "/tests/harness.html"); page.wait_for_timeout(200)
        check("2 Optional tags are inert before consent", state(page)["fakeAnalytics"] == 0 and state(page)["fakePixel"] == 0)
        page.click(".cc-banner [data-cc=reject]"); page.wait_for_timeout(300)
        s = state(page)
        check("2 Reject: analytics + marketing tags never run", s["fakeAnalytics"] == 0 and s["fakePixel"] == 0 and not s["inlinePixel"])
        check("2 Reject: built-in analytics off, no visitor ID", not s["analyticsOn"] and "aj_vid" not in s["local"])
        check("2 Reject: only the consent record is stored", set(s["local"]) == {"aj_consent"} and set(s["cookies"]) == {"aj_consent"}, json.dumps(s))
        check("2 Reject recorded with timestamp + version", s["consent"]["method"] == "reject_optional" and s["consent"]["version"] and s["consent"]["timestamp"])
        # 8. Essential functionality still works without optional cookies
        page.goto(BASE + "/index.html"); page.wait_for_timeout(200)
        page.fill("#signup input", "person@example.com"); page.click("#signup button[type=submit]"); page.wait_for_timeout(200)
        check("8 Waitlist form works without optional cookies", "on the list" in page.inner_text("[data-note]"))
        check("8 Analytics event refused without consent", page.evaluate("AttaAnalytics.track('x')") is False)
        page.click("[data-signin]"); check("8 Sign In note still works", page.evaluate("document.getElementById('signin-pop').classList.contains('open')"))
        ctx.close()

        # 3. Accept all -> permitted categories run
        ctx = b.new_context(); page = ctx.new_page()
        page.goto(BASE + "/tests/harness.html"); page.wait_for_timeout(200)
        page.click(".cc-banner [data-cc=accept]"); page.wait_for_timeout(400)
        s = state(page)
        check("3 Accept all: analytics + marketing tags run", s["fakeAnalytics"] == 1 and s["fakePixel"] == 1 and s["inlinePixel"])
        check("3 Accept all: built-in analytics on with visitor ID", s["analyticsOn"] and "aj_vid" in s["local"])
        log = page.evaluate("AttaAnalytics.log")
        check("3 Page view recorded", any(e["e"] == "pageview" for e in log))
        # Analytics must never carry personal data
        page.goto(BASE + "/index.html?utm_source=LinkedIn&email=a%40b.com"); page.wait_for_timeout(200)
        page.fill("#signup input", "person@example.com"); page.click("#signup button[type=submit]"); page.wait_for_timeout(200)
        page.evaluate("AttaAnalytics.track('probe', {email:'x@y.com', name:'Jane', plan:'beta', note:'free text'})")
        log = page.evaluate("AttaAnalytics.log"); blob = json.dumps(log)
        check("4a Referral source classified (LinkedIn)", any(e["src"] == "linkedin" for e in log), blob[:300])
        check("4a Waitlist signup counted", any(e["e"] == "waitlist_signup" for e in log))
        check("4a No email / name / query string in analytics", "@" not in blob and "Jane" not in blob and "email=" not in blob and "free text" not in blob, blob[:400])

        # 5. Refresh preserves preferences
        page.goto(BASE + "/tests/harness.html"); page.wait_for_timeout(300)
        s = state(page)
        check("5 Refresh: banner stays hidden, choice kept", not s["bannerVisible"] and s["consent"]["categories"]["marketing"])
        check("5 Refresh: permitted tags load again", s["fakeAnalytics"] == 1 and s["fakePixel"] == 1)

        # 7. Withdraw consent on privacy settings page stops tracking
        page.goto(BASE + "/legal/privacy-settings.html"); page.wait_for_timeout(300)
        check("6 Settings page shows consent record", "Allowed" in page.inner_text("[data-cc-record]"))
        page.click("[data-cc-withdraw]"); page.wait_for_timeout(800)
        s = state(page)
        check("7 Withdraw: record shows optional categories off", not s["consent"]["categories"]["analytics"] and not s["consent"]["categories"]["marketing"] and s["consent"]["method"] == "withdraw")
        check("7 Withdraw: tracking cookies + IDs deleted", not any(c in s["cookies"] for c in ("_ga", "_fbp")) and "aj_vid" not in s["local"] and "_ttp_test" not in s["local"], json.dumps(s))
        page.goto(BASE + "/tests/harness.html"); page.wait_for_timeout(300)
        s = state(page)
        check("7 Withdraw: tags no longer run on next page", s["fakeAnalytics"] == 0 and s["fakePixel"] == 0 and not s["analyticsOn"])
        ctx.close()

        # 4. Custom: analytics only. 6. Change later via footer link.
        ctx = b.new_context(); page = ctx.new_page()
        page.goto(BASE + "/tests/harness.html"); page.wait_for_timeout(200)
        page.click(".cc-banner [data-cc=customize]"); page.wait_for_timeout(200)
        pre = page.eval_on_selector_all(".cc-modal input[data-cat]", "els => els.map(e => e.checked)")
        check("Optional categories are not preselected", pre == [False, False], str(pre))
        page.click(".cc-modal label:has(#cc-m-analytics)"); page.click(".cc-modal [data-cc=save]"); page.wait_for_timeout(300)
        s = state(page)
        check("4 Custom: only analytics runs", s["fakeAnalytics"] == 1 and s["fakePixel"] == 0 and s["analyticsOn"])
        page.click("footer [data-cc-open]"); page.wait_for_timeout(200)
        check("6 Footer link reopens preferences with saved choices", page.eval_on_selector_all(".cc-modal input[data-cat]", "els => els.map(e => e.checked)") == [True, False])
        page.click(".cc-modal label:has(#cc-m-marketing)"); page.click(".cc-modal [data-cc=save]"); page.wait_for_timeout(300)
        check("6 Change later: marketing now runs", state(page)["fakePixel"] == 1)
        # Turning analytics off from the modal also stops it (reload)
        page.click("footer [data-cc-open]"); page.click(".cc-modal label:has(#cc-m-analytics)"); page.click(".cc-modal [data-cc=save]"); page.wait_for_timeout(800)
        s = state(page)
        check("7 Turning one category off reloads and clears it", s["fakeAnalytics"] == 0 and "_ga" not in s["cookies"] and s["fakePixel"] == 1)

        # Re-consent when the notice version changes
        page.evaluate("""() => { const r = JSON.parse(localStorage.aj_consent); r.version = '0.9'; localStorage.aj_consent = JSON.stringify(r); }""")
        page.reload(); page.wait_for_timeout(300)
        s = state(page)
        check("Re-asks after notice version change", s["bannerVisible"] and s["consent"] is None and s["fakePixel"] == 0)
        check("Re-ask banner explains why", "updated our cookie notice" in page.inner_text(".cc-banner"))
        ctx.close()

        # Global Privacy Control
        ctx = b.new_context(); ctx.add_init_script("Object.defineProperty(navigator,'globalPrivacyControl',{get:()=>true})")
        page = ctx.new_page(); page.goto(BASE + "/tests/harness.html"); page.wait_for_timeout(200)
        page.click(".cc-banner [data-cc=accept]"); page.wait_for_timeout(300)
        s = state(page)
        check("GPC: Accept all keeps marketing off", s["fakeAnalytics"] == 1 and s["fakePixel"] == 0 and s["consent"]["gpc"])
        ctx.close()

        # Mobile layout
        ctx = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
        page = ctx.new_page(); page.goto(BASE + "/index.html"); page.wait_for_timeout(900)
        w = page.evaluate("document.documentElement.scrollWidth")
        box = page.eval_on_selector(".cc-banner", "e => { const r = e.getBoundingClientRect(); return [r.left, r.right, r.bottom] }")
        check("Mobile: banner fits screen, no sideways scroll", w <= 390 and box[0] >= 0 and box[1] <= 390.5 and box[2] <= 844.5, f"{w} {box}")
        page.tap(".cc-banner [data-cc=reject]"); page.wait_for_timeout(200)
        check("Mobile: choice works by tap", state(page)["consent"]["method"] == "reject_optional")
        page.screenshot(path=os.path.join(ROOT, "tests", "mobile.png"))
        ctx.close()

        # Data request form (not connected yet) tells the truth and stores nothing
        ctx = b.new_context(); page = ctx.new_page()
        page.goto(BASE + "/legal/data-requests.html?type=deletion"); page.wait_for_timeout(200)
        check("Requests: link preselects deletion", page.is_checked("input[value=deletion]"))
        page.fill("#rq-email", "p@example.com"); page.select_option("#rq-region", "South Korea"); page.check("input[name=confirm]")
        page.click("[data-privacy-request] button[type=submit]"); page.wait_for_timeout(200)
        st = state(page)
        check("Requests: unconfigured form says it was not sent", "not sent" in page.inner_text("[data-status]"))
        check("Requests: nothing stored in browser", not st["local"] or st["local"] == ["aj_consent"])
        ctx.close()

        # Every local link and asset on every page resolves (home + legal/ folder)
        ctx = b.new_context(); page = ctx.new_page(); missing = []
        for pg in ["index.html", "legal/privacy.html", "legal/cookies.html", "legal/terms.html", "legal/data-requests.html", "legal/privacy-settings.html"]:
            page.goto(BASE + "/" + pg); page.wait_for_timeout(150)
            urls = page.evaluate("""() => [...document.querySelectorAll('a[href],link[href],img[src],script[src]')]
              .map(e => e.href || e.src).concat([...document.querySelectorAll('.cc-banner a, .cc-links a')].map(a => a.href))
              .filter(u => u.startsWith(location.origin))""")
            for u in set(urls):
                path = u.split("#")[0].split("?")[0].replace(BASE + "/", "")
                if not os.path.isfile(os.path.join(ROOT, path)): missing.append(pg + " -> " + path)
        check("All local links and assets resolve on every page", not missing, str(missing[:5]))
        ctx.close()

        check("No JavaScript errors on any test page", not errors, str(errors))
        b.close()
    httpd.shutdown()
    failed = [r for r in results if not r[1]]
    print(f"\n{len(results) - len(failed)}/{len(results)} checks passed")
    sys.exit(1 if failed else 0)

if __name__ == "__main__":
    main()
