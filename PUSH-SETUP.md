# Free staff push notifications with OneSignal (setup)

OneSignal free web push + the free Cloudflare Pages Function. No paid plan.

## 1. OneSignal (done)
App ID in the code: 9654f159-8459-483a-a249-63a3e65de4aa (public).
REST API Key: created in OneSignal > Settings > API keys & IDs. Keep it secret.

## 2. Add the REST key to Cloudflare Pages (one time)
Cloudflare dashboard > Workers & Pages > jsk-creation > Settings > Environment variables
- Name: ONESIGNAL_REST_KEY
- Value: the REST API Key (turn on Encrypt / secret)
Save, then redeploy (Deployments > Retry deployment, or push a new commit).

## 3. Upload the code
Upload the files to the repo and deploy. Important new files at the root:
- OneSignalSDKWorker.js (must stay at the root)
- functions/api/notify.js (the free server part)

## 4. Install and allow on the Samsung A17 (Chrome)
1. Open https://jsk-creation.pages.dev/warehouse.html and log in.
2. Tap "Notifications on karein" in the sidebar and tap Allow.
3. Tap "App install karein" (or Chrome menu > Install app). A home screen icon appears.
4. Open the icon once. Then set Settings > Apps > Chrome > Battery > Unrestricted.

## 5. Test
- Place a test order on the website. The phone should show "Naya order aaya".
- Make an item's stock 0 (through an order or a bill). The phone should show "Out of stock".

## Notes
- Only devices that allowed notifications in the warehouse get the staff tag, so customers never get these alerts.
- Out-of-stock alerts come when the warehouse changes stock (orders, bills). Setting stock to 0 only in the item form does not send an alert.
- The order alert shows the name and total sent by the website, not a verified copy from the database.
