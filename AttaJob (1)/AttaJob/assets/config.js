/* =====================================================================
   AttaJob privacy configuration
   ---------------------------------------------------------------------
   This file is public. NEVER put API secrets, private keys or personal
   data here. Public IDs (for example an analytics measurement ID) are
   fine, but third-party tags should be added as consent-gated
   <script type="text/plain" data-consent="..."> blocks; see README.md.
   ===================================================================== */
window.ATTAJOB_PRIVACY_CONFIG = {
  /* Version of the cookie notice / categories the visitor agreed to.
     Bump this whenever the Cookie Policy changes materially (new
     category, new vendor, new purpose). Every visitor is then asked
     again, and earlier choices are no longer applied. */
  consentVersion: "1.0",

  /* Re-ask after this many days even if nothing changed.
     [LEGAL REVIEW: confirm period per jurisdiction] */
  consentMaxAgeDays: 365,

  /* Where choices are kept in the browser (strictly necessary storage). */
  storageKey: "aj_consent",
  cookieName: "aj_consent",

  /* Treat a Global Privacy Control signal as an opt-out of marketing
     (sale / sharing / targeted advertising). [LEGAL REVIEW] */
  honorGlobalPrivacyControl: true,

  /* Optional first-party HTTPS endpoint that stores consent records
     server-side as proof of consent. Receives only the random consent
     ID, choices, version, timestamp and method: no personal data.
     Example: "/api/consent". null = not sent anywhere. */
  consentLogEndpoint: null,

  analytics: {
    /* Optional first-party collector for the built-in aggregated
       analytics (see assets/analytics.js). Example: "/api/collect".
       null = events stay in the browser and are discarded. */
    endpoint: null,
    /* true = print analytics events to the browser console (testing). */
    debug: false
  },

  /* Data-rights requests (access / deletion / correction / opt-out).
     Provide an HTTPS endpoint, OR a real privacy mailbox. While both
     are unset, the request form explains that it is not connected yet. */
  requests: {
    endpoint: null,                       /* e.g. "/api/privacy-request" */
    email: "[PRIVACY_CONTACT_EMAIL]"      /* e.g. "privacy@attajob.ai"  */
  }
};
