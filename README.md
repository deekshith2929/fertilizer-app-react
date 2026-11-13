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
- Main modules: Price List (first implementation), Billing (coming soon), Stock Report (coming soon).
- Billing is deferred to a later phase.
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

**Security notes:** The React app never decides whether an email is authorized. Apps Script validates the Google ID token (audience, issuer, expiry and verified email) with Google's tokeninfo endpoint on every API request, then checks the `AuthorizedUsers` sheet. Only ADMIN can approve/replacement and hard-delete operations; USER can read. The OAuth Client ID is not a secret. Never place a client secret, service-account key or shared API secret in React. For higher-scale production, use a dedicated backend with Google's official token-verification library rather than relying on Apps Script/tokeninfo. Test browser CORS/redirect behaviour with your exact deployment and hosting origin before using real data.

Create `.env.local` in the project root (do not commit it):

```env
VITE_API_URL=https://script.google.com/macros/s/YOUR_DEPLOYMENT_ID/exec
VITE_GOOGLE_CLIENT_ID=YOUR_WEB_CLIENT_ID.apps.googleusercontent.com
```

After changing Apps Script code, create a new deployment version or edit the existing deployment to use the new version. After deploying, run `setupSheets()` once: it aligns existing tabs to the declared column order without dropping extra columns, and copies legacy `price` values into `priceExclGst` where that field is empty.

## Current starter implementation

- React/Vite responsive application shell.
- Three top-level modules: Price List, Billing and Stock Report. Billing and Stock Report are marked Coming Soon.
- Price List sub-navigation: Overview, Companies, Product Catalogue, Import & Approval, Price Comparison and Price History.
- Mobile drawer, mobile bottom navigation, responsive page spacing and horizontal scrolling for wide import tables.
- Multi-file Excel/PDF picker.
- Excel `.xlsx` / `.xls` parsing across all worksheets using SheetJS.
- The import page provides a downloadable Excel template with `Product`, `Technical Name`, `Composition`, `Product Unit`, `Pack Size`, `Pack Unit`, `Price Excl GST`, `Price Incl GST`, `GST %`, `MRP` and `Comments` columns. Product and at least one price are required for approval; pack units should be `ML`, `LTR`, `GM` or `KG`.
- The import company selector loads active `companyId` / `companyName` rows from the `Companies` sheet via `listCompanies`; add companies there with `active` set to `TRUE`.
- PDF text extraction using PDF.js. PDF table-to-column mapping is not guessed; extracted text is exposed for review.
- Editable import preview for trade name, technical name, pack size, pack unit, prices including/excluding GST, GST, MRP and comments.
- Import review supports selecting visible rows individually or all at once and discarding selected rows from the current batch before approval. Discarding does not add products to a permanent exclusion list.
- Basic fuzzy filtering of extracted rows.
- Approval action wired to a configurable API adapter; requires a protected API configuration.

## Remaining implementation before production

1. Complete live company management, product catalogue and price-data screens.
2. Finish end-to-end Google OAuth/API deployment testing, including browser CORS and token expiry handling.
3. Implement company-specific column mappings and robust PDF table extraction/OCR for scanned PDFs.
4. Add import review classifications: new, changed, unchanged, discontinued and uncertain technical match.
5. Implement rollback-safe batch approval with permanent price snapshots.
6. Implement company-wise hard delete covering active prices, entire price history and associated import records, with confirmation and strict company scoping.
7. Implement catalogue, comparison, history and company management screens.
8. Add tests, validation, audit/security checks and deployment configuration.

## Suggested spreadsheet tabs

`AuthorizedUsers`, `Companies`, `Products`, `CompanyPrices`, `PriceHistory`, `ImportBatches`, `ImportDetails`.

Company price lists should be stored as versioned batches. A new approved batch replaces only that company's active list while the prior approved list is copied into permanent history. Hard deletion must remove every row belonging to the selected company from active prices, history and associated import records; do not delete shared product master rows if other companies still reference them.
