# Daninath Laundry — Workflow Management App

React Native (Expo) + Firebase (**Spark plan**) monorepo for a role-based
laundry workflow: Shop → Pickup Boy → Plant → Pickup Boy → Shop → Customer.

**Status: all 9 blueprint phases delivered.**

| # | Phase | Status |
|---|---|---|
| 1 | Project setup | ✅ Monorepo, Firebase wiring, emulator, health check |
| 2 | Auth & roles | ✅ Email/password login, `/users/{uid}` profile + role gate, admin provisioning |
| 3 | Rules + schema | ✅ Full Security Rules + 163 emulator-suite tests, composite indexes |
| 4 | Invoice create + list | ✅ Shop "New Invoice" client-side txn, role-scoped list views, admin shops bootstrap |
| 5 | Pickup flow | ✅ T1/T2/T3/T8/T9 transitions, qty-verify UI, plants admin |
| 6 | Reverse flow + payment | ✅ Plant T4-T7, shop T10/T12/T13, partial `recordPayment` transaction |
| 7 | In-app notifications | ✅ Bell + badge, writer-on-transition, /notifications inbox |
| 8 | Admin reports | ✅ Live queries, on-device rollups, CSV share |
| 9 | Hardening | ✅ Sentry + App Check hooks, counter shop-scope guard, extra rule tests |

What's in the box:

- `app/` — React Native app (Expo dev-client, TypeScript, Paper UI, Query, Zustand).
- `packages/shared/` — Zod schemas, the order state machine, and TS types consumed by the app.
- `firestore.rules` — default-deny baseline, with the only public read being `/system/health`.
- `firestore.indexes.json` — composite indexes the later phases will rely on.
- `firebase.json`, `.firebaserc` — Firebase CLI config + project alias (`daninath-laundary-app`).

> **Spark plan consequences** — no Cloud Functions, no scheduled jobs, no
> FCM pushes between users. All business logic runs client-side and is
> enforced by Firestore Security Rules; notifications are in-app only,
> delivered as Firestore documents your app listens to while open. See
> the blueprint for the full trade-off list.

Business rules, roles, and the full phase plan live in
`../BLUEPRINT_v2_ReactNative_Firebase.md`.

---

## 1. Prerequisites

| Tool | Version | Install |
|---|---|---|
| Node | 20.11+ | https://nodejs.org |
| pnpm | 9.12+ | `npm i -g pnpm` |
| Firebase CLI | 13.23+ | `npm i -g firebase-tools` |
| Android Studio | latest | SDK 34, emulator or device (min API 24 / Android 7) |
| EAS CLI (optional) | latest | `npm i -g eas-cli` |

You need **one Firebase project**: `daninath-laundary-app`. The Spark
(free) plan is enough. Enable Firestore (native mode, region
`asia-south1`), Authentication → Email/Password, and register an
**Android app** with package `com.daninath.laundry`.

## 2. One-time setup

```bash
cd laundry-app
pnpm install
cp .env.example .env            # then fill in the EXPO_PUBLIC_* values

firebase login
firebase projects:list          # verify you can see daninath-laundary-app
firebase use default            # selects the project from .firebaserc
```

Download the Android config from the Firebase console and place it here
(git-ignored):

- `app/google-services.json`

v1 is Android-only. iOS is deliberately out of scope.

## 3. Run the emulator suite

```bash
# from repo root
pnpm build:shared               # compile @laundry/shared once
pnpm emu                        # starts auth + firestore + UI
```

The UI opens at http://localhost:4000.

Ports:

- Auth      9099
- Firestore 8080
- UI        4000

### Seed the `/system/health` doc

The Phase 1 wiring screen reads this public doc to prove end-to-end
connectivity. Create it once via the emulator UI (http://localhost:4000
→ Firestore → Start collection → `system` → doc id `health`):

```json
{
  "name": "daninath-laundary-app",
  "version": "0.1.0",
  "updatedAt": "<server timestamp>"
}
```

Later (production) you can seed it with the CLI:

```bash
# once, in prod
firebase firestore:write system/health '{"name":"daninath-laundary-app","version":"0.1.0"}'
```

## 4. Run the app

In a second terminal:

```bash
pnpm --filter @laundry/app prebuild
pnpm --filter @laundry/app android
```

Open the app. You should see a **"Phase 1 · Wiring check"** screen with a
**"Read /system/health"** button. Tapping it fetches the Firestore doc you
just seeded. That proves:

1. `@laundry/shared` resolves from the app,
2. RN Firebase is wired,
3. Firestore + Auth emulator connections are healthy end-to-end,
4. Security Rules allow the public read.

### About the emulator host

- **Android emulator** → use `10.0.2.2` (the host machine from inside the VM).
- **Physical Android device** on the same Wi-Fi → your machine's LAN IP.

Set this via `EXPO_PUBLIC_EMULATOR_HOST` in `.env`.

## 5. Common tasks

```bash
pnpm typecheck                  # type-check every workspace
pnpm --filter @laundry/shared build

# When rules / indexes change, deploy them to the real project:
pnpm deploy:rules
```

## 6. What's next

The blueprint's 9 phases are all delivered. Concrete next steps for
shipping a v1 release build:

1. **Install the hardening SDKs** that the Phase 9 hooks expect:
   ```bash
   pnpm --filter @laundry/app add @sentry/react-native @react-native-firebase/app-check
   cd app && npx @sentry/wizard@latest -i reactNative -p android
   ```
2. **Enable App Check enforcement** in the Firebase console for Cloud
   Firestore and Auth. Start in monitor mode for ~24 h.
3. **Wire a release keystore** in `app/android/app/build.gradle`. The
   default debug-signed APK is fine for internal sharing only.
4. **Run a Play Store internal-testing release** with the signed
   `.aab`. See `BUILD_APK.md` → *Phase 9 — Production hardening
   checklist* for the full recipe.

See `../BLUEPRINT_v2_ReactNative_Firebase.md` for the full Spark
architecture, Firestore model, and state machine.

## 7. Project layout

```
laundry-app/
├── app/                # React Native (Expo) client
├── packages/
│   └── shared/         # Zod schemas + state machine (used by the app)
├── firestore.rules
├── firestore.indexes.json
├── firebase.json
├── .firebaserc
├── .env.example
├── package.json        # workspace root
└── pnpm-workspace.yaml
```

## 8. Safety notes (Spark-specific)

- Never commit `.env`, `google-services.json`, or service-account JSONs.
  They're in `.gitignore` already.
- Under Spark, **Firestore Security Rules are the only server-side
  guardrail** for state transitions, commission math, counter
  monotonicity, and audit-log append-only semantics. We will test every
  rule against the emulator before accepting it.
- Any malicious user with the APK can inspect the code and attempt to
  bypass logic. Assume that and keep Rules tight. If that risk is not
  acceptable for your operation, the upgrade path is: move to Blaze and
  port the state-transition logic into Cloud Functions. The schemas in
  `@laundry/shared` are designed so this is a mechanical migration.
