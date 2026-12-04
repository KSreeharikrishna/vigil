# Distributing the mobile app

## Free options (no store fees)

**1. Installable web app (iPhone, iPad, Android, desktop).** The website is a Progressive Web App. Open `https://<your domain>/get-app` on any device for one-tap install (Android, Chrome or Edge) or step-by-step instructions (iPhone Safari: Share → Add to Home Screen). It opens full-screen from the home screen, like an app, and always runs the latest version.

**2. Android APK, shared directly.** GitHub Actions builds `vigil.apk` for free on every change to `mobile/` (workflow *Android APK*; the download is under the run's **Artifacts**). To offer it on your site, copy it to `server/data/downloads/vigil.apk`. `/get-app` then shows a **Download Android app** button. You can also send the file over WhatsApp, Drive or email. Recipients allow "install unknown apps" once.
* Set the repository variable `VIGIL_API_URL` (Settings → Secrets and variables → Actions → Variables) so the app opens with your server address.
* Before sharing widely, create a release keystore once and add it as secrets (see the top of `.github/workflows/android-apk.yml`). Android only installs updates signed with the same key. Keep the keystore safe.
  ```bash
  keytool -genkeypair -v -keystore vigil.keystore -alias vigil -keyalg RSA -keysize 2048 -validity 10000
  base64 -w0 vigil.keystore    # value for ANDROID_KEYSTORE_BASE64
  ```

**3. Free Android stores.** The same app can be listed on the **Amazon Appstore** (developer.amazon.com, free account) and the **Samsung Galaxy Store** (seller.samsungapps.com, free). Each wants a signed release APK built with your keystore, the privacy policy URL (`/privacy`), screenshots and a description. Review takes a few days.

**4. Your own iPhone for testing.** With a free Apple ID and a Mac with Xcode, `npx expo run:ios --device` installs the native app on your phone. The install expires after 7 days. For everyone else on iPhone, use the web app (option 1).

## Official stores (paid)

The app in `mobile/` is ready to build with Expo's cloud build service (EAS). You don't need a Mac or Android Studio. Store accounts and submissions have to be in your name, so these steps are yours.

## What you need

| Item | Cost | Notes |
|---|---|---|
| Expo account | Free | expo.dev. Free tier includes a limited number of cloud builds per month. |
| Google Play Console | **$25 one-time** | play.google.com/console. Identity verification takes a few days. New *personal* accounts must run a **closed test with at least 12 testers for 14 days** before they can publish to production. |
| Apple Developer Program | **$99 per year** | developer.apple.com/programs. Approval takes 1 to 2 days for individuals. An organisation account needs a D-U-N-S number. |
| Always-on https server | ~$0–6/month | Reviewers must be able to sign in at any time, so a laptop tunnel won't pass review. See docs/HOSTING.md, option B. |
| Privacy policy URL | Free | Already built: `https://<your domain>/privacy` (edit the contact email in `web/src/pages/Legal.tsx`). |

## Before the first build

1. Edit `mobile/eas.json` and replace `https://REPLACE-WITH-YOUR-DOMAIN` with your server address. The app then opens with it pre-filled.
2. The app ids are `com.ksreeharikrishna.vigil` in `mobile/app.json`. They must be unique in each store and can't change after the first upload.
3. `cd mobile && npm install && npx eas-cli@latest login && npx eas-cli@latest init` (links the project to your Expo account).

## Android (Google Play)

```bash
npx eas-cli@latest build -p android --profile preview      # an .apk you can install on phones right away
npx eas-cli@latest build -p android --profile production   # the .aab for Google Play
```

1. In Play Console, create the app *Vigil* and complete **App content**: privacy policy URL, data safety (see below), content rating, target audience 18+, and ads: none.
2. Upload the first `.aab` by hand under **Testing → Internal testing**. After that, `npx eas-cli@latest submit -p android` uploads new builds (it needs a Google service-account key; EAS walks you through it).
3. Run the closed test (12 testers, 14 days) if your account requires it, then promote the build to **Production**.

## iOS (App Store)

```bash
npx eas-cli@latest build -p ios --profile production   # EAS creates the certificates and profiles for you
npx eas-cli@latest submit -p ios                       # uploads to App Store Connect / TestFlight
```

1. In App Store Connect, create the app with bundle id `com.ksreeharikrishna.vigil`, then fill in the privacy policy URL, App Privacy answers, screenshots (6.7" and 6.5" iPhone, 13" iPad) and description.
2. Test it on TestFlight, then submit it for review. Under **App Review Information**, give a **demo account** that works with an active plan.

### Apple review rules that affect this app

* **Sign in with Apple (guideline 4.8)**: apps that offer Google sign-in generally must also offer Sign in with Apple. This must be added before the iOS submission. It needs your Apple Developer account to configure.
* **Payments (3.1.1)**: the app doesn't sell or link to subscriptions. Accounts without a plan just see a "no active subscription" screen. Keep it that way, or use in-app purchase.
* **Account deletion (5.1.1)**: built in (More → Delete account).
* **Demo access**: reviewers can't use Google with your account. Create a reviewer account on your server and give its details in App Review Information.

## Data safety / App Privacy answers

Data the app collects or shows: **name, email** (account), **photos and videos** (camera footage and snapshots), and **biometric data** (face descriptors, processed on the server for the account owner's security purposes). The data isn't sold, isn't used for tracking or ads, is encrypted in transit (https), and users can request deletion (in the app and on the website).
