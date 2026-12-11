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

## Files

- `index.html` — the whole app (HTML, CSS, JS).
- `fb.js` — Firebase sign-in and the small database layer the app uses.
- `firebase-config.js` — your Firebase web config.
- `firestore.rules` — access rules to paste into the Firebase console.
- `manifest.webmanifest`, `icon*.png`, `icon.svg` — home-screen install.
