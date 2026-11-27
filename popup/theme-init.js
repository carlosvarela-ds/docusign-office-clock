// Runs in <head> before the body renders. External file, so it is CSP-safe.
// Applies the saved theme (light by default, or dark or system) as early as possible to avoid a flash.
(function () {
  var root = document.documentElement;
  var systemDark = window.matchMedia('(prefers-color-scheme: dark)');

  function apply(choice) {
    var resolved = choice === 'dark' || choice === 'system'
      ? (choice === 'dark' || systemDark.matches ? 'dark' : 'light')
      : 'light';
    root.setAttribute('data-theme', resolved);
  }

  // Light is the default. Stored choice replaces it once storage answers.
  apply('light');

  // Reveal the page once the saved theme is applied. The timeout is a fallback
  // so the panel never stays hidden if storage is slow or unavailable.
  var revealed = false;
  function reveal() {
    if (!revealed) {
      revealed = true;
      root.classList.add('theme-ready');
    }
  }
  setTimeout(reveal, 300);

  (async function () {
    var choice = 'light';
    try {
      if (window.chrome && chrome.storage && chrome.storage.local) {
        var stored = await chrome.storage.local.get('theme');
        if (stored && stored.theme) choice = stored.theme;
      }
    } catch (err) {
      // Storage can be unavailable in some contexts. Stay on Light.
    }
    apply(choice);
    reveal();
  })();
})();
