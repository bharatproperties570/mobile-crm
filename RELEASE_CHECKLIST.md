# Bharat Properties Mobile CRM — Production Release Checklist (M16-R2)

## 1. Application & Build Configuration
- **App Name**: Bharat Properties CRM (`bharat-properties-crm-mobile`)
- **Application ID / Bundle ID**: `com.bharatproperties.crm`
- **Declared App Version (`app.json`)**: `1.0.4` (`eas.json` `cli.appVersionSource`: `remote`)
- **Runtime Stack**: Expo SDK `~56.0.14`, React Native `0.85.3`, React `19.2.3`, TypeScript `~6.0.3`
- **EAS Project ID (`app.json`)**: `e4f6775c-5192-495f-a493-6af01be6995c` (owner: `realdeal570`)
- **Production API URL (`eas.json`)**: `https://api.bharatproperties.co/api`
- **Applied Native Patches (`patches/`)**:
  - `expo-av+14.0.7.patch`
  - `react-native-callkeep+4.3.16.patch`
- **Custom Config Plugin**: `./plugins/withCallKeep`

## 2. Automated Verification Gates (Run Before Release)
- [ ] `npm ci` (clean deterministic install from `package-lock.json` + `patch-package`)
- [ ] `npx tsc --noEmit` (must exit `0` with `0` errors)
- [ ] `npm test -- --no-cache --runInBand` (all 17 suites / 101 tests must pass)
- [ ] `git diff --check` (no trailing whitespace or merge conflict markers)
- [ ] `npx expo-doctor` (verify zero duplicate native dependencies; only upstream Hermes V1 notice and SDK 56 minor package version advisory remain)
- [ ] Verify `.quarantine/` contains only archived legacy scripts and is not imported anywhere

## 3. Security & Credential Sign-Off (Mandatory External Actions)
- [ ] **Rotate MongoDB Atlas Password / Connection Credentials**: Legacy credential/scratch artifacts (`test_db_lookups.js`, etc.) are removed from this reconciliation branch (`HEAD`), but Git history prior to this branch still contains historical references. Rotate DB user credentials in MongoDB Atlas and backend `.env`.
- [ ] **Restrict Google Maps API Key**: Remove/rotate any previously committed key in Git history (`AIza...`), inject keys strictly via EAS Secrets / untracked `.env` (`EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_API_KEY` / `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` read by `app.config.js`), restrict the Android key in Google Cloud Console by package (`com.bharatproperties.crm`) + EAS keystore SHA-1 and `Maps SDK for Android` API, and restrict any Places/iOS key by bundle (`com.bharatproperties.crm`) + `Places API` (or proxy Places through backend).
- [ ] **Verify Fail-Closed Production Config**: Confirm `EXPO_PUBLIC_API_BASE_URL=https://api.bharatproperties.co/api` is present in `eas.json` `build.production.env` (`services/api.ts` rejects missing env or unapproved hosts/ports/paths/credentials on startup and request interceptors, with `maxRedirects: 0`).
- [ ] **Confirm Signing Keystore**: Validate production Android keystore via `eas credentials --platform android`.

## 4. Build Format Note (Google Play vs Internal APK)
- Current `eas.json` sets `build.production.android.buildType` to `"apk"`.
- `"apk"` is suitable for internal/enterprise APK sideload distribution.
- **If submitting to Google Play Store**, update `build.production.android.buildType` to `"app-bundle"` (AAB) after Product Owner approval of this branch.

## 5. Backend & Live Interoperability Verification (Staging / Pre-Release QA)
Because mobile-only remediation cannot alter backend routes/deployments, complete these live checks against `https://api.bharatproperties.co/api` (or staging):
- [ ] **Phase 11 Cross-System Documents & Media**: Upload/preview documents across Contact, Lead, Deal, Project, and Inventory (Media category lookup `Document-Category` -> `"Media"` + Image/Video sub-categories), verifying Web <-> Mobile visibility and S3 signed download URL expiry handling.
- [ ] **Authentication & Device Push Registration**: Verify login, `/auth/me` role capability hydration, `/auth/refresh` concurrency on 401, `/auth/logout` revocation, and `POST /auth/register-device` on a physical Android custom dev client.
- [ ] **Android Telephony (Physical Device)**: Verify `react-native-callkeep` + `react-native-call-log` on Android custom dev client (permissions prompt, delta `last_call_sync_ts` deduplication, outcome navigation).
- [ ] **Offline Mutation Queue**: Disconnect network, complete a Call Outcome or Rental Field Inspection/Handover/Visit Stop, reconnect, verify queued SecureStore mutations replay with `X-Idempotency-Key` without duplicate records. All `pending`, `syncing`, `failed`, and `conflict` records are retained zero-loss regardless of age (no silent 7-day age pruning or automatic failed/conflict deletion; new enqueues block at capacity `25` while preserving existing records, and only explicit user actions or logout remove entries).
- [ ] **Rental Field Ops & Contact Reveal**: Verify `/rental/field-command-summary`, inspections, mandate consent/heartbeat, visit tours, move-in/move-out handovers, incentives wallet, and role-gated `contactReveal` on staging.
- [ ] **Backend & Live Execution Details**: See [ENTERPRISE_LIVE_TEST_AND_BACKEND_PLAN.md](./ENTERPRISE_LIVE_TEST_AND_BACKEND_PLAN.md) for executable staging scripts and MongoDB partial unique index plan.
- [ ] **Backend Follow-Up Items**:
  1. Ensure production backend deployment includes `backend/routes/jarvis.routes.js` & `backend/controllers/jarvis.controller.js` parity (verified tracked on backend branch `release/enterprise-filters-2026-12-15` `dff752c4`).
  2. Add a mobile sequence unenroll/pause endpoint if unenroll from mobile is required.
  3. Add server-side `X-Idempotency-Key` enforcement + partial unique index on `POST /api/activities` (`POST /api/bookings/:id/payments` already enforces `idempotencyKey` server-side).

## 6. Release Build Command (DO NOT RUN WITHOUT PO SIGN-OFF)
```bash
eas build --platform android --profile production
```
