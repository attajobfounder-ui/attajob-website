# AttaJob website: privacy and consent system

This folder is the AttaJob marketing site with a working cookie consent and privacy management system built in. Open `index.html` in a browser to use it locally, or upload the whole folder to any static host.

> **Not legal advice.** This implementation gives AttaJob the technical controls that privacy laws commonly expect. It does **not** guarantee compliance with GDPR, UK GDPR, US state laws or Korea's PIPA. The policy pages are drafts with clearly marked placeholders and must be reviewed by a qualified lawyer before launch. See [Open legal questions](#open-legal-questions-for-professional-review).

---

## 1. What was there before (audit)

The site was a single static HTML file: no framework, no build step, no backend.

| Item | Finding | Action |
|---|---|---|
| Google Fonts (`fonts.googleapis.com`, `fonts.gstatic.com`) | Every visit sent the visitor's IP address to Google before any consent. | **Removed.** Instrument Sans is now self-hosted from `assets/fonts/` (SIL Open Font License, `OFL.txt`). |
| Cookies | None. | No change. |
| localStorage / sessionStorage | None. | Now used only as listed in the Cookie Policy. |
| Analytics, pixels, third-party scripts | None. | Added a consent-gated system; nothing optional runs without consent. |
| Waitlist form | Shows "You're on the list" but **does not send the email anywhere**. | Left as is (see [Backend work still needed](#5-backend-work-still-needed)). Added a "How we use your email" link at the point of collection. |
| Logo images | Embedded as large base64 strings. | Moved to `assets/img/` files (same images). |

After the change, a first visit makes **only same-origin requests** and stores **nothing** until the visitor chooses (verified by the tests).

---

## 2. What was added

### Files

```
AttaJob/
├── index.html                 Home page (same design; slim footer with small privacy links)
├── legal/
│   ├── privacy.html           Privacy Policy (draft)
│   ├── cookies.html           Cookie Policy (draft, includes the storage inventory)
│   ├── terms.html             Terms of Service (draft)
│   ├── data-requests.html     Data access / deletion / correction / opt-out request form
│   └── privacy-settings.html  Privacy dashboard: cookie choices, withdraw, consent record, requests
├── assets/
│   ├── site.css               Shared styles (tokens, nav, footer, consent UI, policy pages)
│   ├── config.js              All privacy settings in one place (no secrets)
│   ├── consent.js             Consent manager: banner, preferences, storage, script gating, withdrawal
│   ├── analytics.js           First-party aggregated analytics (only runs with consent)
│   ├── site.js                Waitlist form, Sign In note, request form, scroll effects
│   ├── fonts/  img/
├── tests/                     Automated tests + stand-in third-party tags (don't deploy)
└── README.md
```

### How consent works

- **Small cookie card** in the bottom-left corner on first visit, with three equally styled small buttons: *Accept all*, *Reject optional*, *Customize*. It doesn't block the page.
- **No preselection.** Analytics and Marketing switches start off. Scrolling or browsing is never treated as consent.
- **Record** stored in `localStorage` (`aj_consent`) and mirrored in a first-party cookie of the same name (for a future server to read): random consent ID, choices, ISO timestamp, notice version, method (`accept_all`, `reject_optional`, `custom`, `withdraw`, `accept_all_gpc`) and whether a GPC signal was present. No personal data.
- **Re-consent** when `consentVersion` in `config.js` changes, or after `consentMaxAgeDays` (365). The banner says why it's asking again.
- **Change or withdraw any time** via the small *Cookie preferences* link in the footer of every page, or *Privacy settings*.
- **Withdrawal really stops tracking.** The category is switched off, known tracking cookies and storage (`_ga*`, `_fbp`, `_ttp`, `li_*`, `aj_vid`, etc.) are deleted, and if a third-party script had already run on the page, the page reloads so it is gone.
- **Global Privacy Control.** If the browser sends GPC, *Accept all* leaves Marketing off. The visitor can still switch Marketing on explicitly.
- **Accessible.** Real buttons, a labelled dialog with focus trap and Escape-to-close, visible focus, works by keyboard and touch, respects reduced motion.

### How optional scripts are blocked

Any third-party tag must be added in this inert form. The browser ignores `type="text/plain"`; `consent.js` turns it into a real script only after that category is granted:

```html
<!-- external file -->
<script type="text/plain" data-consent="analytics" data-src="https://vendor.example/tag.js"></script>
<!-- inline vendor snippet -->
<script type="text/plain" data-consent="marketing">/* paste vendor snippet here */</script>
```

Never add a normal `<script>` for an analytics or marketing vendor. Each page's `<head>` has a comment with this pattern.

### Built-in analytics (assets/analytics.js)

Answers the questions in the brief without a third-party tool:

| Question | How it is measured |
|---|---|
| Unique visitors | Random ID `aj_vid` in localStorage (created only with consent, deleted on withdrawal) |
| Which platforms refer visitors | Referrer domain + `utm_source`, classified as `instagram`, `tiktok`, `linkedin`, `google`, `referral_other`, `campaign_other`, `direct` |
| Most-visited pages | Page path only, no query string or hash |
| How many register | Named events: `waitlist_signup` today; call `AttaAnalytics.track("account_registered")` when accounts launch |

Safeguards: it never reads form fields; event properties whose names look personal (email, name, phone, resume, address, etc.), email-like values and long text are dropped; no precise location; no fingerprinting. Events are sent with `sendBeacon` to `config.analytics.endpoint` **only if you set one**. Until then they stay in memory (visible in `AttaAnalytics.log` for testing) and are discarded.

**Tip for UTM tags:** put `?utm_source=instagram` (or `tiktok`, `linkedin`, `google`) on links in your bios and ads. Apps like Instagram and TikTok often hide the referrer, so the tag is the reliable signal.

---

## 3. Configuration (`assets/config.js`)

| Setting | Default | What it does |
|---|---|---|
| `consentVersion` | `"1.0"` | Bump on any material change to cookies, vendors or purposes; everyone is asked again. Also update the Cookie Policy. |
| `consentMaxAgeDays` | `365` | Re-ask after this many days. |
| `honorGlobalPrivacyControl` | `true` | Treat GPC as a Marketing opt-out. |
| `consentLogEndpoint` | `null` | HTTPS endpoint to store consent records server-side as proof (recommended). |
| `analytics.endpoint` | `null` | Your first-party collector for analytics events. |
| `analytics.debug` | `false` | Log analytics events to the console. |
| `requests.endpoint` | `null` | HTTPS endpoint for data-rights requests. |
| `requests.email` | `[PRIVACY_CONTACT_EMAIL]` | Fallback: requests open the visitor's email app addressed to this mailbox. |

`config.js` is public. Never put API secrets in it. Public IDs are acceptable, but vendor tags still belong in gated `<script type="text/plain">` blocks.

### Adding a vendor (for example GA4, Plausible, Meta Pixel, TikTok Pixel, LinkedIn Insight)

1. Sign a data processing agreement and confirm where the vendor processes data.
2. Add its tag as a gated block (above) on each page where it is needed, in the right category.
3. Add any cookies it sets to the `CLEANUP` lists in `consent.js`, so withdrawal deletes them.
4. List the vendor, its cookies and durations in `legal/cookies.html` and `legal/privacy.html`.
5. Bump `consentVersion`.
6. For GA4, also set Consent Mode defaults to "denied" inside the gated snippet. For pixels, make sure no email or phone ("advanced matching") is sent.

---

## 4. Dependencies

- **Runtime:** none. No frameworks or external libraries; plain HTML, CSS and JavaScript.
- **Font:** Instrument Sans, self-hosted (SIL OFL 1.1, from `@fontsource/instrument-sans` 5.3.1).
- **Tests only:** Python 3 and Playwright (`pip install playwright && python -m playwright install chromium`).

---

## 5. Backend work still needed

The site is static, so these need a server before real personal data is collected:

1. **Waitlist storage.** The form does not send emails anywhere yet. Connect it to an HTTPS endpoint or an email platform. Record when and how each person joined, and add an unsubscribe link to emails.
2. **Consent log.** Implement `consentLogEndpoint` to store consent records (no personal data needed). Records in the visitor's browser alone are weak proof of consent.
3. **Analytics collector.** Implement `analytics.endpoint` (store only the fields sent, aggregate, and set retention). Or replace it with a privacy-focused vendor added as a gated tag.
4. **Privacy requests.** Implement `requests.endpoint` (or set a real `requests.email`), with identity verification, a deadline tracker per region, an appeals route and a record of each request.
5. **Security headers.** Serve over HTTPS and add a Content-Security-Policy that only allows your own scripts plus approved vendors, for example `script-src 'self' https://approved-vendor.example`. If you use inline gated snippets, use a CSP nonce. Prefer `data-src` files so you can keep inline scripts disallowed.
6. **Accounts (later).** When login launches, list the session cookie names, durations and security flags (`HttpOnly`, `Secure`, `SameSite`) in the Cookie Policy.

---

## 6. Testing

Run `python tests/test_consent.py` from this folder. It starts a local server and checks the site in Chromium. Latest run: **43/43 checks passed**.

| Scenario from the brief | Result |
|---|---|
| 1. First-time visitor sees the banner | Pass |
| 2. Rejecting optional cookies prevents non-essential tracking | Pass: gated tags never run, no tracking cookies or IDs; only `aj_consent` stored |
| 3. Accept all enables the permitted categories | Pass |
| 4. Custom preferences activate only selected categories | Pass: analytics only, pixel stays off |
| 5. Refreshing preserves preferences | Pass |
| 6. Preferences can be changed later | Pass: footer link reopens saved choices; settings page shows the record |
| 7. Withdrawing consent stops tracking | Pass: cookies `_ga`, `_fbp` and IDs deleted; tags don't run afterwards |
| 8. Essential functions work without optional cookies | Pass: waitlist form, Sign In note, navigation |

Also checked: no third-party network requests before consent; no storage before consent; optional switches not preselected; browsing isn't consent; three equally styled buttons; the banner doesn't overlap the navigation; re-consent after a version change; every local link and asset resolves from the home page and the `legal/` folder; GPC; no email, name or free text in analytics; LinkedIn referral classified; mobile layout and tap; the request form reports honestly when it isn't connected; no JavaScript errors.

`tests/harness.html`, `fake-analytics.js` and `fake-pixel.js` are stand-ins for real vendor tags, used only by the tests. Don't deploy the `tests/` folder.

---

## 7. Known limitations

- Consent is per browser and device. It can't follow a person across devices until accounts exist.
- Cookies set by a third party on its own domain (for example LinkedIn's `bcookie`) can't be deleted by this site. The vendor must stop using them once its script stops loading, which is why withdrawal reloads the page.
- When the site is opened from disk (`file://`), browsers don't store cookies. The consent record still works through localStorage. On a real web server, both are used.
- The cleanup lists cover common vendors. Update them when you add a vendor.

---

## Open legal questions for professional review

**Entity and scope**
1. Which legal entity is the controller (for example the planned Delaware C-Corp), and when will it exist? Fill in the name, address and contact on every policy page.
2. Does AttaJob target or monitor people in the EEA or UK (GDPR Art. 3(2))? If yes, is an EU and/or UK representative (Art. 27) required?
3. Does PIPA apply to AttaJob? If so, is a Korean domestic agent required, and who will be the designated Chief Privacy Officer? Must the privacy policy be published in Korean, with the PIPA-mandated items (third-party provision, outsourcing, overseas transfer details)?
4. Which US state privacy laws apply once thresholds are met (for example CCPA/CPRA), and what disclosures (notice at collection, categories, sensitive information) are needed?

**Consent and cookies**
5. Is consent the right legal basis for the waitlist, or legitimate interests? Should signup use double opt-in?
6. Is 12 months the right re-consent period in each region? How often may a visitor who rejected be asked again?
7. Are the items listed as "Essential" (security, fraud prevention, session) genuinely strictly necessary under the ePrivacy Directive and UK PECR?
8. Is it acceptable that "Accept all" leaves Marketing off when GPC is present, while letting a visitor switch it on explicitly?
9. Would advertising pixels count as "selling" or "sharing" under US state laws? If so, is a "Do Not Sell or Share" link needed (currently labelled "Your privacy choices")?
10. How long should consent records be kept, and is the planned server-side log sufficient proof of consent (GDPR Art. 7(1))?

**Resumes, AI and job applications**
11. Resumes and job forms may contain special-category or sensitive data (health, ethnicity, demographic/EEO questions, work authorisation). What legal basis and safeguards apply, and does PIPA require separate consent?
12. Do AI matching and drafting count as profiling or automated decision-making (GDPR Art. 22)? What transparency is needed?
13. Could the EU AI Act (employment systems), Korea's AI Basic Act, or NYC Local Law 144 (automated employment decision tools) apply to AttaJob's role?
14. Will resumes or application data be used to train AI models (by AttaJob or its providers)? This must be stated clearly, with an opt-out where required.
15. When applications are sent to employers, what is AttaJob's role (processor acting for the user, or a controller), and what must users be told?
16. Do automated form-filling and submission on third-party job sites breach their terms of service?

**Transfers, vendors, retention, security**
17. Which countries will data be processed in, including where team members access it (for example the US, Albania and South Korea)? Which transfer mechanisms (SCCs, UK Addendum, PIPA overseas-transfer rules) apply?
18. Which vendors (hosting, database, email, AI model, payments, analytics) need DPAs, and which must be listed as subprocessors?
19. What retention periods apply to each data type (placeholders in `legal/privacy.html`)?
20. Is a DPIA (GDPR Art. 35) required before launch, given large-scale processing of resumes and AI profiling?
21. Is a breach response plan in place (GDPR 72-hour notification, PIPA, US state laws)?
22. The home page previously said "Your profile is stored encrypted". Confirm that every security claim on the site is true before launch.

**Users and terms**
23. What is the minimum age (13/14/16 by region)? Is parental consent needed for minors (PIPA under 14, GDPR by member state, COPPA under 13)?
24. Identity verification, response deadlines and appeal process for privacy requests in each region (for example Colorado and Virginia require appeals).
25. Terms of Service: disclaimers, limitation of liability, governing law, consumer rights, auto-renewal and cancellation rules for the planned $10/month subscription.
26. Language versions: are Korean (and any other) translations of the policies required?
