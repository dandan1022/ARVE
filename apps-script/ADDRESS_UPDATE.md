# Philippines address dropdown update

The sign-up form and checkout use the same address picker:

- Country is preselected as Philippines and has no other options.
- Region narrows the city/municipality list. Province is an optional filter; selecting a city also selects its province when applicable.
- Barangays belong to the selected city/municipality. Changing a parent clears the dependent choices.
- NCR skips the province field. Independent cities and other areas without a province remain selectable.
- House/unit number and street are required typed fields; subdivision/village/building and a four-digit postal code are optional.
- The complete address appears before submission.
- Checkout can use an existing saved address or open the dropdowns to change it. Existing free-text addresses remain usable; new structured addresses prefill when edited.

## Update the existing Google Apps Script deployment

GitHub Pages serves the address picker and location data. The account/checkout form itself is served by the existing Google Apps Script web app. Updating GitHub does not change the deployed Google script.

1. Open the existing ARVÉ Apps Script project attached to its Google Sheet.
2. Replace **Code.gs** with the complete contents of this directory's **Code.gs**.
3. Replace **Index.html** with the complete contents of this directory's **Index.html**. Keep the Apps Script HTML file named **Index**.
4. Save the project.
5. Choose **Deploy → Manage deployments**, select the existing web app, and click **Edit** (pencil).
6. Choose **New version**, add a description such as `Philippines address dropdowns`, then click **Deploy**. Keep the existing execution/access settings and deployment URL.
7. Refresh the ARVÉ website and open Sign up. Check the address dropdowns. The existing checkout-config.js URL does not need to change when the same deployment is updated.

The backend adds **Address Details JSON** in Accounts column L and Orders column O when the application opens. Existing account/order rows are preserved. If either column already contains unrelated data or a different header, the script stops with an explicit error instead of overwriting it.

## Data and runtime

- Location snapshot: Philippine Statistics Authority, PSGC 2026-Q3, as of 30 September 2026, CC BY 4.0.
- Attribution, workbook checksum, original download and pinned mirror: [`../data/ph-addresses/source.json`](../data/ph-addresses/source.json).
- There is one small region index plus one lazily fetched JSON file per region. Files are served from this website; customers do not depend on a third-party location API.
- Failed loads show a retry button. Repeated selections use a shared in-page cache. Postal codes are entered by the customer because the PSGC dataset does not supply delivery ZIP codes.

## Review without creating an account/order

Open [`../address-preview.html`](../address-preview.html) on GitHub Pages. It uses the production address component and does not call the account or order backend.

References:

- PSA PSGC: https://psa.gov.ph/classification/psgc
- Google Apps Script deployments: https://developers.google.com/apps-script/concepts/deployments
- Google HTML-service HTTPS requirements: https://developers.google.com/apps-script/guides/html/restrictions
