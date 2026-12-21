# Bharat Properties Mobile CRM — Production Release Checklist (M15)

## 1. Application & Build Configuration
- **App Name**: Bharat Properties CRM (`bharat-properties-crm-mobile`)
- **Application ID / Bundle ID**: `com.bharatproperties.crm`
- **Declared App Version (`app.json`)**: `1.0.4` (`eas.json` `cli.appVersionSource`: `remote`)
- **Runtime Stack**: Expo SDK `56.0.12`, React Native `0.83.4`, React `19.2.0`, TypeScript `~6.0.3`
- **EAS Project ID (`app.json`)**: `e4f6775c-5192-495f-a493-6af01be6995c` (owner: `realdeal570`)
- **Production API URL (`eas.json`)**: `https://api.bharatproperties.co/api`
- **Applied Native Patches (`patches/`)**:
  - `expo-av+14.0.7.patch`
  - `react-native-callkeep+4.3.16.patch`
- **Custom Config Plugin**: `./plugins/withCallKeep`

## 2. Automated Verification Gates (Run Before Release)
- [ ] `npm ci` (clean deterministic install from `package-lock.json` + `patch-package`)
- [ ] `npx tsc --noEmit` (must exit `0` with `0` errors)
- [ ] `npm test -- --no-cache --runInBand` (all 14 suites / 57 tests must pass)
- [ ] `git diff --check` (no trailing whitespace or merge conflict markers)
- [ ] Verify `.quarantine/` contains only archived legacy scripts and is not imported anywhere

## 3. Security & Credential Sign-Off (Mandatory External Actions)
- [ ] **Rotate MongoDB Atlas Password / Connection Credentials**: Legacy `test_db_lookups.js` was removed from `HEAD` (`db7eefc`), but Git history prior to this branch still contains historical references. Rotate DB user credentials in MongoDB Atlas and backend `.env`.
- [ ] **Restrict Google Maps API Key**: Restrict the Android Maps key configured in `app.json` (`expo.android.config.googleMaps.apiKey`) in Google Cloud Console by Android package (`com.bharatproperties.crm`) and the EAS production keystore SHA-1 fingerprint.
- [ ] **Verify Fail-Closed Production Config**: Confirm `EXPO_PUBLIC_API_BASE_URL=https://api.bharatproperties.co/api` is present in `eas.json` `build.production.env` (`services/api.ts` throws on `!__DEV__` if missing and blocks dynamic switching to `localhost`, LAN IPs, or `.loca.lt`).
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
- [ ] **Offline Mutation Queue**: Disconnect network, complete a Call Outcome, reconnect, verify `POST /activities` replays with `X-Idempotency-Key` without duplicate activities.
- [ ] **Backend & Live Execution Details**: See [ENTERPRISE_LIVE_TEST_AND_BACKEND_PLAN.md](./ENTERPRISE_LIVE_TEST_AND_BACKEND_PLAN.md) for executable staging scripts and MongoDB partial unique index plan.
- [ ] **Backend Follow-Up Items**:
  1. Ensure production backend deployment includes `backend/routes/jarvis.routes.js` & `backend/controllers/jarvis.controller.js` parity (verified tracked on backend branch `release/enterprise-filters-2026-12-15` `dff752c4`).
  2. Add a mobile sequence unenroll/pause endpoint if unenroll from mobile is required.
  3. Add server-side `X-Idempotency-Key` enforcement + partial unique index on `POST /api/activities` (`POST /api/bookings/:id/payments` already enforces `idempotencyKey` server-side).

## 6. Release Build Command (DO NOT RUN WITHOUT PO SIGN-OFF)
```bash
eas build --platform android --profile production
```
