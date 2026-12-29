# Connecting the phone app to your server

The native Android and iPhone app talks to the same server as the website. These settings let it use
passkeys there. They go in `.env`, all are off by default, and the website works the same with or
without them. After a change, run `docker compose up -d`. A malformed value stops the API from starting,
and its log names the bad entry.

| Setting | What it is |
|---|---|
| `APP_ORIGINS` | Android apps that may create and use passkeys here: `android:apk-key-hash:` plus 43 characters. Separate several with commas. |
| `ANDROID_PACKAGE` | The Android app's package name: `com.transforma.mobile`. |
| `ANDROID_CERT_SHA256` | The SHA-256 fingerprint of the key that signed the Android app, with colons. Separate several with commas. |
| `IOS_APP_IDS` | The iPhone app's full ID, prefix included: `TEAMID1234.com.transforma.mobile`. Copy it from the signed app, see [iPhone](#iphone). Separate several with commas. |

Android passkeys need all three Android settings. The iPhone needs only `IOS_APP_IDS`.

`APP_ORIGINS` is used for passkeys only. Coaching changes are still accepted only with the website's own
address as their `Origin`, and the app sends exactly that.

## Android: get the two values

Read the fingerprint from the keystore that signs the app:

```bash
keytool -list -v -keystore release.keystore -alias YOUR_ALIAS | grep SHA256:
```

The part after `SHA256:` is `ANDROID_CERT_SHA256`. Turn it into the `APP_ORIGINS` value:

```bash
echo 'AB:CD:...' | tr -d ':' | xxd -r -p | openssl base64 -A | tr '+/' '-_' | tr -d '=' | sed 's/^/android:apk-key-hash:/'
```

- If Google Play signs the app, use the fingerprint of the **app signing key** shown in Play Console, not
  the one of your upload key.
- Never put a debug key on a live server. The debug keystore in React Native projects is public, so anyone
  could build an app that your server trusts.

## Android: notifications

The app hears from the server when the trainer sends something, or when a client joins, finishes or swaps a workout, sends a
check-in or misses workouts. Google's Firebase delivers it, for free.

1. In the Firebase console, make a project and add an Android app with the app's package name.
2. `google-services.json` goes into the app when it is built.
3. **Project settings → Service accounts → Generate new private key.** This file is a secret. Put it on the server as
   `data/firebase-key.json`, readable only by its owner, and never into git.
4. Set `FIREBASE_KEY_FILE=/data/firebase-key.json` in `.env` and start the API again.

Without the setting nothing is sent. If the file cannot be used, the log says so and the rest goes on. A client's
message says only that something changed, because it passes through Google and is shown on a locked phone. A trainer's has
the client's name, the name of a finished workout with its number of sets, and the names and days of swapped ones. `GET /api/config` has
`phoneNews: true` when it is on.

| Request | What it does |
|---|---|
| `POST /api/push/phone { token, lang }` | Adds this phone to the person who is signed in, and takes it from anybody else |
| `POST /api/push/phone/remove { token }` | Removes it, before signing out. Signing out everywhere removes all |

## iPhone

Copy `IOS_APP_IDS` from the signed app, on a Mac. It is the `application-identifier` value:

```bash
codesign -d --entitlements - --xml Transforma.app | plutil -p - | grep application-identifier
```

The 10 characters before the first dot are usually your Team ID, but on older Apple accounts they can be
different, so do not type the Team ID from memory.

There is no key hash. An iPhone app's passkey origin is always `https://<RP_ID>`. When the site is served
from that same address, it equals `ORIGIN` and is already accepted.

**If `ORIGIN` is a subdomain of `RP_ID`** (for example `RP_ID=example.com` and
`ORIGIN=https://gym.example.com`), the two differ and the server refuses iPhone passkeys. `APP_ORIGINS`
cannot fix this, as it takes Android entries only. The same happens when `ORIGIN` has a port in it. For
the iPhone app, `RP_ID` must be the exact host in `ORIGIN`. Changing `RP_ID` makes every existing passkey
stop working, so settle this before people sign up.

## What the server publishes

| Address | When it is set |
|---|---|
| `/.well-known/apple-app-site-association` | `IOS_APP_IDS` |
| `/.well-known/assetlinks.json` | both `ANDROID_PACKAGE` and `ANDROID_CERT_SHA256` |

Until then they answer 404. Phones read them from `https://<RP_ID>/`, over public HTTPS and without a
redirect, so a proxy in front must pass them through. Check with:

```bash
curl -i https://gym.example.com/.well-known/assetlinks.json
```

Apple and Google keep copies, so a change can take a while to reach phones.

## What needs a paid Apple account

- **Needs the paid Apple Developer Program:** passkeys on a real iPhone. The app must carry the Associated
  Domains entry `webcredentials:<RP_ID>`, which free Apple accounts cannot sign. TestFlight and the App
  Store need it too.
- **Does not need it:** using the app as a guest, on a simulator or on your own iPhone, and everything on
  Android.
