# Home chores: notes for Claude

Shared household chore app for two people (Carlos and Sofia, spelled with an F). Static PWA on GitHub Pages
(https://lilchoochievert1.github.io/Chores-App/), data in Firebase project `chorey-9000a` (Firestore, Auth, Messaging,
Cloud Functions). **This repo is public: never commit emails, keys or secrets.**

## How the owner likes to work
- Finished changes are **committed, pushed and deployed without asking**; pushing is the only way they check. Still ask before anything destructive.
- Prefers simple, quiet UI. Recommend one option rather than listing many. Their wife prefers ad hoc cleaning, not routines.
- Say "Sofia", never "Sophia". Cat is "Joni" (speech recognition hears "Johnny"; `fixNames` and the household note correct this).

## Layout
- `index.html`, `styles.css`, `rules.js`, `app.js`: the UI shell, styles, shared pure chore rules (`nextDue`, `parseAdd`, priority/slot/step helpers), and app module. State is `S`; writes go through `save/create/complete/setStage`. Tabs: Today, All chores (List/Board), Calendar; one Filter button; Tidy up sheet; voice (mic) in `fill()`.
- `fb.js`: Firebase glue, exposes `window.__fb` and a small db API (with `.where()`/`.get()`). `firebase-config.js`: public web config.
- `sw.js`: service worker (network-first for same-origin shell, cache-first for versioned Firebase SDK & fonts; bump `chores-v5` if caching logic or shell files change). Handles push with Done/Snooze actions.
- `functions/` (Node 22, v2): `index.js` (onTaskWritten, dailyChoreDigest, choreReminders every minute, rollMissedChores), `app.js` (non-Claude RPCs: widgetKey, pushCheck, pushTest, getNote, setNote — no Anthropic secret), `voice.js` (Claude Haiku via `claude-haiku-5-5`, with fallback to `app.js` ops), `widget.js` (Android/Mac widget feed + check-off, authenticated by a random key whose SHA-256 is in `widgetKeys/`), `next.js` (repeat dates, parity-tested against `rules.js` in `test/rules.test.mjs`).
- `android-widget/`: Pixel home-screen widget built **without Gradle** (`sh android-widget/build.sh` writes `widget/chores-widget.apk` and `widget/latest.txt`). It needs Android 12+ (minSdk 31).
- Data: `tasks`, `projects`, `people`, `devices`; private to-dos under `private/{email}/tasks|projects` (the app marks them `priv:true` in memory only); `household/about` note; `widgetKeys/*` (admin SDK only).

- `mac-menubar/`: Mac menu bar app (Swift, `sh mac-menubar/build.sh` installs `~/Applications/Home Chores.app`; only Command Line Tools needed, no Xcode). Same feed as the Android widget; the key is in the Keychain and arrives through the `chorestoday://setup?key=` link from Settings → Mac menu bar → Connect. Widget keys are per account *and* per device kind (`android`, `mac`), so connecting one doesn't disconnect the other. Test hook: `--render out.png [--dark] [--check id]` with `CHORES_FEED`/`CHORES_KEY` env vars.

## Things that are NOT in the repo (this Mac only)
- `functions/.env` (gitignored): `ALLOWED_EMAILS=<the two Google accounts, comma separated>`. Needed to deploy `voice`.
- `ANTHROPIC_API_KEY`: Firebase secret (Secret Manager). Never print it; set with `pbpaste | firebase functions:secrets:set ANTHROPIC_API_KEY --data-file=-`.
- Firestore **rules** are pasted into the Firebase console by hand. The console copy has the real emails and the `/private` block; `firestore.rules` here uses placeholders. After changing rules, tell the owner to paste them.
- `~/.chores-widget.keystore` signs the widget APK. Keep it, or phones must uninstall before updating. If you work on another machine, the first build there makes a new key and the widget needs one uninstall/reinstall.

## Deploy and release
- Site: `git push` to `main` (GitHub Pages). Functions: `npx --yes firebase-tools deploy --only functions` (or `functions:voice`, `functions:widget`). The `firebase` command is not on PATH.
- Widget app changes (layout/behavior on the phone): bump `versionCode` in `android-widget/AndroidManifest.xml`, run `build.sh`, bump the `?v=` on the Install link in `index.html`, commit the APK and `latest.txt`. Phones then show an "Update available" bar. Anything decided on the server (what rows show, check-off rules) needs no APK change.
- The app registers its own service worker; after a deploy the owner may need to close and reopen it once or twice.

## Testing
No test framework. Pattern that has worked: a Python script builds a copy of `index.html` with a mock db/`__fb` and a test script, then headless Chrome (`--dump-dom`, `--virtual-time-budget`) prints PASS/FAIL. Extract the inline script and run `node --check` for syntax. Widget feed/check-off logic can be exercised with a mocked Firestore in Node. The Android emulator in `~/Library/Android/sdk` works for widget UI (use `-avd Medium_Phone_API_37.0`).

## Known quirks
- Time field is a comma list of `morning|afternoon|evening|night` (08/13/18/21) and/or up to two `HH:MM`. Several entries make per-time check-offs (`slotsDone`).
- "Either" is `assignees: []`; "Both" is `mode:'each'`. Repeating chores are only respawned on check-off, or by `rollMissedChores` for timed ones.
- Voice sends the open chores' titles (in the current Home/Personal scope) to Claude so it can match "put X under Y" and "I did X".
- The old test "filler and time removed, Joni fixed" expects a capital F mid-string; it is a known test artifact, not a bug.

## Ideas discussed, not built
Screenshot (email/text) to follow-up chore; "Draft follow-up" button that opens a Claude-written message in Messages/email prefilled (drafting only, never sending, no inbox access); un-nest button; adjustable Morning/Evening times; per-phone hidden categories.
