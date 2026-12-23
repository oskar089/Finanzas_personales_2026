# Personal Finance 2026

[![Live Demo](https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-222222?style=for-the-badge&logo=github&logoColor=white)](https://oskar089.github.io/Finanzas_personales_2026/)

A Progressive Web App to track personal finances (expenses, income and savings) with local AI features.

> **Note on the live demo:** AI features are optional. In the deployed version you can configure a remote provider (OpenAI, Gemini or Claude) from the AI settings; a local Ollama server only works when you run the app on your own machine.

> **Spanish user manual: [docs/MANUAL.md](docs/MANUAL.md)** — step-by-step guide for the family (Spanish). A short version lives in the app, in the "📖 Guía" tab of the family budget card.

## Family Budget (new)

- **👨‍👩‍👧 Presupuesto familiar** card with four tabs: **Mensual** (fixed, variable and savings shown separately, real vs planned), **Anual** (12 months, yearly totals and plan × 12), **Fondos anuales** and **Guía**.
- Monthly plan per category grouped into Fixed / Variable / Savings / Income ("✏️ Editar plan", reuses the category budgets).
- Pastel doughnut and bar charts for expenses, savings and planned vs real.
- **Payment method** (Efectivo / Banco) on every entry: chosen in the form and changeable from the "Pago" column of the table; exported/imported as the "Método de pago" Excel column (old files still import).
- **Emoji per category**, new default expense categories (Servicios, Educación, Seguros, Impuestos, Mascotas, Ropa, Vacaciones, Regalos y cumpleaños) and custom categories with emoji, group and optional annual fund.
- **Annual savings funds** for once-a-year expenses (insurance, taxes, birthdays...): monthly quota, saved / paid / balance / missing and suggested quota, with an "Apuntar ahorro" form.

## Features

- Add expenses, income and savings with amount, category, subcategory, description and date.
- Edit and delete entries (inline editing for type, category and subcategory).
- View the transaction list ordered by date (most recent first).
- Filter by type, category, search text and **month range** (Desde/Hasta).
- Summary: income, expenses, savings and balance.
- Category distribution charts with type-aware colors (green for income, red for expenses).
- Monthly trend chart.
- Budget management with progress tracking.
- Recurring entries with automatic generation. Months in which the app was not opened are back-filled on the next start, and an entry you edited or deleted is never generated twice.
- AI auto-categorization (Ollama local or OpenAI/Gemini/Claude remote).
- AI financial analysis with recommendations (includes subcategory breakdown).
- Dark mode.
- **Export to Excel (.xlsx)** with formatted columns and totals.
- **Import from Excel (.xlsx/.xls)** with validation. Files larger than 5 MB are rejected before parsing, and a file with more than 10,000 rows is refused.
- **Encrypted at rest**: all data (entries, budgets, recurring, categories and the AI API key) is encrypted with AES-GCM-256 using a passphrase. Stored in the browser (IndexedDB with localStorage mirror). The data stays in your browser; remote AI providers and online services receive only the information needed when you decide to use those features (see the in-app privacy notice).
- **Important**: If you clear browser data, uninstall the app, or lose your passphrase, the data is unrecoverable (the unlock screen offers "Olvidé mi contraseña", which wipes everything after typing BORRAR so you can start over). Export to Excel regularly as backup.
- **Multi-currency support**: 8 currencies (EUR, USD, GBP, ARS, MXN, BRL, JPY, CHF) with EUR as the fixed base. Amounts are always stored in EUR and converted only for display, with manual or live (Frankfurter) exchange rates.
- **PWA install prompt**: install button shown via the `beforeinstallprompt` event (`manifest.json` with `display: standalone` and a Service Worker that precaches assets).
- Service Worker for offline support (network-first for local assets, cache-first for CDN).
- One-click launcher (`start.bat`) for Windows.

## Secure Manual Backup and Restore

- Provide the backup passphrase when importing a backup. It is verified first, without touching your data or the active session: a wrong passphrase is reported in the same dialog and you can simply try again, nothing is locked.
- The app restores only complete snapshots that authenticate successfully.
- If the restore itself fails after the verification, the app stays locked until you reload it and unlock it with your passphrase.
- The confirm button ignores repeated clicks while the passphrase is being verified.

## Tech Stack

- HTML5
- CSS3 + Bootstrap 5.3 (CDN with SRI)
- Vanilla JavaScript (no frameworks, no build step)
- Chart.js 4.x (CDN with SRI)
- SheetJS (xlsx **0.20.3**, vendored locally as `vendor/xlsx.full.min.js`) for Excel export/import
- IndexedDB + localStorage fallback for persistence
- Ollama (local) or OpenAI / Gemini / Claude (remote) for AI features
- Vitest + jsdom + fake-indexeddb for tests

## How to Use

### Option 1: One-click (Windows)

Double-click `start.bat`. It will:
1. Check Node.js and npm
2. Install dependencies if needed
3. Open the app in your browser

### Option 2: Manual

```bash
npm install
node server.js
```

Then open `http://localhost:3000` in your browser.

### Option 3: Direct

Open `index.html` in your browser (some AI features may not work due to CORS).

## AI Features (optional)

Configure a provider in the AI settings. You can use:

- **Ollama** running on `localhost:11434` (local, fully private):

```bash
ollama pull gemma3:4b
ollama serve
```

- **OpenAI, Gemini or Claude** (remote): set the API key and endpoint in the settings. A privacy notice warns you whenever the provider is not a local host. The endpoint must use `https://`; plain `http://` is accepted only for `localhost`, loopback and private-network addresses (for example Ollama on your LAN). The URL is re-checked every time, right before the API key is sent, so an old plain-http setting saved earlier is refused until you correct it.

- **Auto-categorize**: Type a description and click the brain icon to auto-detect the category.
- **Financial analysis**: Click "Analizar" to get AI-powered recommendations based on your spending patterns. The analysis can be cancelled while it runs.

> Performance note: On CPU-only machines (no GPU), responses take 10-20 seconds. The button shows "Pensando..." while waiting and you can cancel an analysis in flight.

## Tests

```bash
npx vitest run        # unit + storage layer (jsdom + fake-indexeddb)
npx playwright test   # E2E smoke (Chromium): setup de passphrase, alta de gasto y persistencia
```

- **418 unit tests** covering pure functions in the `src/` layer (finance, storage, crypto, boot, ai-providers) and storage logic.
- **E2E tests** (`e2e/smoke.spec.js`, Playwright/Chromium): passphrase setup and persistence, recurring entries, AI settings, payment method, annual funds, family budget tabs (including a no-console/CSP-errors check) and the in-app guide.
- CI runs both suites on pushes to `main` and on pull requests to `main` (`test.yml`, read-only permissions).
- GitHub Pages deploys from GitHub Actions (`pages.yml`), only after the unit tests pass, and publishes an explicit whitelist (`index.html`, `styles.css`, `app.js`, `sw.js`, `manifest.json`, `src/` without tests, `icons/`, `vendor/`, `docs/`). Repository settings: Pages source = *GitHub Actions*.

## Design Decisions

- **Single source of truth**: the `entries` array in memory. IndexedDB syncs on every change. The UI re-renders from the array, not from patches.
- **Currency**: EUR base with `es-ES` formatting. Multi-currency is supported by converting EUR to any of the 8 display currencies (amounts are stored in EUR, converted only for display). See `CURRENCIES` in `src/finance.js`.
- **Centralized categories** in `src/finance.js` (`EXPENSE_CATEGORIES` and `INCOME_CATEGORIES`). Custom categories can be added via the UI (with emoji, group and optional annual fund); deleting one asks for confirmation and keeps the movements that used it.
- **Versioned storage key** (`finanzas:gastos:v1`). If the structure changes in the future, it can be migrated by reading `v1` and writing `v2` without breaking old data.
- **Excel export** with text fields neutralized against formula injection.
- **Strict Content-Security-Policy** (meta tag in `index.html`): no `unsafe-inline` for scripts or styles, scripts and styles only from the app itself and the exact pinned CDN paths. Dynamic sizes and colors are set from JavaScript (CSSOM) or CSS classes, never with `style=` attributes.
- **CDN with SRI** (`integrity` + `crossorigin`) so the browser verifies Bootstrap and Chart.js were not altered; SheetJS is vendored locally instead.
- **Golden angle color palette** (137.5 degrees) for unlimited distinct chart colors without repetition.
- **Service Worker**: network-first for local assets (always fresh), cache-first for CDN (fast + offline).

## Possible Future Improvements

- Cloud sync (OneDrive / Google Drive via API). The portable encrypted envelope already supports cross-device recovery: any device with `crypto.subtle` and the passphrase can decrypt a synced blob.
