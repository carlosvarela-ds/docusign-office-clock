/**
 * Docusign office directory. Single source of truth for the popup.
 *
 * Last checked: 2026-11-27
 *
 * Sources (official first):
 *  1. https://www.docusign.com/company/contact-us (fetched 2026-11-27)
 *     Lists 15 office cities under North/Latin America, Asia Pacific and EMEA, each with a map pin.
 *     Latitude/longitude for those cities come from the coordinates in the pin links.
 *  2. https://careers.docusign.com/culture (fetched 2026-11-27)
 *     Confirms offices are used for In-Office and Hybrid work. It has no city list.
 *  3. https://docusign.com/fr-fr/societe/carriere (search snippet only, not fetched)
 *     Says Docusign has offices in 18 cities. That matches 15 confirmed plus the 3 flagged below.
 *  4. https://www.docusign.com/de-de/blog/mehr-support-fur-docusign-kunden-deutschland-mit-eigenem-standort-und-deutschsprachigem-support (fetched 2026-11-27)
 *     Confirms the Frankfurt office: Docusign GmbH, Neue Rothofstrasse 13-19, 60313 Frankfurt.
 *  5. Internal Docusign office list (Simpplr intranet, supplied by Carlos Varela on 2026-11-27): 15 entries.
 *     Its "Germany" entry is the Frankfurt office. This list is the reference for which offices are shown.
 *     Munich, Toronto and New York were removed to match it, even though some have public references.
 *  Third-party listings (Clay, Vault, Built In, ClearlyRated) were used only to cross-check.
 *
 * Status:
 *  - "confirmed": listed on your internal office list, and on a public Docusign page where one exists.
 *  All 15 offices in this file are confirmed. No office is flagged "unconfirmed" now.
 *
 * Notes:
 *  - The official pages do not label office types (HQ, regional, sales, engineering), so `type` is null everywhere.
 *  - Tel Aviv and Bengaluru are inferred from the map-pin coordinates. The official page says only "Israel" and "India".
 *  - Tokyo coordinates are city-centre approximations. Its official link has no coordinates.
 *  - Time zones are IANA names. Offsets and daylight saving time are computed at runtime with Intl.DateTimeFormat.
 */

export const OFFICES_CHECKED = '2026-11-27';

export const OFFICES = [
  // Americas
  { id: 'chicago', name: 'Chicago', city: 'Chicago', region: 'Illinois', country: 'United States', tz: 'America/Chicago', lat: 41.8854, lon: -87.6329, group: 'Americas', type: null, status: 'confirmed', source: 'contact-us' },
  { id: 'san-francisco', name: 'San Francisco', city: 'San Francisco', region: 'California', country: 'United States', tz: 'America/Los_Angeles', lat: 37.7904, lon: -122.3922, group: 'Americas', type: null, status: 'confirmed', source: 'contact-us' },
  { id: 'seattle', name: 'Seattle', city: 'Seattle', region: 'Washington', country: 'United States', tz: 'America/Los_Angeles', lat: 47.6051, lon: -122.3340, group: 'Americas', type: null, status: 'confirmed', source: 'contact-us' },
  { id: 'mexico-city', name: 'Mexico City', city: 'Mexico City', region: 'Ciudad de México', country: 'Mexico', tz: 'America/Mexico_City', lat: 19.3672, lon: -99.2609, group: 'Americas', type: null, status: 'confirmed', source: 'contact-us' },
  { id: 'sao-paulo', name: 'São Paulo', city: 'São Paulo', region: 'São Paulo', country: 'Brazil', tz: 'America/Sao_Paulo', lat: -23.6118, lon: -46.6996, group: 'Americas', type: null, status: 'confirmed', source: 'contact-us' },

  // EMEA
  { id: 'dublin', name: 'Dublin', city: 'Dublin', region: 'Leinster', country: 'Ireland', tz: 'Europe/Dublin', lat: 53.3443, lon: -6.2379, group: 'EMEA', type: null, status: 'confirmed', source: 'contact-us' },
  { id: 'london', name: 'London', city: 'London', region: 'England', country: 'United Kingdom', tz: 'Europe/London', lat: 51.5211, lon: -0.0794, group: 'EMEA', type: null, status: 'confirmed', source: 'contact-us' },
  { id: 'paris', name: 'Paris', city: 'Paris', region: 'Île-de-France', country: 'France', tz: 'Europe/Paris', lat: 48.8297, lon: 2.2639, group: 'EMEA', type: null, status: 'confirmed', source: 'contact-us' },
  { id: 'frankfurt', name: 'Germany', city: 'Frankfurt', region: 'Hesse', country: 'Germany', tz: 'Europe/Berlin', lat: 50.1109, lon: 8.6821, group: 'EMEA', type: null, status: 'confirmed', source: 'de-blog', note: 'Docusign GmbH, Neue Rothofstrasse 13-19, 60313 Frankfurt (Docusign German blog). Not on the English contact page. Coordinates are city-centre approximations.' },
  { id: 'cairo', name: 'Cairo', city: 'Cairo', region: 'Cairo Governorate', country: 'Egypt', tz: 'Africa/Cairo', lat: 30.0171, lon: 31.4057, group: 'EMEA', type: null, status: 'confirmed', source: 'contact-us' },
  { id: 'tel-aviv', name: 'Tel Aviv', city: 'Tel Aviv', region: 'Tel Aviv District', country: 'Israel', tz: 'Asia/Jerusalem', lat: 32.0835, lon: 34.8556, group: 'EMEA', type: null, status: 'confirmed', source: 'contact-us', note: 'City inferred from the map pin. The official page lists "Israel" only.' },

  // APAC
  { id: 'bengaluru', name: 'India', city: 'Bengaluru', region: 'Karnataka', country: 'India', tz: 'Asia/Kolkata', lat: 12.9204, lon: 77.6876, group: 'APAC', type: null, status: 'confirmed', source: 'contact-us', note: 'City inferred from the map pin. The official page lists "India" only.' },
  { id: 'singapore', name: 'Singapore', city: 'Singapore', region: 'Singapore', country: 'Singapore', tz: 'Asia/Singapore', lat: 1.2852, lon: 103.8502, group: 'APAC', type: null, status: 'confirmed', source: 'contact-us' },
  { id: 'tokyo', name: 'Tokyo', city: 'Tokyo', region: 'Tokyo', country: 'Japan', tz: 'Asia/Tokyo', lat: 35.6812, lon: 139.7671, group: 'APAC', type: null, status: 'confirmed', source: 'contact-us', note: 'Coordinates are city-centre approximations. The official link has none.' },
  { id: 'sydney', name: 'Sydney', city: 'Sydney', region: 'New South Wales', country: 'Australia', tz: 'Australia/Sydney', lat: -33.8669, lon: 151.2095, group: 'APAC', type: null, status: 'confirmed', source: 'contact-us' },
];
