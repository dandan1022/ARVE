# ARVÉ — Google Sheets Account & Order Requests

## Current status
The GitHub Pages store has an Account button and a Checkout button in the shopping bag.
They show a setup message until you deploy the Google Apps Script backend and add its URL.
**This is an order-request workflow, not an online payment processor.** Prices and availability are not configured. Do not advertise it as instant payment checkout.

## Connect your exact Google Spreadsheet
1. Open https://docs.google.com/spreadsheets/d/1zMPC6t0kSmj_BpKnuYerJc4Dwh3CJK9Q7QFNrA7unqw/edit
2. In that Google Sheet, select **Extensions > Apps Script**. This creates a script bound to THIS spreadsheet.
3. Replace the starter Code.gs content with the source in this repository: [apps-script/Code.gs](apps-script/Code.gs).
4. Add a new **HTML** file named **Index** (Apps Script displays it as Index.html). Paste [apps-script/Index.html](apps-script/Index.html).
5. Save. From the function dropdown, select **setup**, click Run and grant spreadsheet access. This creates the **Accounts** and **Orders** tabs without deleting other tabs.
6. Click **Deploy > New deployment > Web app**. Set **Execute as: Me** and **Who has access: Anyone**. Deploy and authorize the requested permissions including sending one-time sign-in emails.
7. Copy the URL ending in **/exec** (not the /dev URL).
8. In GitHub, edit [checkout-config.js](checkout-config.js), set `window.ARVE_CHECKOUT_URL = 'YOUR_EXEC_URL';`, commit to `main`.
9. Refresh https://dandan1022.github.io/ARVE/ after GitHub Pages deploys. Test with your own email, confirm the sign-in code, add one shirt, and submit a test order request.
10. Verify the **Accounts** tab has your test account and **Orders** has the request. Delete only your test rows after verification if desired.

## Sheets
**Accounts:** Account ID, Email, Name, Created At, Last Login

**Orders:** Order ID, Created At, Account ID, Email, Customer Name, Phone, Delivery Address, Items JSON, Item Count, Status, Notes

No customer password is stored; customers authenticate using a six-digit email code, and sessions expire after 6 hours. Each order is marked **Pending confirmation**. You must confirm stock, shipping, price and payment manually.

## Important safety limitations
- Avoid publishing your Google Sheet or giving customers access to its rows. The Sheet should remain private to the owner.
- Google Apps Script has execution and email quotas; an email-code login flow can be abused. The included cooldown is only a starting safeguard.
- This is a prototype for a small preorder/order-request workflow, not a production e-commerce authentication/payment system. Before accepting real orders at scale, add anti-abuse controls, privacy policy, stock/pricing validation, and a dedicated security review.
- Do not collect card numbers or bank details in this form. The backend does not process payments.
- This code is provided as a deployment template; **it cannot operate until the owner has deployed and authorized it in their Google account**.
