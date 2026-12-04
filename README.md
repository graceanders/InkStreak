# Inkstreak

A writing app with a daily character goal, a live counter while you type, a streak, and reminders.

- Live count and progress bar update on every keystroke.
- Hit the daily goal (default 750 characters) to keep your streak. The goal is adjustable; past days keep the goal they were written under.
- **Streak saves:** write double your goal in one day to earn a save (hold up to 2). If you miss a day, a save is spent automatically and your streak survives. With no saves, a missed day resets the streak.
- **Notifications (Android app only)**, all configurable in Settings: a daily reminder, a streak-at-risk nudge (each with its own time), and instant alerts for streak milestones (3, 7, 14, 30, 100 days and so on), saves earned and saves used. Today's reminders are skipped once you've hit the goal.
- Everything is stored on the device (localStorage). Export to .txt from Settings.

## Signing (do this before your first install)

Android only installs an update over an app when both builds are signed with the same key. Without setup, every build gets a new random key, so each update means uninstalling first, which erases the stored writing.

1. In the repo: **Settings > Secrets and variables > Actions > New repository secret**. Name: `SIGNING_PASSPHRASE`. Value: a long random phrase. Keep a copy in a password manager.
2. **Actions > Create signing key (run once) > Run workflow.** It makes a key, encrypts it with your passphrase, and commits only the encrypted file (`signing/debug.keystore.enc`).
3. **Actions > Build Android APK > Run workflow.** (A push made by a workflow does not trigger other workflows, so start this one yourself this time.)
4. Download `inkstreak.apk` from Releases. Every build from now on is signed with the same key.

If the key step fails with a permissions error: **Settings > Actions > General > Workflow permissions > Read and write permissions**. If you ever lose the passphrase, delete `signing/debug.keystore.enc` and repeat the steps; that costs one reinstall.

## Backup and restore

Settings > Data > **Back up everything** saves a `.json` file with all writing, streak history and settings (not the AI key, document link or secret). On the phone it opens the share sheet so you can save it to Drive, email it to yourself, and so on. **Restore from backup** reads that file: on a phone with no writing it brings back your streak and settings; on a phone that already has writing it merges and keeps the longer text for each day. The app reminds you after 14 days without a backup.
## Where your writing is stored

Only on the device, in the app's private storage (WebView localStorage). There is no account and no server, and the app makes no network requests unless you set up the cloud document or AI connection. It works fully offline. Other apps cannot read it on a normal, non-rooted phone; it is not encrypted, so anyone who can unlock your phone and open the app can read it. Android's own app backup may copy app data to your Google account unless it is switched off in the Android manifest.

## App icon and splash screen

The flame icon and splash screens (light and dark) are generated from the PNGs in `assets/` by `@capacitor/assets` during the Android build. Replace those files to change the artwork.

## Themes

Settings → Appearance has a Light / Dark / Match my phone switch and a choice of color themes: Inkstreak (default), [Catppuccin](https://catppuccin.com) (Mocha / Latte), [Rosé Pine](https://rosepinetheme.com) (Main / Dawn), [Nord](https://www.nordtheme.com) and [Gruvbox](https://github.com/morhetz/gruvbox). Each has a dark and a light version. Nord has no official light palette, so its light version is adapted from the Snow Storm colors. All colors live in `www/themes.css`, so adding a theme is one dark block and one light block.

## Send your writing to a cloud document

Settings → **Cloud document** posts what you write to a webhook URL you provide. Only text written since the last successful send is posted, with a date header the first time each day. Choose when it sends: manually (the **Send to document** button), when you hit your goal, or whenever you leave the app. A **Share** button on the Write tab also hands today's text to any app through the Android share sheet.

For a Google Doc, Settings has step-by-step instructions and a copy-and-paste Apps Script (no Google login or cloud project needed). Zapier, Make or n8n webhooks work too and can forward to Notion, Dropbox, OneDrive and more. The POST body is JSON: `{app, token, date, header, text, total}`. The secret is compared inside your own script, so keep the URL private.

## Streak rules

- A day adds at most 1 to the streak.
- A day earns at most 1 save (write 2x the goal), and you can hold at most 2. A save earned while holding 2 is not banked.
- When a day ends without the goal met, a held save is spent first and the streak is kept. Only with no save does it reset to 0. Today is never judged until it is over.

## Connect your own AI (Tailscale)

The **AI** tab chats with a model you host yourself and can include today's writing as context (Feedback, Give me a prompt, Summarize). AI replies never count toward your streak.

1. Put the phone and the AI server on the same tailnet.
2. In Settings, under **AI connection**, enter the server address, e.g. `http://100.x.y.z:11434`, pick the server type, and enter the model name.
3. Tap **Test connection**.

For Ollama, make it listen on the tailnet: set `OLLAMA_HOST=0.0.0.0` on the server. Tailscale traffic is already encrypted, so plain `http://` is fine. Text goes only to the address you enter.

This works in the Android app. The web version is served over https and the browser blocks calls to an http server, so use the APK for the AI tab.

## Get the Android APK

Every push to `main` builds the APK with GitHub Actions and publishes it to the **latest** release.

1. Open the repo's **Releases** page on your phone and download `inkstreak.apk`.
2. Open it and allow "install unknown apps" for your browser when Android asks.
3. Open Inkstreak, go to Settings, switch on Daily reminders, and allow notifications.

It is a debug-signed build, which is fine for personal use. To make later builds install **over** earlier ones (and keep your writing), set up the signing key first. See *Signing* below.

## Web version

The same app is deployed to GitHub Pages (`https://<your-username>.github.io/<repo>/`). On Android Chrome use **Install app** from the menu. Reminders do not work on the web version because a closed page cannot schedule notifications; use the APK for that.

## Develop

No build step for the web part: edit `www/` and open `www/index.html` (or run `npm run serve`). The Android project is generated in CI by Capacitor (`npx cap add android`), so it is not committed.

To build locally you need Node 22 and JDK 21 plus the Android SDK:

```
npm install
npx cap add android
npx cap sync android
cd android && ./gradlew assembleDebug
```
