// Docusign Office Clock: side panel logic.
// The service worker (background.js) holds no state. All timers and UI state live in this page.
// chrome.storage.local holds only preferences, favorites and the location choice.

// Static import: the office list is bundled with the page, so it is ready in the first task.
import * as officeData from '../data/offices.js';

const KM_PER_MI = 1.609344;
// Dates and numbers follow the browser's language. The 12h/24h setting is applied separately.
const LOCALE = navigator.language || 'en-US';
const REGIONS = ['Americas', 'EMEA', 'APAC'];
const THEMES = ['light', 'dark', 'system'];
const SYSTEM_DARK = window.matchMedia('(prefers-color-scheme: dark)');
const HAS_STORAGE = typeof chrome !== 'undefined' && Boolean(chrome.storage && chrome.storage.local);

const state = {
  status: 'loading', // 'loading' | 'ready' | 'error'
  offices: [],
  checked: '',
  theme: 'light', // light is the default
  hour12: true,
  sort: 'alpha', // 'alpha' | 'offset'
  query: '',
  userTz: 'UTC',
  userOffset: 0,
  precise: false,
  lastPos: null, // { lat, lon, ts }
  nearestId: null,
  nearestKm: 0,
  youIds: new Set(),
  currentId: null, // pinned to the top: nearest if precise, else your time zone match
  favorites: [], // office ids, in the order they were saved
  notice: '',
  settingsOpen: false,
  timer: null,
  minuteStamp: -1,
};

// Live-updating time refs. Hero refs and grid refs are kept apart so each can be rebuilt on its own.
let heroRefs = [];
let gridRefs = [];

const $ = (id) => document.getElementById(id);

/* ---------- Small DOM helper (no innerHTML, so no injection risk) ---------- */

function h(tag, attrs = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') node.className = value;
    else node.setAttribute(key, value === true ? '' : String(value));
  }
  for (const kid of kids.flat()) {
    if (kid === null || kid === undefined || kid === false) continue;
    node.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return node;
}

/* ---------- Storage ---------- */

async function readStore(keys) {
  if (!HAS_STORAGE) return {};
  try {
    return await chrome.storage.local.get(keys);
  } catch (err) {
    console.warn('Could not read saved settings', err);
    return {};
  }
}

async function writeStore(values) {
  if (!HAS_STORAGE) return false;
  try {
    await chrome.storage.local.set(values);
    return true;
  } catch (err) {
    console.warn('Could not save settings', err);
    return false;
  }
}

/* ---------- Time and offset helpers (Intl handles DST; no hand-written offsets) ---------- */

// Formatter cache. Keys are `${name}|${tz}`. Cleared and rebuilt when the
// hour12 preference changes, so stale formatters don't accumulate.
const formatters = new Map();

function formatter(key, tz, options) {
  const cacheKey = `${key}|${tz}`;
  let f = formatters.get(cacheKey);
  if (!f) {
    f = new Intl.DateTimeFormat(LOCALE, { timeZone: tz, ...options });
    formatters.set(cacheKey, f);
  }
  return f;
}

/** Drop all cached formatters. Call when hour12 changes so old entries don't leak. */
function clearFormatterCache() {
  formatters.clear();
}

function formatTime(tz, date, hour12) {
  // Seconds are shown only in the hero; cards skip seconds entirely to save
  // per-card Intl work (the minute updates drive the card rerender anyway).
  return hour12
    ? formatter('time12', tz, { hour: 'numeric', minute: '2-digit', hour12: true }).format(date)
    : formatter('time24', tz, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(date);
}

function formatTimeSec(tz, date, hour12) {
  return hour12
    ? formatter('time12sec', tz, { hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true }).format(date)
    : formatter('time24sec', tz, { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(date);
}

function formatDate(tz, date) {
  return formatter('date', tz, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }).format(date);
}

/** Returns the zone's UTC offset in minutes, read from Intl's "GMT+05:30" output. */
function offsetMinutes(tz, date) {
  const part = formatter('offset', tz, { timeZoneName: 'longOffset' })
    .formatToParts(date)
    .find((p) => p.type === 'timeZoneName');
  const match = /GMT([+-])(\d{1,2}):(\d{2})/.exec(part ? part.value : '');
  if (!match) return 0; // "GMT" alone means UTC
  const minutes = Number(match[2]) * 60 + Number(match[3]);
  return match[1] === '-' ? -minutes : minutes;
}

function formatUtc(min) {
  const sign = min < 0 ? '−' : '+';
  const abs = Math.abs(min);
  const hh = String(Math.floor(abs / 60)).padStart(2, '0');
  const mm = String(abs % 60).padStart(2, '0');
  return `UTC${sign}${hh}:${mm}`;
}

function formatRelative(diffMin) {
  if (diffMin === 0) return 'Same time as you';
  const sign = diffMin < 0 ? '−' : '+';
  const abs = Math.abs(diffMin);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return `${sign}${h}h${m ? `${m}m` : ''} from you`;
}

function formatKm(km) {
  const kmText = Math.round(km).toLocaleString(LOCALE);
  const miText = Math.round(km / KM_PER_MI).toLocaleString(LOCALE);
  return `${kmText} km (${miText} mi)`;
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

function isValidTz(tz) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function isValidOffice(o) {
  // Coordinates are optional: custom offices have none, so they are left out of the nearest-office check.
  const ok = o && o.id && (o.name || o.city) && o.country && isValidTz(o.tz)
    && REGIONS.includes(o.group);
  if (!ok) console.warn('Skipping invalid office entry', o && o.id);
  return Boolean(ok);
}

/* ---------- Location ---------- */

function recomputeLocation() {
  state.youIds = new Set(state.offices.filter((o) => o.tz === state.userTz).map((o) => o.id));
  state.nearestId = null;
  state.nearestKm = 0;
  if (state.precise && state.lastPos) {
    let best = null;
    let bestKm = Infinity;
    for (const o of state.offices) {
      if (!Number.isFinite(o.lat) || !Number.isFinite(o.lon)) continue;
      const km = haversineKm(state.lastPos.lat, state.lastPos.lon, o.lat, o.lon);
      if (km < bestKm) {
        best = o;
        bestKm = km;
      }
    }
    if (best) {
      state.nearestId = best.id;
      state.nearestKm = bestKm;
    }
  }
  state.currentId = state.nearestId || [...state.youIds][0] || null;
}

function getPosition() {
  // Called directly from the click handler, so the user gesture is preserved.
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: false,
      timeout: 15000,
      maximumAge: 10 * 60 * 1000,
    });
  });
}

/** True when Chrome has blocked geolocation for this extension. Falls through if the Permissions API is missing. */
async function isGeolocationBlocked() {
  try {
    if (!navigator.permissions) return false;
    const status = await navigator.permissions.query({ name: 'geolocation' });
    return status.state === 'denied';
  } catch (err) {
    return false;
  }
}

async function requestPreciseLocation() {
  if (!navigator.geolocation) {
    state.notice = 'Precise location isn’t available in this browser, so we’re using your time zone.';
    renderAll();
    return;
  }
  if (await isGeolocationBlocked()) {
    state.notice = 'Location access is blocked for this extension. Allow it in Chrome’s site settings, then try again.';
    renderAll();
    return;
  }
  state.notice = 'Checking your location…';
  renderAll();
  try {
    const pos = await getPosition();
    state.lastPos = { lat: pos.coords.latitude, lon: pos.coords.longitude, ts: Date.now() };
    state.precise = true;
    state.notice = '';
    await writeStore({ location: { precise: true, ...state.lastPos } });
  } catch (err) {
    if (err && err.code === 1) {
      // Permission denied: stop using stored coordinates.
      state.precise = false;
      state.lastPos = null;
      state.notice = 'Location access was blocked, so we’re using your time zone. You can allow it in Chrome’s site settings.';
      await writeStore({ location: { precise: false } });
    } else {
      state.notice = 'We couldn’t get your location, so we’re using your time zone.';
    }
    console.info('Geolocation unavailable', err && err.message);
  }
  recomputeLocation();
  renderAll();
}

async function turnOffPreciseLocation() {
  state.precise = false;
  state.lastPos = null;
  state.notice = '';
  recomputeLocation();
  renderAll();
  await writeStore({ location: { precise: false } });
}

/* ---------- Theme ---------- */

function resolveTheme(choice) {
  if (choice === 'dark') return 'dark';
  if (choice === 'system') return SYSTEM_DARK.matches ? 'dark' : 'light';
  return 'light';
}

function applyTheme(choice) {
  document.documentElement.setAttribute('data-theme', resolveTheme(choice));
}

async function setTheme(choice) {
  state.theme = choice;
  applyTheme(choice);
  syncControls();
  try {
    localStorage.setItem('oc-theme', choice); // Read by theme-init.js before first paint next launch.
  } catch (err) {
    // Cache unavailable: theme-init waits for storage instead.
  }
  await writeStore({ theme: choice });
}

/* ---------- Building blocks ---------- */

function sortOffices(items, now) {
  const list = [...items];
  if (state.sort === 'offset') {
    const offsets = new Map(list.map((o) => [o.id, offsetMinutes(o.tz, now)]));
    list.sort((a, b) => (offsets.get(a.id) - offsets.get(b.id)) || displayName(a).localeCompare(displayName(b)));
  } else {
    list.sort((a, b) => displayName(a).localeCompare(displayName(b)));
  }
  return list;
}

function starButton(o) {
  const isFav = state.favorites.includes(o.id);
  return h('button', {
    type: 'button',
    class: 'star',
    'data-fav': o.id,
    'aria-pressed': String(isFav),
    'aria-label': `${isFav ? 'Remove' : 'Save'} ${displayName(o)} ${isFav ? 'from' : 'to'} favorites`,
    title: isFav ? 'Remove from favorites' : 'Save to favorites',
  }, starIcon());
}

/* ---------- Inline SVG icons (day sun, night moon) ---------- */

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl(tag, attrs = {}, ...kids) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  for (const kid of kids.flat()) if (kid) node.append(kid);
  return node;
}

/** Outline icons on a 24px grid, 1.6px stroke, rounded joins (matches the Elements guidance). */
function outlineSvg(cls, ...children) {
  return svgEl('svg', {
    class: cls,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': 1.6,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
    focusable: 'false',
  }, ...children);
}

function sunIcon(cls) {
  const rays = [];
  for (let i = 0; i < 8; i += 1) {
    const a = (i * Math.PI) / 4;
    rays.push(svgEl('line', {
      x1: 12 + Math.cos(a) * 7.5,
      y1: 12 + Math.sin(a) * 7.5,
      x2: 12 + Math.cos(a) * 9.8,
      y2: 12 + Math.sin(a) * 9.8,
    }));
  }
  return outlineSvg(cls, svgEl('circle', { cx: 12, cy: 12, r: 4 }), ...rays);
}

function moonIcon(cls) {
  return outlineSvg(cls, svgEl('path', { d: 'M20 14.4A8 8 0 0 1 9.6 4a8 8 0 1 0 10.4 10.4z' }));
}

function starIcon() {
  return outlineSvg('icon star-icon', svgEl('path', {
    d: 'M12 3.8l2.5 5.1 5.6.8-4.05 3.95.96 5.6L12 16.8l-5.01 2.65.96-5.6L3.9 9.7l5.6-.8z',
  }));
}

/* ---------- Hero: your office and its live time, always at the top ---------- */

function renderHero() {
  const root = $('hero-root');
  root.replaceChildren();
  heroRefs = [];
  if (state.status !== 'ready') return;

  const current = state.offices.find((o) => o.id === state.currentId);
  if (!current) {
    root.append(h('div', { class: 'hero empty' },
      h('p', {}, `No Docusign office in ${state.userTz}.`),
      h('p', { class: 'muted' }, 'Turn on precise location in Settings to find the nearest office.')));
    return;
  }

  const isNearest = current.id === state.nearestId;
  const refs = {
    tz: current.tz,
    time: h('p', { class: 'hero-time' }),
    date: h('p', { class: 'hero-date' }),
    utc: h('span', { class: 'chip' }),
    rel: h('span', { class: 'rel' }),
  };
  const article = h('article', { class: 'hero', 'aria-labelledby': 'hero-city' },
    h('div', { class: 'hero-top' },
      h('div', { class: 'hero-end' }, starButton(current))),
    h('h2', { class: 'hero-city', id: 'hero-city' }, displayName(current)),
    h('p', { class: 'hero-country' }, placeLine(current)),
    h('div', { class: 'hero-timerow' },
      refs.time,
      h('span', { class: 'period-icon', 'aria-hidden': 'true' }, sunIcon('icon-sun'), moonIcon('icon-moon'))),
    refs.date,
    isNearest ? h('p', { class: 'distance' }, `${formatKm(state.nearestKm)} away`) : null,
    h('div', { class: 'meta' }, refs.utc, refs.rel));

  refs.el = article;
  heroRefs.push(refs);
  root.append(article);
}

/* ---------- Office grid: favorites first, then regions. Your office is not repeated here. ---------- */

function buildCard(o) {
  const refs = {
    tz: o.tz,
    time: h('p', { class: 'time' }),
    date: h('p', { class: 'date' }),
    utc: h('span', { class: 'chip' }),
    rel: h('span', { class: 'rel' }),
  };
  gridRefs.push(refs);

  let unconfirmed = null;
  if (o.status === 'unconfirmed') unconfirmed = h('span', { class: 'chip chip-warn' }, 'Unconfirmed');
  else if (o.status === 'custom') unconfirmed = h('span', { class: 'chip' }, 'Custom');

  return h('li', { class: 'card' },
    h('div', { class: 'card-head' },
      h('div', {},
        h('h3', { class: 'city' }, displayName(o)),
        h('p', { class: 'country' }, placeLine(o))),
      h('div', { class: 'card-actions' }, starButton(o))),
    refs.time,
    refs.date,
    h('div', { class: 'meta' }, refs.utc, refs.rel, unconfirmed));
}

function renderGrid() {
  const root = $('grid-root');
  root.replaceChildren();
  gridRefs = [];
  root.setAttribute('aria-busy', String(state.status === 'loading'));

  if (state.status === 'loading') {
    root.append(
      h('p', { class: 'state', role: 'status' }, 'Loading offices…'),
      h('div', { class: 'grid', 'aria-hidden': 'true' },
        h('div', { class: 'card skeleton' }),
        h('div', { class: 'card skeleton' }),
        h('div', { class: 'card skeleton' }),
        h('div', { class: 'card skeleton' })),
    );
    return;
  }

  if (state.status === 'error') {
    const retry = h('button', { type: 'button', class: 'btn' }, 'Try again');
    retry.addEventListener('click', () => {
      loadOffices();
      renderAll();
    });
    root.append(h('div', { class: 'state', role: 'alert' },
      h('p', {}, 'We couldn’t load the office list. Check the extension files and try again.'),
      retry));
    return;
  }

  const q = state.query.trim().toLowerCase();
  const others = state.offices.filter((o) => o.id !== state.currentId);
  const matches = others.filter((o) => !q
    || displayName(o).toLowerCase().includes(q)
    || o.city.toLowerCase().includes(q)
    || o.country.toLowerCase().includes(q));

  if (!matches.length) {
    if (!q) return;
    const clear = h('button', { type: 'button', class: 'btn-link' }, 'Clear search');
    clear.addEventListener('click', () => {
      state.query = '';
      $('search').value = '';
      renderGrid();
      $('search').focus();
    });
    root.append(h('div', { class: 'state', role: 'status' },
      h('p', {}, `No offices match “${state.query.trim()}”. Try a city or country name.`),
      clear));
    return;
  }

  const now = new Date();
  const matchIds = new Set(matches.map((o) => o.id));

  const favorites = state.favorites
    .map((id) => matches.find((o) => o.id === id))
    .filter(Boolean);
  if (favorites.length) {
    root.append(h('section', { class: 'region', 'aria-labelledby': 'favorites-title' },
      h('h2', { class: 'region-title', id: 'favorites-title' }, 'Favorites'),
      h('ul', { class: 'grid' }, favorites.map(buildCard))));
  }

  for (const region of REGIONS) {
    const items = sortOffices(matches.filter((o) => o.group === region && matchIds.has(o.id)), now);
    if (!items.length) continue;
    const slug = region.toLowerCase();
    root.append(h('section', { class: 'region', 'aria-labelledby': `region-${slug}` },
      h('h2', { class: 'region-title', id: `region-${slug}` }, region),
      h('ul', { class: 'grid' }, items.map(buildCard))));
  }
  updateAllCards(now);
}

async function toggleFavorite(id) {
  const saved = state.favorites.includes(id);
  state.favorites = saved
    ? state.favorites.filter((x) => x !== id)
    : [...state.favorites, id];
  renderAll();
  const next = document.querySelector(`[data-fav="${id}"]`);
  if (next) next.focus();
  await writeStore({ favorites: state.favorites });
}

/* ---------- Live time updates ---------- */

function updateRefs(refs, now, withSeconds) {
  if (refs.el) {
    // Day is 06:00 to 17:59 in the office's own time zone.
    const hour = Number(formatter('hour', refs.tz, { hour: 'numeric', hourCycle: 'h23' }).format(now));
    refs.el.dataset.period = hour >= 6 && hour < 18 ? 'day' : 'night';
  }
  const off = offsetMinutes(refs.tz, now);
  refs.time.textContent = withSeconds
    ? formatTimeSec(refs.tz, now, state.hour12)
    : formatTime(refs.tz, now, state.hour12);
  refs.date.textContent = formatDate(refs.tz, now);
  refs.utc.textContent = formatUtc(off);
  refs.rel.textContent = formatRelative(off - state.userOffset);
}

/** Full update: hero with seconds, all grid cards without (called once per minute). */
function updateAllCards(now) {
  for (const refs of heroRefs) updateRefs(refs, now, true);
  for (const refs of gridRefs) updateRefs(refs, now, false);
}

/** Lightweight: only the hero gets a seconds redraw (called every second). */
function updateHeroOnly(now) {
  for (const refs of heroRefs) updateRefs(refs, now, true);
}

function tick() {
  const now = new Date();
  state.userOffset = offsetMinutes(state.userTz, now);
  const minute = Math.floor(now.getTime() / 60000);
  if (minute !== state.minuteStamp) {
    state.minuteStamp = minute;
    // Offset sorting can change at a DST boundary, so rebuild once per minute.
    if (state.sort === 'offset' && state.status === 'ready') {
      renderAll();
      return;
    }
    // Update cards (without seconds) only on the minute tick.
    updateAllCards(now);
    return;
  }
  // Between minutes, only redraw the hero (seconds hand).
  updateHeroOnly(now);
}

function startClock() {
  stopClock();
  tick();
  state.timer = setInterval(tick, 1000);
}

function stopClock() {
  if (state.timer !== null) {
    clearInterval(state.timer);
    state.timer = null;
  }
}

/* ---------- Status text and controls ---------- */

function renderNotice() {
  $('notice').textContent = state.notice;
}

function renderFooter() {
  const checked = state.checked ? `Office list checked ${state.checked} against docusign.com.` : '';
  $('footer').textContent = `${checked} Your location stays on this device.`.trim();
}

function syncControls() {
  document.querySelectorAll('input[name="theme"]').forEach((input) => {
    input.checked = input.value === state.theme;
  });
  document.querySelectorAll('input[name="clock"]').forEach((input) => {
    input.checked = input.value === (state.hour12 ? '12' : '24');
  });
  document.querySelectorAll('input[name="sort"]').forEach((input) => {
    input.checked = input.value === state.sort;
  });
  $('loc-btn').textContent = state.precise ? 'Refresh location' : 'Use precise location';
  $('loc-off').hidden = !state.precise;
  $('userTz').textContent = state.userTz;
  $('loc-status').textContent = state.precise
    ? 'Precise location is on. Nearest office is pinned to the top.'
    : 'Using your browser time zone.';
  $('search').disabled = state.status !== 'ready';
}

function renderAll() {
  syncControls();
  renderCustomList();
  renderHero();
  renderGrid();
  renderNotice();
  renderFooter();
  updateAllCards(new Date());
}

/* ---------- Settings sidebar ---------- */

// Native <dialog>: showModal() gives the focus trap, inert page, Escape, backdrop
// click (closedby="any") and focus return to the Settings button for free.
function openSettings() {
  state.settingsOpen = true;
  $('settings-btn').setAttribute('aria-expanded', 'true');
  $('settings').showModal();
}

function closeSettings() {
  $('settings').close();
}

function onSettingsClosed() {
  state.settingsOpen = false;
  $('settings-btn').setAttribute('aria-expanded', 'false');
}

/* ---------- Office names, custom offices ---------- */

/** The office's name, e.g. "Germany". Falls back to the city. */
function displayName(o) {
  return o.name || o.city;
}

/** Second line under the name: "(City), Country" when the name differs from the city. */
function placeLine(o) {
  // Leave out any part that the name already says, so "India" is not repeated.
  const parts = [];
  if (o.city && o.city !== displayName(o)) parts.push(`(${o.city})`);
  if (o.country && o.country !== displayName(o)) parts.push(o.country);
  return parts.join(', ');
}

function rebuildOffices() {
  state.offices = [...state.baseOffices, ...state.customOffices];
  recomputeLocation();
}

function populateTzList() {
  const list = $('tz-list');
  if (!list || list.childElementCount) return;
  const zones = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];
  for (const tz of zones) list.append(h('option', { value: tz }));
}

function renderCustomList() {
  const root = $('custom-list');
  root.replaceChildren();
  if (!state.customOffices.length) {
    root.append(h('li', { class: 'custom-empty' }, 'No custom offices yet. Add one below.'));
    return;
  }
  for (const o of state.customOffices) {
    root.append(h('li', { class: 'custom-item' },
      h('div', {},
        h('p', { class: 'custom-name' }, displayName(o)),
        h('p', { class: 'setting-hint' }, `${placeLine(o)} · ${o.tz}`)),
      h('button', {
        type: 'button',
        class: 'btn-link',
        'data-remove': o.id,
        'aria-label': `Remove ${displayName(o)}`,
      }, 'Remove')));
  }
}

async function addCustomOffice(event) {
  event.preventDefault();
  const value = (id) => $(id).value.trim();
  const status = $('add-status');
  const name = value('f-name');
  const city = value('f-city') || name;
  const country = value('f-country');
  const tz = value('f-tz');
  const group = $('f-region').value;

  if (!name || !country || !tz) {
    status.textContent = 'Enter a name, a country and a time zone.';
    return;
  }
  if (!isValidTz(tz)) {
    status.textContent = `“${tz}” is not a valid time zone. Pick one from the suggestions.`;
    return;
  }

  const office = {
    id: `custom-${Date.now()}`,
    name,
    city,
    country,
    tz,
    group: REGIONS.includes(group) ? group : 'Americas',
    status: 'custom',
  };
  state.customOffices = [...state.customOffices, office];
  rebuildOffices();
  event.target.reset();
  status.textContent = `Added ${name}.`;
  renderAll();
  await writeStore({ customOffices: state.customOffices });
}

async function removeCustomOffice(id) {
  state.customOffices = state.customOffices.filter((o) => o.id !== id);
  state.favorites = state.favorites.filter((f) => f !== id);
  rebuildOffices();
  renderAll();
  await writeStore({ customOffices: state.customOffices, favorites: state.favorites });
}

/* ---------- Data loading ---------- */

// Synchronous: the list is statically imported, so there is no loading state to show.
function loadOffices() {
  try {
    const offices = (Array.isArray(officeData.OFFICES) ? officeData.OFFICES : []).filter(isValidOffice);
    if (!offices.length) throw new Error('Office list is empty or invalid');
    state.baseOffices = offices;
    rebuildOffices();
    state.checked = officeData.OFFICES_CHECKED || '';
    state.status = 'ready';
  } catch (err) {
    console.error('Could not load offices', err);
    state.offices = [];
    state.status = 'error';
  }
  recomputeLocation();
}

/** Runs work after the first paint, so it never delays the panel. */
function whenIdle(fn) {
  if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(fn);
  else setTimeout(fn, 0);
}

/** Fades the panel in once the first real render is on screen. */
function markReady() {
  requestAnimationFrame(() => document.documentElement.classList.add('content-ready'));
}

/* ---------- Event wiring (no inline handlers) ---------- */

function bindEvents() {
  // Settings sidebar: one delegated listener for every setting.
  $('settings').addEventListener('change', async (event) => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || !input.checked) return;
    if (input.name === 'theme') {
      await setTheme(input.value);
    } else if (input.name === 'clock') {
      state.hour12 = input.value === '12';
      clearFormatterCache(); // old time12/time24 entries are now stale
      tick();
      await writeStore({ hour12: state.hour12 });
    } else if (input.name === 'sort') {
      state.sort = input.value === 'offset' ? 'offset' : 'alpha';
      renderAll();
      await writeStore({ sort: state.sort });
    }
  });

  $('settings-btn').addEventListener('click', openSettings);
  $('settings-close').addEventListener('click', closeSettings);
  $('settings').addEventListener('close', onSettingsClosed);
  $('loc-btn').addEventListener('click', () => requestPreciseLocation());
  $('loc-off').addEventListener('click', () => turnOffPreciseLocation());

  $('search').addEventListener('input', (event) => {
    state.query = event.target.value;
    renderGrid();
  });

  // One delegated listener covers every star: the hero and every card.
  $('content').addEventListener('click', (event) => {
    const star = event.target.closest('[data-fav]');
    if (star) toggleFavorite(star.dataset.fav);
  });

  SYSTEM_DARK.addEventListener('change', () => {
    if (state.theme === 'system') applyTheme('system');
  });

  $('add-office').addEventListener('submit', (event) => addCustomOffice(event));
  $('custom-list').addEventListener('click', (event) => {
    const btn = event.target.closest('[data-remove]');
    if (btn) removeCustomOffice(btn.dataset.remove);
  });

  // Stop the clock when the panel is hidden or frozen (saves CPU + allows GC).
  // Resume immediately on pageshow so the display is fresh without a stale tick.
  window.addEventListener('pagehide', stopClock);
  window.addEventListener('freeze', stopClock);
  window.addEventListener('pageshow', () => {
    // After a freeze/restore the clock may be many seconds stale — force a full
    // minute re-stamp so the next tick unconditionally redraws all cards.
    state.minuteStamp = -1;
    startClock();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stopClock();
    } else {
      state.minuteStamp = -1;
      startClock();
    }
  });
}

/* ---------- Start ---------- */

async function init() {
  bindEvents();

  const prefs = await readStore(['theme', 'hour12', 'sort', 'location', 'favorites', 'customOffices']);
  state.customOffices = Array.isArray(prefs.customOffices)
    ? prefs.customOffices.filter(isValidOffice)
    : [];
  state.theme = THEMES.includes(prefs.theme) ? prefs.theme : 'light';
  state.hour12 = prefs.hour12 !== false;
  state.sort = prefs.sort === 'offset' ? 'offset' : 'alpha';
  state.favorites = Array.isArray(prefs.favorites)
    ? prefs.favorites.filter((id) => typeof id === 'string')
    : [];

  const loc = prefs.location;
  if (loc && loc.precise === true && Number.isFinite(loc.lat) && Number.isFinite(loc.lon)) {
    state.precise = true;
    state.lastPos = { lat: loc.lat, lon: loc.lon, ts: loc.ts || 0 };
  }

  applyTheme(state.theme);
  state.userTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  state.userOffset = offsetMinutes(state.userTz, new Date());

  loadOffices();
  renderAll(); // One render with real data, so the first paint is already complete.
  markReady();
  whenIdle(populateTzList); // The time zone list is large, so build it after the panel is visible.
  startClock();
}

(async () => {
  try {
    await init();
  } catch (err) {
    console.error('Office clock failed to start', err);
    state.status = 'error';
    renderAll();
    markReady();
  }
})();
