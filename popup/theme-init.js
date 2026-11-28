// Runs in <head> before the body renders. External file, so it is CSP-safe.
// Applies the theme before first paint, from a synchronous cache, so the panel
// never flashes light and then dark. chrome.storage stays the source of truth.
(function () {
  var root = document.documentElement;
  var systemDark = window.matchMedia('(prefers-color-scheme: dark)');
  var CACHE_KEY = 'oc-theme';

  function apply(choice) {
    var resolved = choice === 'dark' || choice === 'system'
      ? (choice === 'dark' || systemDark.matches ? 'dark' : 'light')
      : 'light';
    root.setAttribute('data-theme', resolved);
  }

  // Use the last saved choice from the synchronous cache. Light is the default.
  var cached = null;
  try {
    cached = localStorage.getItem(CACHE_KEY);
  } catch (err) {
    // Storage blocked: fall back to Light.
  }
  apply(cached === 'dark' || cached === 'system' ? cached : 'light');

  // Reveal now. Do not wait for chrome.storage, which costs a round trip.
  root.classList.add('theme-ready');

  // Confirm the saved theme from chrome.storage and refresh the cache for next launch.
  (async function () {
    try {
      if (window.chrome && chrome.storage && chrome.storage.local) {
        var stored = await chrome.storage.local.get('theme');
        var choice = stored && stored.theme ? stored.theme : 'light';
        apply(choice);
        try {
          localStorage.setItem(CACHE_KEY, choice);
        } catch (err) {
          // Cache unavailable: next launch waits for storage as before.
        }
      }
    } catch (err) {
      // Storage unavailable. Keep the current theme.
    }
  })();
})();
