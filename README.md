# Atlas

**A fast, offline-first app for freelancers to keep track of client posts, deadlines and payments.**

Atlas turns a plain Google Sheet into an installable phone and desktop app. Log a post with one tap or a quick chat message, see exactly what to post today to finish the week on time, and know which client pays next.

**[Open the live demo →](https://jawadmgm.github.io/atlas/?demo)** (sample clients, nothing leaves your browser)

<p align="center"><img src="docs/demo.gif" width="280" alt="Logging posts with a tap and by chat, then switching between night and day mode"></p>

| Week | Chat | Payments | Calendar | Day mode |
|---|---|---|---|---|
| <img src="docs/phone-week-dark.png" width="160"> | <img src="docs/phone-chat.png" width="160"> | <img src="docs/phone-payments.png" width="160"> | <img src="docs/phone-calendar.png" width="160"> | <img src="docs/phone-week-light.png" width="160"> |

<img src="docs/desktop-week.png" alt="Atlas on a desktop browser">

## Features

- **Week at a glance.** Posts left this week, progress per client, and a **Today** list that spreads what's left over the days until Friday's deadline (monthly deliverables to month end).
- **One-tap logging with undo.** Quick taps on the same item merge into a single row in the sheet.
- **Chat to log work.** Type `posted 2 reels for Northwind`, `lumen 3 stories and 1 repost yesterday`, `Kite paid`, `shoot day Harbor on 12 Dec`, or ask `what's left today?` and `what should I focus on?`. It also learns nicknames (`nw means Northwind Café`).
- **Suggestions.** Overdue and upcoming payments, shoots tomorrow, and deliverables falling behind pace.
- **Payments.** Upcoming, paid and overdue at a glance, a year-to-date total and a month-by-month view.
- **Calendar.** Shoot, office and meeting days alongside payment due dates.
- **Works offline.** Every change is written to an on-device outbox first and synced in order when the connection returns, so a tap is never lost.
- **Evening reminders.** A 7 PM notification lists what's left to post before the 8–9 PM slot, on phone and desktop. A companion Apps Script adds a Google Calendar alert so it arrives even with the app closed.
- **Installable.** Its own icon, splash screen and window on Android, iOS, Windows and macOS.
- **Day and night mode**, following the system setting, with a slowly turning dotted globe drawn on a canvas in the background.

## How it works

```
 Installed app (GitHub Pages)   ⇄   Apps Script JSON API   ⇄   Google Sheet
 UI · chat parser · outbox          key-guarded, locked        This Week · Work Log
 service worker (offline)           writes                     Payments · Days
```

- **Front end:** vanilla JavaScript, HTML and CSS, no framework or build step. About 90 KB in all, unminified.
- **Back end:** a small Google Apps Script web app over the owner's Google Sheet. The sheet stays the source of truth, so it can still be edited by hand.
- **Pairing:** each device is connected once with a private link carrying the API address and key. Neither is in this repository.
- **Offline:** a service worker caches the app shell; data changes queue in `localStorage` and sync in order.
- **Chat:** a rule-based parser that runs on the device (numbers, dates like "yesterday" or "12 Dec", several items in one message, fuzzy client names). No message is sent to an AI service.
- **Motion:** about 900 points projected in 3D on a small canvas at 30 fps, paused while the app is hidden and still for reduced-motion users.

## Privacy

This repository holds only the app's code and sample data. Real client names, amounts and the sheet's address live in the owner's Google account and on paired devices. The demo runs against an in-browser mock API (`demo.js`) and keeps its data separate from a real pairing.

## Install

- **Android (Chrome):** open the link, then tap **Install** in the app or **⋮ → Install app**.
- **iPhone (Safari):** tap **Share → Add to Home Screen**.
- **Windows / macOS (Chrome or Edge):** click the install icon at the right of the address bar, or the **Install** button in the app.

## Run locally

```sh
npx serve .            # or: python3 -m http.server
# then open http://localhost:3000/?demo
```

## Files

| File | What it does |
|---|---|
| `index.html` | App shell, tabs and the background globe |
| `app.js` | Views, sync outbox, pairing, suggestions, day and night mode |
| `chat.js` | Chat tab and its natural-language parser |
| `demo.js` | Mock back end with sample clients for the demo |
| `app.css` | Design system: Archivo type, dark and light palettes, motion |
| `globe.js` | The turning dotted globe |
| `reminders.js` | 7 PM reminders, in the app and in the background |
| `sw.js` | Service worker for offline use, background reminders |

Designed and built by Jawad.
