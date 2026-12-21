# PostNexa — Security & Meta Compliance Remediation Report

**Project:** PostNexa (`E:\salman khan\PostNexa App`)  
**Live Domain:** `https://app.postnexa.world`  
**Date:** 2026-12-21  
**Reference Audit:** `META-APP-REVIEW-PERMISSION-AUDIT.md`

---

## 1. Issues Identified & Remediated

| # | Issue | Severity | Remediation Implemented |
| :--- | :--- | :--- | :--- |
| 1 | Missing Privacy Policy page | High (Meta Compliance) | Created public `/privacy` page (`app/privacy/page.tsx`) |
| 2 | Missing Terms of Service page | High (Meta Compliance) | Created public `/terms` page (`app/terms/page.tsx`) |
| 3 | Missing Meta Data Deletion Callback & instructions | High (Meta Compliance) | Created `POST /api/webhooks/meta/data-deletion` and public `/data-deletion` status/instructions page |
| 4 | Webhook signature verification bypass when `x-hub-signature-256` or secret is missing | Critical (Security) | Centralized fail-closed HMAC-SHA256 verification in `lib/meta-webhook-security.ts` and applied to Facebook & Instagram webhooks |
| 5 | Instagram Auto DM OAuth callback did not check `consumedAt`/`expiresAt` or mark state consumed | High (Security) | Enforced `userId`, `workspaceId`, `consumedAt === null`, `expiresAt > now`, and atomic state consumption in `app/api/oauth/instagram-auto-dm/callback/route.ts` |
| 6 | Cross-tenant `platformPost` lookup fallback in `refresh-status` | Critical (Tenant Isolation) | Scoped `platformPost.findFirst` to `contentPost: { workspaceId: session.workspaceId }` in `app/api/posts/[id]/refresh-status/route.ts` |

---

## 2. Files Created & Modified

### Created
- `app/privacy/page.tsx` — Production Privacy Policy page.
- `app/terms/page.tsx` — Production Terms of Service page.
- `app/data-deletion/page.tsx` — Public Data Deletion status and instructions page.
- `app/api/webhooks/meta/data-deletion/route.ts` — Meta Data Deletion Callback (`POST`) verifying `signed_request` via HMAC-SHA256, deleting matching Meta `SocialAccount` records, and returning `{ url, confirmation_code }`.
- `lib/meta-webhook-security.ts` — Shared `verifyMetaWebhookSignature()` and `parseAndVerifyMetaSignedRequest()` helpers.
- `tests/meta-compliance-security.test.ts` — 18 automated unit and structural security tests.
- `SECURITY-REMEDIATION-REPORT.md` — This report.

### Modified
- `app/api/webhooks/facebook/route.ts` — Enforced `verifyMetaWebhookSignature()` on `POST` and removed production `GET` verify-token fallback.
- `app/api/webhooks/instagram/route.ts` — Enforced `verifyMetaWebhookSignature()` on `POST` and removed production `GET` verify-token fallback.
- `app/api/oauth/instagram-auto-dm/callback/route.ts` — Enforced `consumedAt`, `expiresAt`, `userId`/`workspaceId` binding, and atomic state consumption.
- `app/api/posts/[id]/refresh-status/route.ts` — Scoped `platformPost.findFirst` fallback to `contentPost: { workspaceId: session.workspaceId }`.

---

## 3. Security Improvements Implemented

1. **Fail-Closed Webhook Verification (`lib/meta-webhook-security.ts`):**
   - Rejects unsigned `POST` requests (`401`) and missing app secrets (`500`) in `NODE_ENV === 'production'`.
   - Uses `crypto.timingSafeEqual` with explicit byte-length equality check to prevent timing attacks and `RangeError` crashes.
   - Preserves local dev testing only when `NODE_ENV !== 'production'` and `ALLOW_UNVERIFIED_DEV_WEBHOOKS=true` (invalid signatures are still rejected even in dev).
2. **Meta Data Deletion Callback (`app/api/webhooks/meta/data-deletion/route.ts`):**
   - Verifies Meta `signed_request` (`HMAC-SHA256`) using `META_APP_SECRET` / `FACEBOOK_APP_SECRET` / `INSTAGRAM_APP_SECRET`.
   - Removes matching `SocialAccount` rows (`FACEBOOK` / `INSTAGRAM`) without exposing customer PII in the response.
3. **OAuth Replay & CSRF Protection (`app/api/oauth/instagram-auto-dm/callback/route.ts`):**
   - Validates `stateHash` via `findUnique`, verifies `userId` and `workspaceId`, rejects expired or already-consumed states, and atomically sets `consumedAt` via `updateMany({ where: { id, consumedAt: null, expiresAt: { gt: new Date() } } })`.
4. **Tenant Isolation (`app/api/posts/[id]/refresh-status/route.ts`):**
   - Eliminated cross-tenant IDOR on `platformPost` lookup by requiring `contentPost: { workspaceId: session.workspaceId }`.

---

## 4. Tests Performed & Results

| Check / Test Suite | Command | Result |
| :--- | :--- | :--- |
| Meta Compliance & Security Tests | `node -r esbuild-register tests/meta-compliance-security.test.ts` | **PASS** (18/18 assertions passed) |
| Existing Security Posture Suite | `node --test tests/security.test.js` | **PASS** (5/5 tests passed) |
| TypeScript Type-Check | `npx tsc --noEmit` | **PASS** (exit code 0) |
| Next.js Production Build | `npm run build` | **PASS** (exit code 0, 85 routes built) |

**Tests not executed:**
- Database-backed integration tests (e.g. `tests/meta-oauth-facebook.test.ts`, `tests/meta-oauth-prisma.test.ts`) were not executed because no live PostgreSQL `DATABASE_URL` is configured in this local environment and database mutations were out of scope.

---

## 5. Exact Public URLs for Meta App Dashboard

- **Privacy Policy URL:** `https://app.postnexa.world/privacy`
- **Terms of Service URL:** `https://app.postnexa.world/terms`
- **Data Deletion Callback URL:** `https://app.postnexa.world/api/webhooks/meta/data-deletion`
- **Data Deletion Instructions URL:** `https://app.postnexa.world/data-deletion`

---

## 6. Remaining Manual Configuration & Unresolved Risks

1. **Production Environment Variables:**
   - Ensure `ENCRYPTION_KEY` (32-char secret), `META_APP_SECRET`, `AUTO_DM_INSTAGRAM_APP_SECRET`, `META_WEBHOOK_VERIFY_TOKEN`, and `AUTO_DM_WEBHOOK_VERIFY_TOKEN` are set in production (never rely on dev fallbacks).
   - Ensure `META_SCOPES` includes `pages_messaging` and `pages_manage_metadata` if Facebook Auto DM is included in App Review.
2. **Meta App Dashboard Configuration:**
   - Configure the Privacy Policy, Terms of Service, and Data Deletion Callback URLs above in Meta App Settings → Basic.
   - Configure webhook callback URLs and verify tokens for Facebook (`/api/webhooks/facebook`) and Instagram (`/api/webhooks/instagram`).
3. **Unresolved Architectural Items (from Audit):**
   - `lib/crypto.ts` retains a non-production fallback key if `ENCRYPTION_KEY` is unset (acceptable for local dev only; must be set in production).
   - Programmatic `/{page-id}/subscribed_apps` and `/me/subscribed_apps` calls are not yet implemented; Page/IG webhook subscriptions must be enabled or added in a future release.
   - `FacebookAdapter.getPostStatus()` and `InstagramAdapter.getPostStatus()` remain stubs returning static/mock metrics.
