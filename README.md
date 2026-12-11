# Home chores

A small shared chore tracker for our household: quick add, priority voting, recurring chores,
Today / List / Calendar / Board views. Static site on GitHub Pages; data in Firebase (Firestore)
behind Google sign-in.

## One-time setup

1. **Firebase → Authentication → Sign-in method:** enable **Google**.
2. **Firebase → Authentication → Settings → Authorized domains:** add `lilchoochievert1.github.io`.
3. **Firebase → Firestore Database:** create a database (production mode), open **Rules**, paste
   [`firestore.rules`](firestore.rules), replace the two example addresses with our Google accounts,
   and **Publish**. Only those accounts can read or write anything.
4. **Firebase → Project settings → Your apps → Web app:** copy the config values into
   [`firebase-config.js`](firebase-config.js). They are not secrets.
5. **GitHub → Settings → Pages:** Source = *Deploy from a branch*, Branch = `main`, folder `/ (root)`.
6. Open https://lilchoochievert1.github.io/Chores-App/, sign in, then **Settings (gear) → Import** the
   `chores-export.json` from the Claude version (kept out of this repo on purpose).

On Android: open the site in Chrome → menu → **Add to Home screen** to use it like an app.

## Push notifications (optional)

1. In **Firebase Console → Project settings → Cloud Messaging → Web Push certificates**, generate a key pair and paste the key into `vapidKey` in [`firebase-config.js`](firebase-config.js).
2. Update your Firestore **Rules** in the Firebase Console from [`firestore.rules`](firestore.rules) (adds `devices/{id}` for push tokens).
3. To send background notifications (morning digest + new-assignment alerts), install Firebase CLI, upgrade the project to Blaze if needed, and deploy [`functions/`](functions/index.js):
   ```sh
   cd functions && npm install && cd ..
   firebase deploy --only functions
   ```
4. In the app (installed on your Home Screen on iOS, or on desktop/Android), open **Settings → Notifications → Enable**.

## Files

- `index.html` — the whole app (HTML, CSS, JS).
- `fb.js` — Firebase sign-in, Firestore layer, and push notification registration.
- `sw.js` — Service Worker for offline app-shell caching and Web Push notifications.
- `functions/` — optional Firebase Cloud Functions for assignment alerts and daily morning digests.
- `firebase-config.js` — your Firebase web config and optional `vapidKey`.
- `firestore.rules` — access rules to paste into the Firebase console.
- `manifest.webmanifest`, `icon*.png`, `icon.svg` — home-screen install.
