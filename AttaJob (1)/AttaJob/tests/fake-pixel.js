/* Test stand-in for a third-party marketing pixel. Sets _fbp-style cookie and storage. */
window.__fakePixelRan = (window.__fakePixelRan || 0) + 1;
document.cookie = "_fbp=fb.1.test." + Date.now() + "; Path=/; Max-Age=3600";
try { localStorage.setItem("_ttp_test", "1"); } catch (e) {}
