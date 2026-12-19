# Savings Tracker

A personal finance tracker for logging income and expenses, seeing where the money goes, and
watching savings grow (or shrink). Amounts can be entered in any of 40+ currencies, are converted
to EUR, and can be imported from or exported back to the monthly `cashflow.xlsx` spreadsheet
layout this project started from.

- **Frontend:** React 18, TypeScript, Vite 5, Material UI 6 (minimal custom theme, charts are
  hand-rolled SVG/HTML with no chart library)
- **Backend:** Spring Boot 3.3 (Java 17), Spring Data JPA, Apache POI
- **Database:** H2 file database, stored locally in `backend/data/`

---

## Features

- **Quick entry:** Income / Expenses tabs, an amount field with a currency selector, and one
  **+** button to record an entry.
- **Expense categories:** Rent, Groceries, Transport, Other. Income is a single uncategorised type.
- **Multi-currency:** 42 currencies with EUR as default. Each entry is stored with its original
  amount, currency and exchange rate, plus the converted EUR value used for all totals.
- **History:** the newest entries grouped by day, showing the original amount, category (or
  "Income"), the EUR equivalent for foreign-currency entries, and edit/delete actions. Notes are
  shown and editable in the edit dialog.
- **Summary:** net saved, total income and total expenses in EUR.
- **Charts (right column):**
  - *Cash flow*: monthly income and expense bars with a net-savings trend line, 6M / 12M / All range.
  - *Spending by category*: horizontal bars with EUR total and percentage share per category.
- **Light / dark mode:** follows the operating system on first launch; the header toggle remembers
  the manual choice.
- **Five UI languages:** English, Nederlands, Deutsch, Français, Español. Auto-detected from the
  device language, switchable in the header, remembered afterwards.
- **Import / export:**
  - the original monthly `cashflow.xlsx` layout (XLSX)
  - a flat entries table (CSV or XLSX)
- **Responsive:** two columns on desktop, single stacked column on narrow screens.
- **Android APK:** a standalone WebView app with the same UI and an on-device data backend
  (no server required). Built with `.\build-android.ps1` — see [Android app](#android-app).
- **Two-way sync:** the APK can exchange its data with the desktop backend over the internet
  (HTTPS), merging both sides with last-write-wins. Auto-syncs on launch, pull-to-refresh or the
  ⋮ menu re-sync on demand. See [Sync](#sync-between-the-apk-and-the-web-app).

---

## Architecture

```
┌──────────────────────────┐        ┌───────────────────────────────────────┐
│  React + MUI frontend    │  /api  │  Spring Boot backend                  │
│  (Vite dev :5173 or      │───────▶│  controllers → services → JPA         │
│   served from jar :8080) │        │  H2 file DB (backend/data/savings)    │
└──────────────────────────┘        │  Frankfurter/ECB rates (cached)       │
                                    └───────────────────────────────────────┘
```

- In **development** Vite runs on port 5173 and proxies `/api` calls to Spring Boot on port 8080.
- In **production** the built frontend is copied into the backend jar's static resources and
  everything is served from `http://localhost:8080`.
- In the **Android APK** the same frontend build is bundled into a WebView. A small JavaScript
  bridge (`window.AndroidBridge`) tells `api.ts` to route every `/api` operation to
  `offlineBackend.ts` instead of the network, so the app works without the Spring Boot server.
  The optional sync feature (`sync.ts`) later exchanges the on-device data with a reachable
  server over HTTPS (`POST /api/sync`) when the user has configured one:

```
┌────────────────────────────────────────────┐
│ Android WebView (assets/www)               │
│  React + MUI UI ──▶ api.ts                 │
│                     ├─ window.AndroidBridge?│
│                     │    ├─ offlineBackend  │  localStorage entries
│                     │    │                  │  SheetJS CSV/XLSX
│                     │    │                  │  Frankfurter rates (cached)
│                     │    └─ bridge.saveFile ─▶ Downloads/Savings Tracker
│                     └─ /api/* (browser / Spring Boot jar)
└────────────────────────────────────────────┘
```

## Project structure

```
savings_tracker/
├── run.ps1                    One-command local runner (dev or -Prod)
├── build-android.ps1          Builds the standalone Android APK into dist/
├── README.md
├── .gitignore / .gitattributes / .editorconfig
├── android/                   Android WebView shell (Gradle project)
│   ├── settings.gradle, build.gradle, gradle.properties
│   ├── gradlew / gradlew.bat + gradle/wrapper/
│   ├── keystore.properties.example
│   └── app/
│       ├── build.gradle, proguard-rules.pro
│       └── src/main/
│           ├── AndroidManifest.xml
│           ├── java/com/savings/tracker/
│           │   ├── MainActivity.java        WebView host, asset loader, insets, file chooser
│           │   └── WebAppBridge.java        JS bridge: isAndroidApp, setTheme, saveFile
│           └── res/                         themes, colours, adaptive + PNG launcher icons
├── backend/
│   ├── pom.xml                Maven build (Spring Boot, JPA, H2, Apache POI)
│   └── src/
│       ├── main/java/com/savings/tracker/
│       │   ├── SavingsTrackerApplication.java
│       │   ├── config/WebConfig.java              CORS configuration
│       │   ├── domain/                            Entry entity + enums
│       │   ├── repo/EntryRepository.java          Queries + grouped summary projection
│       │   │   └── GroupTotal.java
│       │   ├── service/
│       │   │   ├── CurrencyService.java           EUR-based rates, cached + fallback table
│       │   │   ├── EntryService.java              CRUD, conversion, summary
│       │   │   ├── ImportExportService.java       cashflow + entries CSV/XLSX
│       │   │   └── SyncService.java               two-way merge with the APK (LWW)
│       │   └── web/                               REST controllers, DTOs, error handling
│       ├── main/resources/application.yml         Config with env-var overrides
│       └── test/java/com/savings/tracker/
│           ├── service/
│           │   ├── EntryServiceTest.java          CRUD, filters, summary, validation
│           │   ├── ImportExportServiceTest.java   cashflow/entries import & export
│           │   └── SyncServiceTest.java           LWW merge, tombstones, overwrite
│           └── web/
│               ├── ApiExceptionHandlerTest.java   400/404 error mapping
│               └── SyncControllerTest.java        sync token check
└── frontend/
    ├── index.html, vite.config.ts, tsconfig.json, package.json
    ├── tests/                        Node test suites (no network, mocked bridge)
    │   ├── offlineBackend.test.ts    Android on-device backend
    │   └── sync.test.ts              Sync client + settings
    └── src/
        ├── App.tsx            Root component: state, theme, language, layout
        ├── api.ts             Typed REST client (routes to offlineBackend in the APK)
        ├── offlineBackend.ts  On-device backend for Android: localStorage, SheetJS, rates
        ├── sync.ts            APK↔server sync client (settings, POST /api/sync, merge)
        ├── usePullToRefresh.ts Pull gesture in the APK that triggers a sync
        ├── android.d.ts       Types for the window.AndroidBridge JavaScript interface
        ├── analytics.ts       Monthly trend + category aggregation for charts
        ├── format.ts          Currency symbols, money/amount/date formatting
        ├── i18n.tsx           Translations (en, nl, de, fr, es) + language detection
        ├── theme.ts           Minimal light/dark Material UI theme
        ├── types.ts           Shared domain types
        └── components/        AmountCard, TypeToggle, CategorySelect, SummaryBar,
                               HistoryList, Dashboard, TrendChart, CategoryBars,
                               EditEntryDialog, ImportExportMenu, LanguageMenu,
                               SyncDialog, ThemeToggle
```

---

## Quick start

Requirements: **Java 17+**, **Maven 3.9+**, **Node 18+** (with npm).

```powershell
# Development: backend :8080 + Vite :5173 with hot reload, opens the browser
.\run.ps1

# Production build served from a single jar at http://localhost:8080
.\run.ps1 -Prod

# Rebuild the frontend and jar from scratch, then run in production mode
.\run.ps1 -Prod -Rebuild

# Do not open a browser automatically
.\run.ps1 -NoBrowser
```

If PowerShell blocks the script:

```powershell
powershell -ExecutionPolicy Bypass -File .\run.ps1
```

The script checks that the required tools exist, refuses to start if port 8080 (or 5173 in dev
mode) is in use, installs frontend dependencies on first run, and in dev mode stops both child
processes when either exits. In `-Prod` mode it packages the jar if it is missing (or always with
`-Rebuild`) and then runs it in the foreground.

### Prebuilt releases

The APK and the production jar are also published on
[GitHub Releases](https://github.com/MREnriza/savingstracker/releases):
v1.0.0 ships `SavingsTracker-1.0.0.apk` and `savings-tracker-backend-1.0.0.jar`.

### Manual commands

```powershell
# Backend (port 8080)
cd backend
mvn spring-boot:run

# Frontend dev server (port 5173, proxies /api to :8080)
cd frontend
npm install
npm run dev

# Backend tests
cd backend
mvn test
```

### Production jar manually

```powershell
cd frontend
npm run build

# copy the build into the backend's static resources
Remove-Item ..\backend\src\main\resources\static -Recurse -ErrorAction SilentlyContinue
New-Item -ItemType Directory ..\backend\src\main\resources\static | Out-Null
Copy-Item dist\* ..\backend\src\main\resources\static -Recurse

cd ..\backend
mvn -DskipTests package
java -jar target\savings-tracker-backend-1.0.0.jar
```

---

## Android app

The APK is a self-contained WebView wrapper: the React UI, its assets and the on-device
backend are all packaged inside the app, so no Spring Boot process or network connection is
needed. Entries are stored in the WebView's `localStorage` (`savings-tracker-data-v1`), and
rates are refreshed from Frankfurter when online with the same 42-currency fallback table as
the server (cached under `savings-tracker-rates-v1` for 6 hours, retrying after 15 minutes
when offline).

### Building

Requirements: **Node 18+**, **Java 17+**, and an **Android SDK** with platform 35 and
build-tools 35.0.0 (34+ also works). If the SDK is not at `%LOCALAPPDATA%\Android\Sdk`, set
`ANDROID_HOME` (or `ANDROID_SDK_ROOT`). The Gradle wrapper downloads Gradle 8.11.1 and the Android
Gradle Plugin on first use.

```powershell
# Build: tests → frontend build → copy assets/www → Gradle assembleRelease → dist\SavingsTracker-1.0.0.apk
.\build-android.ps1

# Skip tests or build a debuggable variant
.\build-android.ps1 -SkipTests
.\build-android.ps1 -Debug
```

The script writes the machine-specific `android/local.properties`, runs `npm test` and
`npm run build` in `frontend/`, copies `frontend/dist` to
`android/app/src/main/assets/www/`, and runs `gradlew.bat assembleRelease`. The resulting APK
is copied to `dist\SavingsTracker-1.0.0.apk` (or `dist\SavingsTracker-1.0.0-debug.apk` with
`-Debug`).

### Signing

`assembleRelease` uses `android/keystore.properties` when it exists; otherwise it falls back to
the local debug signing key so the APK is still installable for personal use. To sign with your
own key, copy `android/keystore.properties.example` to `android/keystore.properties` (ignored by
git) and fill in `storeFile` (relative to `android/`), passwords and alias. Keep that keystore
somewhere safe: Android only allows in-place updates signed with the same key.

### Install

Copy the APK to the device and open it (allow "Install unknown apps" for the file manager), or
with USB debugging enabled:

```powershell
adb install -r dist\SavingsTracker-1.0.0.apk
```

### Behaviour and differences from the web app

- **Same UI:** save/import/export flows, charts, languages, dark mode and edit/delete dialogs
  come from the same frontend build.
- **On-device backend:** `offlineBackend.ts` mirrors the Java services for CRUD, sorting,
  validation, HALF_UP rounding, summary totals, currency normalisation and import/export
  layouts. CSV/XLSX parsing and writing uses SheetJS (loaded lazily, only for import/export).
- **Exports:** written to `Downloads/Savings Tracker/` via MediaStore on Android 10+ (no storage
  permission needed). On Android 7–9 they go to the app-specific external Downloads folder. The
  UI shows the saved path in a snackbar.
- **Imports:** the file picker accepts `.csv`, `.xlsx` and `.xls` through the system document
  picker (`ACTION_GET_CONTENT`); files are read locally and added to the device database.
- **System integration:** the page is served on the virtual HTTPS origin
  `https://appassets.androidplatform.net` via `WebViewAssetLoader` (no cleartext traffic),
  status/navigation bars and display cutouts are handled edge-to-edge and follow the in-app
  theme toggle, and external links open in the browser.
- **Scope / limitations:** data lives on the device and is only shared with the desktop
  database through the optional sync feature (see [Sync](#sync-between-the-apk-and-the-web-app));
  without a configured sync server, uninstalling the app or clearing its storage deletes the
  entries, so export a backup periodically. There is no Google Sheets sync (the API is not
  available offline). Cleartext HTTP is disabled and only HTTPS is permitted. Minimum Android
  version is 7.0 (API 24).

---

## Sync between the APK and the web app

The APK and the web app can share one dataset. The Spring Boot server stays the hub (it owns
the H2 database); the phone syncs with it over the internet whenever it is reachable, and keeps
working fully offline in between.

### How it works

- Every entry carries a stable `syncId` (UUID) next to its local numeric id, so the same entry is
  recognised on both sides. Deletions become **tombstones** (`deleted = true`) that stay stored
  so they can propagate; lists, totals and exports ignore them.
- One sync is a full-state exchange: the APK uploads everything it has (tombstones included) to
  `POST /api/sync` and receives the complete server dataset back. Both sides merge by
  **last write wins** on `updatedAt` (equal timestamps keep the server copy), which converges
  deterministically. Amounts and EUR values are copied verbatim, so historical totals never
  change due to a sync.
- Sync only accepts **HTTPS** server URLs: inside the WebView the page is served from an HTTPS
  origin, so plain HTTP would be blocked as mixed content.
- In the APK, sync runs automatically on launch (silently skipped when unreachable), on
  pull-to-refresh and from the ⋮ → **Sync with server** dialog (Sync now, or *Replace server
  data* to overwrite the server with this device's dataset). In the browser build the refresh
  button simply reloads from the API.

### Exposing the server for free

The desktop must be reachable from the phone, with no paid hosting required. Recommended:
[Tailscale](https://tailscale.com) (free personal plan) on both the PC and the phone, then
serve the backend on your tailnet with HTTPS:

```powershell
# once, with the backend running on :8080
tailscale serve --bg http://localhost:8080
```

Tailscale prints a URL like `https://my-pc.tail1234.ts.net` - enter that (plus your sync token,
see below) in the APK's sync dialog. It works on any network the phone is on, since Tailscale
connects the devices directly or through a relay. Alternatives that also work: an ngrok free
static domain or a Cloudflare quick tunnel (both give an HTTPS URL). If you already have a
domain or a server, deploying the jar there works too.

Set a shared secret before exposing the backend, so a leaked URL cannot read or write your data:

```powershell
$env:SYNC_TOKEN = "a long random value"   # same value in the APK sync dialog
.\run.ps1
```

The token protects `/api/sync` only. With Tailscale the whole app is already restricted to your
tailnet, so the token is defence in depth; with a public tunnel, note that the other `/api`
endpoints are not token-protected.

### First sync

The first sync unions both datasets. If the same entries already exist on both sides (for
example after importing the same file twice), they have different sync ids and would appear
twice - export a backup first, then use *Replace server data* in the sync dialog (or clear one
side) for a clean start.

### Conflict caveats

Last-write-wins uses the device clocks: a phone with a badly wrong clock can make an old edit
beat a newer one. Entries are otherwise never lost: an edit newer than a delete resurrects the
entry, and a delete newer than an edit removes it.

---

## Configuration

`backend/src/main/resources/application.yml` reads everything from environment variables with
local-development defaults. **Override these in your environment; never commit real credentials.**

| Variable | Default | Purpose |
|---|---|---|
| `SERVER_PORT` | `8080` | HTTP port of the backend |
| `DB_URL` | `jdbc:h2:file:./data/savings;AUTO_SERVER=TRUE` | JDBC URL; relative to the backend working directory |
| `DB_USERNAME` | `sa` | Database user |
| `DB_PASSWORD` | *(empty)* | Database password |
| `H2_CONSOLE_ENABLED` | `true` | Enable `/h2-console`; set to `false` for shared deployments |
| `CORS_ALLOWED_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173,https://appassets.androidplatform.net` | Comma-separated origins allowed to call `/api/**` from a browser (the last one is the APK's WebView origin) |
| `SYNC_TOKEN` | *(empty)* | Shared secret required by `POST /api/sync` when set (sent by the APK as `X-Sync-Token`); empty disables the check |

The H2 web console (local development only) is at `http://localhost:8080/h2-console` using the
configured JDBC URL, username and password. File uploads for import are limited to 10 MB
(`spring.servlet.multipart` in `application.yml`).

## Performance notes

The dataset is normally small, but the hot paths are written so they stay fast as it grows:

- **Listing entries** filters by type/date and applies the row limit in the database through JPA
  Specifications with a single ordered query (`date DESC, createdAt DESC, id DESC`), instead of
  loading and sorting the whole table in Java. Composite indexes on `(entry_date, created_at, id)`
  and `(type, entry_date, created_at, id)` cover the ordering and the optional type filter.
- **Summary totals** are computed by one grouped SQL query returning at most five rows (one per
  type/category), rather than hydrating every entity.
- **Deletes** load the entity once and flag it as a sync tombstone instead of removing it, so the
  deletion can propagate to the other device on the next sync.
- **Exchange rates** use double-checked locking: lookups hit a volatile cache without taking a
  lock, and only an expired cache enters the synchronized network refresh.
- **Cashflow export** buckets entries in a single pass into a `TreeMap` keyed by month, keeping
  the distinct months ordered without a database sort or a sort over all entries.
- **Frontend:** `Intl.NumberFormat`/`Intl.DateTimeFormat` instances are cached per locale,
  monthly chart buckets are derived directly from ISO date strings in a single O(N) pass with no
  `Date` allocation or sort, currency options and chart aggregates are memoised, and the history
  list, summary, dashboard and charts are wrapped in `React.memo` so typing in the amount field
  does not re-render them. The Android offline backend keeps the parsed `localStorage` database
  cached until the stored JSON changes (so listing and summary do not each re-parse it) and loads
  SheetJS lazily only for spreadsheet import/export.

---

## Data model

Each `Entry` row has:

| Field | Notes |
|---|---|
| `id` | Auto-increment primary key |
| `syncId` | Stable UUID shared across devices by the sync protocol (generated for existing rows on first start) |
| `deleted` | Sync tombstone: hidden from lists, totals and exports but kept so deletions propagate |
| `date` | Day of the entry (`yyyy-MM-dd`); cashflow imports use the 1st of the month |
| `type` | `INCOME` or `EXPENSE` |
| `category` | `RENT`, `GROCERIES`, `TRANSPORT`, `OTHER`; always `null` for income |
| `amount` | Positive amount in the entry's currency |
| `currency` | ISO-4217 code, default `EUR` |
| `exchangeRate` | Units of `currency` per 1 EUR when the entry was saved |
| `amountEur` | Converted EUR value (`amount / exchangeRate`, 4 decimals) |
| `note` | Optional text |
| `createdAt` / `updatedAt` | Timestamps |

**All totals and charts use `amountEur`**, so historical entries keep their value when exchange
rates change later.

- **Net saved / lost** = total income − total expenses. Positive means money was saved.
- **Expense categories** follow the original spreadsheet: Rent, Groceries, Transport, Others.

---

## Currency conversion

- Rates are **EUR-based** and come from the free ECB feed via
  [Frankfurter](https://frankfurter.dev) (`https://api.frankfurter.dev/v1/latest?from=EUR`).
- Rates are cached in memory for 6 hours; after a failed refresh the backend retries after
  15 minutes. A built-in reference table of 42 currencies keeps the app fully usable offline.
- Currency codes: EUR, USD, GBP, CHF, JPY, CAD, AUD, NZD, CNY, HKD, SGD, KRW, INR, IDR, MYR, PHP,
  THB, VND, QAR, SAR, AED, ILS, TRY, PLN, SEK, NOK, DKK, CZK, HUF, RON, BGN, ISK, BRL, MXN, ZAR,
  EGP, NGN, PKR, BDT, TWD, KZT, UAH.

---

## Import and export

Use the **⋮** menu in the app header. Imported rows are added as new entries (importing the same
file twice duplicates them).

### 1. Flat entries table (CSV or XLSX)

One row per entry, columns:

```csv
date,type,category,amount,currency,rate,amount_eur,note
2025-01-15,EXPENSE,GROCERIES,12.5,EUR,1,12.5,lunch
2025-02-01,INCOME,,100,USD,1.08,92.5926,
```

- `date`: ISO `yyyy-MM-dd`
- `type`: `INCOME` or `EXPENSE`
- `category`: `RENT`, `GROCERIES`, `TRANSPORT`, `OTHER` (required for expenses, empty for income)
- `rate` and `amount_eur` are optional; when empty they are recalculated with current rates.
- Invalid rows are skipped and counted in the import result.

### 2. Cashflow monthly table (XLSX)

The layout of the original spreadsheet:

| Month | Dad / Savings | Other / Income | Rent | Groceries | Transport | Others | Net Saved / Lost |
|---|---|---|---|---|---|---|---|

- Each non-zero cell imports as one aggregated EUR entry dated on the 1st of that month.
  Rent/Groceries/Transport/Others map to the four expense categories; both income columns become
  `INCOME` entries (`Dad / Savings` and `Other / Income` notes).
- Month rows carry no year, so the import asks for the year of the first row and automatically
  rolls into the next year whenever the month sequence wraps (e.g. December → January). A label
  that includes an explicit year (e.g. `Jan 2025`) takes precedence.
- Export re-aggregates entries per month and adds the summary block in columns J–K
  (Total Saved / Lost, Groceries, Transport, Others). Income whose note contains "other" is placed
  under Other / Income, all other income under Dad / Savings.
- The exported `.xlsx` can be uploaded straight to Google Sheets for manual editing.

---

## API reference

Base URL: `http://localhost:8080`. Validation errors return JSON like
`{"status":400,"message":"Validation failed","errors":["field: reason"]}`; other errors return the
same shape without the `errors` list. Malformed JSON, an invalid date and bad query-parameter values
(`type=BOGUS`, `from=yesterday`, …) return `400`; unknown entries and unknown static resources
return `404` without a server error log.

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/entries?type=&from=&to=&limit=` | List entries newest first. `type` = `INCOME`/`EXPENSE`, `from`/`to` ISO dates, `limit` 1–1000 (default 100) |
| `POST` | `/api/entries` | Create an entry; returns `201` with the stored entry |
| `PUT` | `/api/entries/{id}` | Replace an entry |
| `DELETE` | `/api/entries/{id}` | Delete an entry (kept as a hidden sync tombstone); returns `204` |
| `GET` | `/api/summary` | Income, expenses, net and expenses per category (EUR) |
| `GET` | `/api/rates` | `{"base":"EUR","rates":{"EUR":1,"USD":1.08,...}}` |
| `POST` | `/api/import?layout=auto\|cashflow\|entries&startYear=` | Multipart upload (`file` part) |
| `GET` | `/api/export?layout=entries\|cashflow&format=csv\|xlsx` | Download generated file |
| `POST` | `/api/sync` | Exchange the full dataset with the APK (`X-Sync-Token` when `SYNC_TOKEN` is set). Body: `{"entries":[...],"mode":"merge"\|"overwrite"}`; returns all server entries, tombstones included |
| `POST` | `/api/sheets/sync` | Placeholder; returns `501 Not Implemented` |

Example create request:

```json
POST /api/entries
{
  "date": "2026-12-19",
  "type": "EXPENSE",
  "category": "TRANSPORT",
  "amount": 25.5,
  "currency": "USD",
  "note": "train ticket"
}
```

---

## Frontend notes

- **Theme:** `src/theme.ts` builds a minimal flat light/dark theme. The initial mode follows the
  system `prefers-color-scheme`; a manual toggle is persisted under the `localStorage` key
  `color-mode`.
- **Language:** `src/i18n.tsx` holds the dictionaries and detection logic. The first visit uses
  `navigator.language`; a manual choice is persisted under the key `language`.
- **Backend selection:** `api.ts` calls `isAndroidApp()` on every request; it returns true only when
  the native bridge exposes both `saveFile` and `isAndroidApp` and `isAndroidApp()` returns true.
  In a normal browser and in the Spring Boot jar it uses `/api/**` exactly as before; only inside
  the APK does it call `offlineBackend.ts`. The Android adapter exposes the same
  list/create/update/delete/summary/rates/import/export semantics, including the 1000-row list cap
  and the summary export block.
- **Refresh and sync:** the header refresh button (browser build) reloads entries, summary and
  rates from the API. In the APK, launch, a pull-to-refresh gesture (`usePullToRefresh.ts`) and
  the ⋮ → *Sync with server* dialog (`SyncDialog.tsx`) run `sync.ts`, which exchanges the local
  dataset with the configured HTTPS server and merges the reply last-write-wins by `updatedAt`.
- **Charts:** `TrendChart` and `CategoryBars` are dependency-free SVG/HTML components fed by
  `analytics.ts` (`monthlyTrend`, `categoryTotals`). The UI loads the newest 1000 entries
  (`limit=1000`), so the charts aggregate those; `/api/summary` totals always cover the full
  database.
- **Layout:** header on top; below it a CSS grid with the entry form and history in the left
  column (420 px) and the dashboard in the right column; one column below the `md` breakpoint.

## Testing

```powershell
cd backend
mvn test
```

The service tests run against an in-memory H2 database with mocked currency rates (no network);
the web test is a standalone MockMvc test:

- `EntryServiceTest` covers newest-first ordering, every list filter, limit clamping, empty and
  populated summary aggregation, the create/update/delete lifecycle (including soft-delete
  tombstones), validation rules and currency normalisation.
- `ImportExportServiceTest` covers cashflow import (auto-detection, totals, year roll-over), CSV
  round-tripping, monthly export aggregation and the exclusion of deleted entries from exports.
- `SyncServiceTest` covers last-write-wins merging, tombstone propagation and resurrection,
  the overwrite bootstrap mode, verbatim amount/rate preservation and invalid-entry skipping;
  `SyncControllerTest` covers the optional shared-secret check.
- `ApiExceptionHandlerTest` covers `400` responses for malformed bodies, invalid dates and bad
  query parameters, plus `404` responses for unknown static resources.

Frontend / Android offline backend tests (Node's built-in test runner with mocked
`localStorage` and `window.AndroidBridge`, no network):

```powershell
cd frontend
npm test
```

- `tests/offlineBackend.test.ts` covers entry CRUD/validation/sorting, summary totals, rate
  caching/refresh/fallback, CSV and XLSX round-trips, cashflow auto-detection and year
  roll-over, the export summary block, native save errors, tombstone handling and the
  last-write-wins sync merge.
- `tests/sync.test.ts` covers the sync settings, HTTPS URL validation, the request the APK
  sends (entries, mode, token header) and the merge of the server reply, including error
  mapping for server and network failures.

---

## Privacy and Git hygiene

- This repository contains **no personal financial data and no credentials**.
- The runtime database (`backend/data/`), H2 files (`*.mv.db`, `*.trace.db`, `*.lock.db`), logs,
  environment files (`.env*`) and keys/certificates are ignored by `.gitignore`.
- Build output (`backend/target/`, `frontend/dist/`, `frontend/node_modules/`,
  `backend/src/main/resources/static/`, root `dist/`, `android/.gradle/`, `android/build/`,
  `android/app/build/`, `android/app/src/main/assets/www/`) is generated and ignored as well.
- Android machine/secret files (`android/local.properties`, `android/keystore.properties` and
  `*.jks`/`*.keystore` keystores) are ignored; never commit them.
- Before committing, check `git status` and never force-add ignored paths or exported spreadsheet
  files containing real transactions.
- `.gitattributes` normalises text files to LF and marks binaries; `.editorconfig` shares basic
  formatting defaults.

## Roadmap / not implemented yet

- Two-way Google Sheets sync via the Sheets API (needs OAuth/service-account credentials and a
  conflict strategy; intentionally left out until then). Use the cashflow XLSX export for now.
- User accounts / authentication: the app is designed for local, single-user use.
