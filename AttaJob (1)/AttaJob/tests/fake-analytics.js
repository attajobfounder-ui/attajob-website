/* Test stand-in for a third-party analytics tag. Sets a _ga-style cookie. */
window.__fakeAnalyticsRan = (window.__fakeAnalyticsRan || 0) + 1;
document.cookie = "_ga=GA1.1.test." + Date.now() + "; Path=/; Max-Age=3600";
