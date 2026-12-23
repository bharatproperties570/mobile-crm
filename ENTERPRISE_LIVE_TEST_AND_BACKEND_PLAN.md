# Bharat Properties Mobile CRM
# Backend Idempotency, Jarvis Parity & Live Integration Test Plan (M16-R1)

> **Important Scope Notice**: Mocked Jest unit/component/service tests prove mobile-side logic and API request payloads only. None of the live staging/production integration scenarios below have been executed against production data. Run these exclusively against **staging** (never mutate production CRM records).

---

## 1. Backend Idempotency Verification & Implementation Plan

### 1.1 Observed Backend State (Read-Only Evidence)
- **`POST /api/bookings/:id/payments`** (`backend/controllers/booking.controller.js:815–927`):
  - **ENFORCED SERVER-SIDE**. Extracts `req.headers['x-idempotency-key'] || req.headers['idempotency-key'] || req.body.idempotencyKey`. Inside `withMongoTransaction`, checks `(booking.paymentSchedule || []).find(e => e.idempotencyKey === idempotencyKey || e.transactions.some(t => t.idempotencyKey === idempotencyKey))`, returning an idempotent replay (`idempotentReplay = true`) if already stored, plus `409 DUPLICATE_PAYMENT_REFERENCE` on duplicate cheque/NEFT/UPI/DD/RTGS references.
- **`POST /api/activities`** (`backend/controllers/activity.controller.js:1207–1370`, `backend/models/Activity.js`):
  - **NOT ENFORCED FOR CRM OUTCOME POSTS**. `Activity` only has a partial unique index `uniq_activity_webhook_idempotency_key` on `details.webhookIdempotencyKey` (lines 81–88). `addActivity` does not inspect `X-Idempotency-Key` or `idempotencyKey`.
  - Mobile currently protects against client double-taps and duplicate client retries via `activeIdempotencyKeyRef` in `app/outcome.tsx` and the single-flight lock + `X-Idempotency-Key` replay header in `services/offlineQueue.service.ts`. Duplicate protection across client reinstalls or aborted mid-flight requests requires the backend change below.

### 1.2 Backend Implementation Plan (`POST /api/activities`)
1. **Schema Addition (`backend/models/Activity.js`)**:
   - Add optional `idempotencyKey: { type: String, default: undefined }` (not `null`).
   - Add partial unique compound index (zero impact on existing records where `idempotencyKey` is absent):
     ```js
     ActivitySchema.index(
       { createdBy: 1, idempotencyKey: 1 },
       {
         unique: true,
         partialFilterExpression: { idempotencyKey: { $type: 'string' } },
         name: 'uniq_activity_actor_idempotency_key',
       }
     );
     ```
2. **Controller Change (`backend/controllers/activity.controller.js` -> `addActivity`)**:
   - Extract `const rawIdem = req.headers?.['x-idempotency-key'] || req.headers?.['idempotency-key'];` and trim/cap to 128 chars.
   - Inside `withMongoTransaction`, if `rawIdem` is present:
     - Look up existing `Activity.findOne({ createdBy: req.user._id, idempotencyKey: rawIdem }).session(session)`. If found, return `200 { success: true, idempotentReplay: true, data: existing }` without inserting duplicate `OutboxEvent` or firing stage transitions twice.
     - Otherwise attach `activityData.idempotencyKey = rawIdem` before `Activity.create(...)` and handle `err?.code === 11000` by fetching & returning the committed activity.
3. **Migration & Rollback Implications**:
   - **No collection backfill migration required**: the partial index ignores existing documents lacking string `idempotencyKey`.
   - **Dry-run index validation**: verify `db.activities.aggregate([{ $match: { idempotencyKey: { $type: 'string' } } }, ...])` before background index build (`createIndex` with `background: true` / rolling build).
   - **Rollback**: deploy controller without index check -> `db.activities.dropIndex('uniq_activity_actor_idempotency_key')`.
4. **Required Backend Tests**:
   - Parallel `Promise.all` submitting two identical `POST /api/activities` requests with the same `X-Idempotency-Key` -> asserts 1 Activity document + 1 OutboxEvent created, both HTTP responses succeed.
   - Separate requests with different `X-Idempotency-Key` values create distinct activities cleanly.

---

## 2. Jarvis Backend Route Parity Verification
- Checked backend workspace (`release/enterprise-filters-2026-12-15`, `dff752c4`):
  - `backend/routes/jarvis.routes.js` (tracked) and `backend/app.js:510` (`app.use("/api/jarvis", jarvisRoutes)`) mount `/command`, `/confirm/:actionId`, `/session`, `/history`, `/status`, `/speak`, `/voice-config`, `/call-intel`, `/briefing`, `/suggestions`, `/analytics`, `/team-performance`, and `/meeting-notes`.
  - Mobile handles HTTP `404` explicitly (`unsupportedOnServer: true`) on `/jarvis/team-performance` and `/jarvis/meeting-notes` in case any runtime environment lags behind the `dff752c4` backend route commit.
  - Pre-release action: verify the target production backend deployment includes `backend/routes/jarvis.routes.js` and `backend/middleware/auth.js` parity with `release/enterprise-filters-2026-12-15`.

---

## 3. Executable Live Staging Integration Test Plan

Run against **Staging API** (`STAGING_API=https://staging-api.bharatproperties.co/api`) using a dedicated test CRM account (`TEST_JWT`). Never run against production CRM customer records.

### Step A — Automated API Contract Smoke Script (Staging Shell Check)
```bash
export STAGING_API="https://staging-api.bharatproperties.co/api"
export TEST_TOKEN="<staging-jwt>"

# 1. Lookup Media Document-Category contract (P0 check)
curl -sf -H "Authorization: Bearer $TEST_TOKEN" \
  "$STAGING_API/lookups?lookup_type=Document-Category" | grep -q '"Media"' && echo "OK: Media lookup present"

# 2. Jarvis mounted route parity check
for route in /jarvis/status /jarvis/briefing /jarvis/suggestions /jarvis/team-performance; do
  code=$(curl -s -o /dev/null -w "%{http_code}" -H "Authorization: Bearer $TEST_TOKEN" "$STAGING_API$route")
  echo "$route -> HTTP $code"
done

# 3. Booking Payment Idempotency check (staging test booking)
export BOOKING_ID="<staging-booking-id>"
export IDEM="stage-pay-$(date +%s)"
curl -sf -X POST "$STAGING_API/bookings/$BOOKING_ID/payments" \
  -H "Authorization: Bearer $TEST_TOKEN" \
  -H "Content-Type: application/json" \
  -H "X-Idempotency-Key: $IDEM" \
  -d '{"paidAmount":1,"paymentMode":"Cash","remarks":"Staging idempotency test 1"}'
curl -sf -X POST "$STAGING_API/bookings/$BOOKING_ID/payments" \
  -H "Authorization: Bearer $TEST_TOKEN" \
  -H "Content-Type: application/json" \
  -H "X-Idempotency-Key: $IDEM" \
  -d '{"paidAmount":1,"paymentMode":"Cash","remarks":"Staging idempotency test 2"}'
```

### Step B — Manual Device / Hybrid Staging E2E Matrix
| Scenario | Execution Steps | Acceptance Criteria | Status |
|---|---|---|---|
| **1. Phase 11 Upload & Retrieval (5 Entities)** | Upload PDF/image on Contact, Lead, Deal, Project, Inventory (via `upload-media.tsx` + `add-document.tsx`) | Returns HTTP 201 `POST /documents` + 200 `POST /documents/:id/upload`; `metadata.documentCategory` is ObjectId (`"Media"` never sent as raw string); visible in `useDocumentManager` alongside legacy arrays. | LIVE-UNVERIFIED |
| **2. Web -> Mobile Visibility** | Upload Phase 11 doc on Web CRM for each of the 5 entities -> pull-to-refresh mobile detail screen | Appears in mobile unified document list with `source: 'phase11'`. | LIVE-UNVERIFIED |
| **3. Mobile -> Web Visibility** | Upload doc/media from mobile -> open same entity Document Manager in Web CRM | Document & category metadata render in Web CRM Document Collection. | LIVE-UNVERIFIED |
| **4. Signed URL Expiry** | Tap mobile document to call `GET /documents/:id/download`; capture presigned URL expiry window; wait past TTL and tap again | Original URL returns AWS S3 `403 Request has expired`; tapping preview again fetches fresh valid signed URL. | LIVE-UNVERIFIED |
| **5. Push Token Registration & Delivery** | Install staging Android dev-client (`com.bharatproperties.crm`), grant notification permission, login, trigger backend notification | App sends `POST /auth/register-device` with valid Expo push token; tapping delivered push deep-links to `/lead-detail`, `/deal-detail`, or `/activity/[id]`. | LIVE-UNVERIFIED |
| **6. Android CallKeep & Delta CallSync** | Place test inbound/outbound call on physical Android dev-client -> end call -> trigger sync | `CallKeep` listener fires without interval leak; `CallSyncService.syncLogs()` posts only `ts > last_call_sync_ts` calls once and opens outcome prompt with correct `'Outgoing Call'` / `'Incoming Call'` direction. | LIVE-UNVERIFIED |
| **7. Offline Activity Replay** | Turn Airplane Mode ON -> complete call outcome -> reconnect Wi-Fi -> wait for `useOfflineSync` | Outcome enqueues to protected SecureStore (`offline_mut_*`), PII stripped; reconnect sends `POST /activities` with `X-Idempotency-Key` once and clears queue. | LIVE-UNVERIFIED |
| **8. Rental Field Ops & Offline Inspection Replay** | Open Rental Ops hub (`rental-field.tsx`), run an offline inspection/handover/visit update, reconnect Wi-Fi and verify `contactReveal` role check | Role-gated access via `/auth/me`; offline mutation persists in SecureStore with upfront `idempotencyKey`, replays on reconnect, and `RentalAccessGuard` blocks unauthorized roles. | LIVE-UNVERIFIED |
