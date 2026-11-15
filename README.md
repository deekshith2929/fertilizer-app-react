# Fertilizer Price Desk — responsive React starter

React + Vite starter for a mobile-first fertilizer price-list management application. The project is structured for Google Sheets storage through a Google Apps Script API; it does not use Spring Boot or a traditional database.

## Confirmed product decisions

- React + Vite frontend.
- Google Sheets is the shared data store; Google Apps Script is the lightweight API layer.
- Import Excel and PDF price lists; support multiple files and multiple Excel worksheets.
- One company per replacement batch; other companies' active prices remain unchanged.
- Keep permanent monthly price history when a new list is approved.
- Company-wise deletion is a **hard delete**: delete that company's active prices, all its price history and associated import records. Require an explicit confirmation. Other companies must remain untouched.
- Google account sign-in is scaffolded with Google Identity Services. Apps Script verifies each Google ID token and checks the AuthorizedUsers allowlist. Configure the OAuth Web Client ID and Apps Script deployment before testing.
- Main modules: Price List, Billing and Stock Report.
- Billing includes a product master with required name, company, pack size and category (`Fertilizer`, `Pesticide` or `Other`) fields, plus a non-persistent bill-entry form. The form begins with three editable rows, supports adding/removing rows (minimum one), and allows one-time products with manually entered GST-inclusive rates and GST rates.
- Billing calculation rounds the GST-exclusive unit rate to two decimals, calculates line totals and tax at paise precision, splits CGST/SGST with any remainder paise assigned to SGST, and keeps invoice totals reconciled to the entered GST-inclusive prices. The invoice is held in memory only.
- Stock reports use distinct technical names from Billing Products filtered by Fertilizer or Pesticide category; product creation requires technical names for these categories, with Fertilizer defaulting to its product name. Runtime technical names can also be added without saving. The printable report uses `AGL NO:CTR/33/ADA/FR/2018/22565` for fertilizer and `PL NO:2128/18` for pesticide. Enter opening balance, receipts and sales to calculate available and closing balances. Optional stamp/signature images are held locally in the browser and included in the category-specific print/PDF layout. Quantities use two decimals; stock entries and reports are not saved.
- Mobile-first responsive design with desktop sidebar, mobile navigation drawer, bottom module navigation, horizontally scrollable import tables and touch-sized controls.

## Run locally

```bash
npm install
npm run dev
```

Build:

```bash
npm run build
```

## Responsive behaviour

- 320–380px: compact mobile layout.
- 381–700px: mobile layout with bottom navigation and horizontally scrollable Price List sub-navigation.
- 701–900px: compact desktop/tablet sidebar layout.
- Above 900px: full desktop sidebar and content layout.
- Portrait and landscape are supported; the browser viewport controls layout automatically.

## Google Sheets setup

1. Create a Google spreadsheet and copy its spreadsheet ID.
2. In Google Cloud Console, create/select a project and configure the OAuth consent screen (External for personal Gmail accounts; add your account as a test user while in Testing).
3. Create an OAuth 2.0 Client ID of type **Web application**. Add your local origin `http://localhost:5173` under Authorized JavaScript origins. Add your eventual production site origin after hosting.
4. Copy the client ID. It is public configuration, not a client secret.
5. Open `apps-script/Code.gs` in the Apps Script editor and set `SPREADSHEET_ID` and `GOOGLE_CLIENT_ID` at the top. The Google Client ID must be the same one used by React.
6. Run `setupSheets()` once. It creates any missing tabs and headers, including `AuthorizedUsers`. Your manually created AuthorizedUsers tab is fine if its headers are `email`, `role`, `status`, `createdAt`. Add your exact Google email with role `ADMIN` and status `ACTIVE`.
7. In Apps Script, choose Deploy → New deployment → Web app. Set Execute as **Me** (the spreadsheet owner). Set access to **Anyone** so the browser can reach the endpoint; every protected POST is then required to carry a Google ID token, which the script validates with Google and checks against AuthorizedUsers. Do not treat the URL as a secret. If your account's deployment options do not offer Anyone, stop and review the deployment constraints before proceeding.
8. Copy the deployed Web App URL into `.env.local` as `VITE_API_URL=...` and the OAuth client ID as `VITE_GOOGLE_CLIENT_ID=...`. Restart Vite after changing `.env.local`.
9. Run the React app, sign in with the allowlisted account, and test the `authenticate` action before enabling other operations.

**Security notes:** The React app never decides whether an email is authorized. When login is required, Apps Script validates the Google ID token (audience, issuer, expiry and verified email) with Google's tokeninfo endpoint on every API request, then checks the `AuthorizedUsers` sheet. Only ADMIN can sync products or delete price lists. Setting `LOGIN_REQUIRED` to `FALSE` makes read data public and allows guest product-master changes; setting `HIDE_IMPORT_APPROVAL_DIRECT_URL` to `FALSE` also allows anyone to approve and replace a company's price list without signing in. These settings expose shared data and write actions to anyone who can reach the endpoint; USER accounts still cannot approve/replace or edit products. The OAuth Client ID is not a secret. Never place a client secret, service-account key or shared API secret in React. For higher-scale production, use a dedicated backend with Google's official token-verification library rather than relying on Apps Script/tokeninfo. Test browser CORS/redirect behaviour with your exact deployment and hosting origin before using real data.

Create `.env.local` in the project root (do not commit it):

```env
VITE_API_URL=https://script.google.com/macros/s/YOUR_DEPLOYMENT_ID/exec
VITE_GOOGLE_CLIENT_ID=YOUR_WEB_CLIENT_ID.apps.googleusercontent.com
```

After changing Apps Script code, create a new deployment version or edit the existing deployment to use the new version. After deploying, run `setupSheets()` once: it creates the `Config` and `BillingProducts` tabs, initializes `LOGIN_REQUIRED` and `HIDE_IMPORT_APPROVAL_DIRECT_URL` to `TRUE` if missing, aligns existing tabs to the declared column order without dropping extra columns, fills missing fertilizer technical names from their product names, and copies legacy `price` values into `priceExclGst` where that field is empty. Existing pesticide products must be edited to add their technical names. To allow unauthenticated access, change the Config row to `LOGIN_REQUIRED | FALSE`. Use `TRUE` (or any value other than `FALSE`) to require sign-in; a missing setting defaults to `TRUE`.

The `Config` tab uses the headers `configKey` and `configValue`. Set `HIDE_IMPORT_APPROVAL_DIRECT_URL | TRUE` to hide Import & Approval from unauthenticated users (default), or `HIDE_IMPORT_APPROVAL_DIRECT_URL | FALSE` to show the page and enable guest approval/replacement. This is intentionally public write access when combined with `LOGIN_REQUIRED | FALSE`. These settings are read from Apps Script before the app renders.

## Deploying the frontend to Netlify

1. Connect the project repository in Netlify. Use `npm run build` as the build command and `dist` as the publish directory. Netlify can install dependencies from the committed `package-lock.json`.
2. In **Site configuration → Environment variables**, add `VITE_API_URL` (the deployed Apps Script Web App URL ending in `/exec`) and `VITE_GOOGLE_CLIENT_ID` (the Google OAuth Web client ID). These are Vite build-time variables; trigger a new deploy after adding or changing them. Do not upload `.env.local`; it is ignored by Git.
3. In Google Cloud Console, add the Netlify site origin (and any custom domain origin) to **Authorized JavaScript origins** for the OAuth Web client. Keep `http://localhost:5173` for local development if needed.
4. Deploy the latest Apps Script version separately. Its Web App must be reachable by the frontend. Set the spreadsheet Config rows to `LOGIN_REQUIRED | FALSE` and `HIDE_IMPORT_APPROVAL_DIRECT_URL | FALSE` if guest import and approval are intended.
5. Test the live Netlify URL: load the app, check company/catalog/price data, upload an import, and verify an approval updates the spreadsheet. If browser requests to Apps Script fail with a CORS/network error, Netlify does not proxy those requests; a backend/API proxy with appropriate CORS handling will be needed.

**Public approval warning:** With both Config values set to `FALSE`, anyone who can access the Netlify site can approve and replace a company's active price list through the public Apps Script endpoint. Do not use this configuration for sensitive production data unless unrestricted public price-list changes are explicitly intended.

## Current starter implementation

- React/Vite responsive application shell.
- Three top-level modules: Price List, Billing and Stock Report. Billing and Stock Report are marked Coming Soon.
- Price List sub-navigation: Overview, Companies, Product Catalogue, Import & Approval, Price Comparison and Price History.
- Mobile drawer, mobile bottom navigation, responsive page spacing and horizontal scrolling for wide import tables.
- Multi-file Excel/PDF picker.
- Excel `.xlsx` / `.xls` parsing across all worksheets using SheetJS.
- The import page provides a downloadable Excel template with `Product`, `Technical Name`, `Product Unit`, `Pack Size`, `Pack Unit`, `Price Excl GST`, `Price Incl GST`, `GST %`, `MRP` and `Comments` columns. Product, Technical Name and at least one price are required for approval; pack units should be `ML`, `LTR`, `GM` or `KG`.
- Product identity is stored in one `technicalName` field. When upgrading an existing spreadsheet, deploy the latest Apps Script and run `setupSheets()` once; it merges any old Products-sheet composition values into Technical Name and removes that legacy column.
- The import company selector loads active `companyId` / `companyName` rows from the `Companies` sheet via `listCompanies`; add companies there with `active` set to `TRUE`.
- PDF text extraction using PDF.js. PDF table-to-column mapping is not guessed; extracted text is exposed for review.
- Editable import preview for trade name, technical name, pack size, pack unit, prices including/excluding GST, GST, MRP and comments.
- Import review supports selecting visible rows individually or all at once and discarding selected rows from the current batch before approval. Discarding does not add products to a permanent exclusion list.
- Product Catalogue and Price Comparison load Products, active CompanyPrices and Companies from the live Apps Script API. Product Catalogue can backfill missing Products rows from active price links and saved import details.
- Overview summarizes active companies, current prices, priced products and recent effective prices. Companies lists configured companies and active price counts; deleting a company price list permanently removes its active prices, history and import records while retaining the company entry. Price History provides searchable, company-filterable approved price snapshots; deploy the latest Apps Script to enable its `listPriceHistory` action.
- Basic fuzzy filtering of extracted rows.
- Approval action wired to a configurable API adapter; requires a protected API configuration.

## Suggested spreadsheet tabs

`Config`, `AuthorizedUsers`, `Companies`, `Products`, `BillingProducts`, `CompanyPrices`, `PriceHistory`, `ImportBatches`, `ImportDetails`.

The `BillingProducts` sheet stores the editable billing product master, including GST-inclusive/exclusive prices and a normalized compound key for product name, company and size. Apps Script checks this key under a script lock to prevent duplicate product entries. Billing form line items and bills are not saved.

Company price lists should be stored as versioned batches. A new approved batch replaces only that company's active list while the prior approved list is copied into permanent history. Hard deletion must remove every row belonging to the selected company from active prices, history and associated import records; do not delete shared product master rows if other companies still reference them.
