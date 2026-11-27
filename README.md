# Docusign Office Clock (Chrome extension, Manifest V3)

Shows the live local time at each Docusign office, highlights where you are, and can highlight the office nearest you.

## Install (unpacked, for testing)

1. Open `chrome://extensions` and turn on Developer mode.
2. Click "Load unpacked" and select this `docusign-office-clock` folder.
3. Pin the extension and click its icon.

## Permissions

- `storage`: saves your theme, 12h/24h and sort choices, and your precise-location choice with its last known position. Nothing is sent to a server.
- `geolocation`: needed only for the optional "Use precise location" button. Location is requested only after you click that button. Without it, the popup uses your browser time zone and needs no permission.

## Updating the office list

Edit `data/offices.js`. Each entry needs `city`, `country`, `tz` (an IANA zone such as `Europe/Paris`), `lat`, `lon`, and `group` (`Americas`, `EMEA` or `APAC`). Set `status` to `confirmed` or `unconfirmed`. Sources and the check date are at the top of that file.

## Known gaps

- Three offices (New York, Toronto, Frankfurt) are marked unconfirmed. They are in the list and show an "Unconfirmed" chip until an official page confirms them.
- The office type (HQ, regional, sales, engineering) is not published on the official pages, so it is not shown.
- "DS Indigo" is used only if it is installed on the computer. Extension pages cannot load web fonts under the default policy, so the system fallback stack applies otherwise.
