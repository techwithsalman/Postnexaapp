# PostNexa — Meta Production Readiness Report

**Project:** PostNexa (`E:\salman khan\PostNexa App`)  
**Live Domain:** `https://app.postnexa.world`  
**Audit Date:** 2026-12-21  
**Implementation Status:** Approved Plan Implemented & Verified (Pending Deployment)  
**Prerequisites Reviewed:** `META-APP-REVIEW-PERMISSION-AUDIT.md`, `SECURITY-REMEDIATION-REPORT.md`

---

## 1. Verified Working Components

- **Facebook Login & Page Discovery (`lib/meta-oauth.ts`, `app/api/oauth/meta/*`):**
  - Authorization via `https://www.facebook.com/v23.0/dialog/oauth`, CSRF state (`MetaOAuthState` with `consumedAt` + `expiresAt`), short-to-long-lived token exchange (`fb_exchange_token`), paginated `/me/accounts` Page & linked IG discovery, and workspace-scoped selection (`/accounts/meta/select`).
- **Instagram Login (`lib/instagram-oauth.ts`, `app/api/oauth/instagram/*`):**
  - Authorization via `https://www.instagram.com/oauth/authorize` (`enable_fb_login=0`), CSRF state, short-to-long-lived token exchange (`ig_exchange_token`), `/v23.0/me` profile fetch, and workspace-scoped account persistence.
- **Facebook & Instagram Publishing (`integrations/facebook/index.ts`, `integrations/instagram/index.ts`, `lib/queue/publisher.ts`):**
  - Facebook Page feed, photo, and video publishing (`graph.facebook.com/v23.0`).
  - Instagram image and Reels container creation, adaptive transcoding polling, `media_publish`, and permalink fetch (`graph.instagram.com/v23.0` & `graph.facebook.com`).
- **Webhook Signature & State Security (`lib/meta-webhook-security.ts`, `app/api/webhooks/facebook/route.ts`, `app/api/webhooks/instagram/route.ts`, `app/api/oauth/instagram-auto-dm/callback/route.ts`):**
  - Fail-closed HMAC-SHA256 `X-Hub-Signature-256` verification in production using `crypto.timingSafeEqual`.
  - Atomic `consumedAt` and `expiresAt` validation on Instagram Auto DM OAuth callback.
  - Workspace-scoped `platformPost` lookup in `app/api/posts/[id]/refresh-status/route.ts`.
- **Public Compliance Pages (`app/privacy/page.tsx`, `app/terms/page.tsx`, `app/data-deletion/page.tsx`):**
  - Publicly accessible (not in `middleware.ts` `PROTECTED_ROUTES`), compiled in Next.js production build.

---

## 2. Missing Implementation

1. **Programmatic Webhook Subscriptions (`subscribed_apps`):**
   - **Zero** `subscribed_apps` calls exist anywhere in the codebase. Customer Facebook Pages and Instagram Business accounts are **not** subscribed to webhook events when connected or when Auto DM rules are created.
2. **Facebook Auto DM OAuth Scopes (`lib/meta-oauth.ts` & `wrangler.production.jsonc`):**
   - Default `META_SCOPES` in `lib/meta-oauth.ts:202` is `pages_show_list,pages_read_engagement,pages_manage_posts,public_profile` and `wrangler.production.jsonc` does not set `META_SCOPES`. It is missing `pages_messaging` and `pages_manage_metadata`.
3. **Facebook App-Scoped User ID Storage for Data Deletion:**
   - `lib/meta-oauth.ts` stores Page IDs and IG Business IDs in `SocialAccount.platformAccountId`, but never fetches or stores the Facebook User ID (`GET /me?fields=id`). When Meta sends `signed_request.user_id` (the Facebook App-Scoped User ID) to `/api/webhooks/meta/data-deletion`, `deleteMany({ where: { platformAccountId: payload.user_id } })` will not match Facebook Page records.
4. **Cloudflare Worker Secret Resolution Consistency:**
   - Webhook and Auto DM routes (`app/api/webhooks/facebook/route.ts`, `app/api/webhooks/instagram/route.ts`, `app/api/oauth/instagram-auto-dm/*`) read `process.env.*` directly instead of `getEnv()` from `lib/env.ts` (which checks Cloudflare Worker `cfContext.env` as fallback).
5. **Facebook Auto DM Button Support:**
   - `FacebookAutoDmRule` stores `buttonLabel` and `destinationUrl`, but `sendFacebookPrivateReply()` (`app/api/webhooks/facebook/route.ts:154-174`) only sends plain text `{ message: rule.message }`.

---

## 3. Webhook Subscription Requirements

### A. Facebook Pages (Facebook Auto DM)
- **Required for Auto DM?** **Yes.** Without subscribing each connected Page to `feed`, Meta will not deliver comment webhooks to `/api/webhooks/facebook` for customer Pages.
- **Graph API Endpoint:**
  - Subscribe: `POST https://graph.facebook.com/v23.0/{page-id}/subscribed_apps?subscribed_fields=feed&access_token={pageAccessToken}`
  - Verify: `GET https://graph.facebook.com/v23.0/{page-id}/subscribed_apps?access_token={pageAccessToken}`
- **Required Permissions:** `pages_manage_metadata`, `pages_read_engagement` (plus `pages_messaging` for `POST /{comment-id}/private_replies`).
- **Idempotency & Retry:** Both `GET` and `POST` are idempotent and can be safely called on Page connection (`connectSelectedMetaAccounts`) and retried when creating/enabling a `FacebookAutoDmRule`.

### B. Instagram Business (Instagram Auto DM)
- **Required for Auto DM?** **Yes.** Without subscribing the connected Instagram account to `comments`, Meta will not deliver comment webhooks to `/api/webhooks/instagram`.
- **Graph API Endpoint (Instagram Login flow):**
  - Subscribe: `POST https://graph.instagram.com/v21.0/me/subscribed_apps?subscribed_fields=comments&access_token={autoDmAccessToken}`
  - Verify: `GET https://graph.instagram.com/v21.0/me/subscribed_apps?access_token={autoDmAccessToken}`
- **Required Permissions:** `instagram_business_basic`, `instagram_business_manage_comments` (plus `instagram_business_manage_messages` for `POST https://graph.instagram.com/v21.0/me/messages`).
- **Idempotency & Retry:** Safe to verify and retry during `/api/oauth/instagram-auto-dm/callback` and when creating/enabling an `InstagramAutoDmRule`.

---

## 4. Data Deletion Completeness Findings

Inspected `app/api/webhooks/meta/data-deletion/route.ts`, `app/data-deletion/page.tsx`, `lib/meta-webhook-security.ts`, and `prisma/schema.prisma`:
- **`signed_request` Validation:** Validated via HMAC-SHA256 (`crypto.timingSafeEqual`), checks `algorithm === 'HMAC-SHA256'`, requires non-empty `user_id`.
- **Response Format:** Returns HTTP `200` JSON `{ url, confirmation_code }` matching Meta's Data Deletion Callback specification.
- **Confirmation Code & Status URL:** Generates `del_<16-hex>` HMAC-derived code and returns `https://app.postnexa.world/data-deletion?code=...`. However, the code is **not persisted** in the database, so `/data-deletion?code=...` cannot verify whether a code is genuine or show deletion timestamps.
- **Related Token & Credential Cleanup:** When a `SocialAccount` row is deleted, `prisma/schema.prisma` cascades (`onDelete: Cascade`) to `OAuthToken`, `PlatformPost`, `InstagramAutoDmRule`, `InstagramAutoDmExecution`, `FacebookAutoDmRule`, and `FacebookAutoDmExecution`.
- **Gaps:**
  1. **Facebook User ID Mapping Missing:** Meta sends the Facebook App-Scoped User ID in `signed_request.user_id`, which is not currently stored on `SocialAccount` or `OAuthToken`, so Facebook Pages connected by that user will not be matched by `platformAccountId: payload.user_id`.
  2. **Secret Selection:** `data-deletion/route.ts` checks `META_APP_SECRET`, `FACEBOOK_APP_SECRET`, and `INSTAGRAM_APP_SECRET`, but not `AUTO_DM_INSTAGRAM_APP_SECRET` (if Auto DM uses a separate Instagram app).
  3. **DB Errors & Retries:** Errors return HTTP `500` (allowing Meta to retry), and `deleteMany` is idempotent.

---

## 5. Production Configuration Checklist (Required Environment Variables)

*(Values intentionally omitted; configure via Cloudflare Wrangler Secrets / `wrangler.production.jsonc`)*

| Category | Required Variables | Notes |
| :--- | :--- | :--- |
| **Facebook / Meta OAuth** | `META_APP_ID`, `META_APP_SECRET`, `META_REDIRECT_URI` (or `APP_URL`), `META_SCOPES` | `wrangler.production.jsonc` currently has `META_APP_ID` & `APP_URL`, but is **missing `META_SCOPES`** (needs `pages_show_list,pages_read_engagement,pages_manage_posts,pages_messaging,pages_manage_metadata,public_profile` for FB Auto DM) |
| **Instagram OAuth (Publishing)** | `INSTAGRAM_APP_ID`, `INSTAGRAM_APP_SECRET`, `INSTAGRAM_REDIRECT_URI`, `INSTAGRAM_SCOPES` | `INSTAGRAM_APP_ID` & `INSTAGRAM_REDIRECT_URI` are in `wrangler.production.jsonc`; `INSTAGRAM_APP_SECRET` must be set as a secret |
| **Facebook Webhooks** | `META_APP_SECRET`, `META_WEBHOOK_VERIFY_TOKEN` | Both must be set in production (fail-closed) |
| **Instagram Webhooks** | `AUTO_DM_INSTAGRAM_APP_SECRET` (or `META_APP_SECRET`), `AUTO_DM_WEBHOOK_VERIFY_TOKEN` (or `META_WEBHOOK_VERIFY_TOKEN`) | Must match Meta App Dashboard webhook settings |
| **Instagram Auto DM OAuth** | `AUTO_DM_INSTAGRAM_APP_ID`, `AUTO_DM_INSTAGRAM_APP_SECRET`, `AUTO_DM_INSTAGRAM_REDIRECT_URI` | **Not present in `wrangler.production.jsonc` vars**; must be configured in production for Auto DM connect flow to work |
| **Encryption & Token Storage** | `ENCRYPTION_KEY` (32-char secret), `AUTH_SECRET` / `JWT_SECRET`, `DATABASE_URL` | `ENCRYPTION_KEY` must never use the dev fallback `0123456789abcdef0123456789abcdef` |

---

## 6. Live URL Readiness

- `https://app.postnexa.world/privacy` → `app/privacy/page.tsx` (Public; not in `PROTECTED_ROUTES`; builds cleanly).
- `https://app.postnexa.world/terms` → `app/terms/page.tsx` (Public; not in `PROTECTED_ROUTES`; builds cleanly).
- `https://app.postnexa.world/data-deletion` → `app/data-deletion/page.tsx` (Public; not in `PROTECTED_ROUTES`; builds cleanly).
- `https://app.postnexa.world/api/webhooks/meta/data-deletion` → `app/api/webhooks/meta/data-deletion/route.ts` (Public `POST` endpoint; excluded from `middleware.ts` matcher; builds cleanly).
- **Note:** Live HTTP reachability on `https://app.postnexa.world` cannot be verified until these newly added routes are deployed to production.

---

## 7. Remaining Security & Reliability Risks

1. **Unverified `ENCRYPTION_KEY` in Production:** `lib/crypto.ts:33` falls back to `'0123456789abcdef0123456789abcdef'` if `ENCRYPTION_KEY` is missing; in production it should fail closed or be verified at startup.
2. **Webhook `process.env` vs `getEnv()`:** Direct `process.env` reads in webhook and Auto DM routes may fail to read Cloudflare Worker bindings if `process.env` is not populated in all contexts.
3. **Cross-Workspace Webhook Fallback (`app/api/webhooks/instagram/route.ts:84-131`):** When `entry.id` does not match `platformAccountId`, `resolveAccountByEntryId` iterates all enabled `instagramAutoDmRule`s across workspaces and calls `/me` on each token until it finds a match. Storing the webhook/IGSID ID on connect would avoid cross-workspace scanning and rate-limit overhead.

---

## 8. Exact Recommended Implementation Steps (Pending Approval)

1. **Implement Webhook Subscription Service:**
   - Add `subscribeFacebookPageWebhooks(pageId, pageAccessToken)` (`POST /{page-id}/subscribed_apps?subscribed_fields=feed`) and `subscribeInstagramWebhooks(igToken)` (`POST https://graph.instagram.com/v21.0/me/subscribed_apps?subscribed_fields=comments`) with `GET` verification and safe retry.
   - Invoke them during OAuth connection (`connectSelectedMetaAccounts` and `/api/oauth/instagram-auto-dm/callback`) and when creating/enabling Auto DM rules.
2. **Fix Data Deletion Facebook User ID Mapping:**
   - Fetch `GET /me?fields=id` during Facebook Login (`lib/meta-oauth.ts`) and store `metaUserId` in `OAuthToken.scope` JSON metadata (no DB schema migration required) or a dedicated column, and update `app/api/webhooks/meta/data-deletion/route.ts` to match both `platformAccountId` and `metaUserId` (and check `AUTO_DM_INSTAGRAM_APP_SECRET`).
3. **Use `getEnv()` Consistently:**
   - Replace direct `process.env` reads in `app/api/webhooks/facebook/route.ts`, `app/api/webhooks/instagram/route.ts`, and `app/api/oauth/instagram-auto-dm/*` with `getEnv()`.
4. **Update Production Config (after user approval):**
   - Add `pages_messaging` and `pages_manage_metadata` to `META_SCOPES` and ensure `AUTO_DM_INSTAGRAM_*` and webhook secrets are configured in Cloudflare Workers.
5. **Deploy & Smoke-Test Live URLs:**
   - Deploy to `app.postnexa.world` and verify `/privacy`, `/terms`, `/data-deletion`, `/api/webhooks/meta/data-deletion`, `/api/webhooks/facebook`, and `/api/webhooks/instagram` before submitting Meta App Review.

---

## 10. Senior Security & Meta Platform API Review (2026-12-22)

**Final Verdict: `CONDITIONAL READY`**  
All code, security, and compliance controls are implemented and verified in source code and unit/build checks. Live production readiness is **conditioned on** deploying this build to `https://app.postnexa.world`, setting required Cloudflare Worker secrets, configuring Meta App Dashboard URLs/webhooks, and smoke-testing live Meta Graph API calls.

### Verification Matrix (9 Review Areas)

| # | Review Area | Status | Exact Source Locations | Verification Notes & Untested Scope |
| :- | :--- | :--- | :--- | :--- |
| 1 | Facebook Page webhook subscription & retry/idempotency | **NEEDS MANUAL VERIFICATION** *(Code/Unit: PASS)* | `lib/meta-webhook-subscriptions.ts:44-133`; `lib/meta-oauth.ts:660-668`; `app/api/facebook-auto-dm/route.ts:86-94,117-129` | `GET` check + `POST /{pageId}/subscribed_apps?subscribed_fields=feed` + 3-attempt retry verified via mocked `fetch`. Live Meta Graph API call with real Page token not yet executed. |
| 2 | Instagram comments webhook subscription & retry/idempotency | **NEEDS MANUAL VERIFICATION** *(Code/Unit: PASS)* | `lib/meta-webhook-subscriptions.ts:139-219`; `app/api/oauth/instagram-auto-dm/callback/route.ts:111`; `app/api/instagram-auto-dm/route.ts:114-119`; `app/api/instagram-auto-dm/[id]/route.ts:56-61` | `GET` check + `POST graph.instagram.com/v21.0/me/subscribed_apps?subscribed_fields=comments` + retry verified via mocked `fetch`. Live IG Graph API call not yet executed. |
| 3 | Facebook App-Scoped User ID storage & matching | **NEEDS MANUAL VERIFICATION** *(Code/Unit: PASS)* | `lib/meta-token-service.ts:20`; `lib/meta-oauth.ts:404-415,436`; `app/api/webhooks/meta/data-deletion/route.ts:79-96` | `GET /me?fields=id` stores `metaUserId` in `OAuthToken.scope` JSON. Pre-existing Facebook connections lack `metaUserId` until reconnected; live `/me` OAuth flow not executed here. |
| 4 | Meta Data Deletion Callback, independent FB/IG deletion & code persistence | **NEEDS MANUAL VERIFICATION** *(Code/Crypto: PASS)* | `app/api/webhooks/meta/data-deletion/route.ts:9-139`; `app/data-deletion/page.tsx:10-37`; `lib/meta-webhook-security.ts:75-110` | Checks all 4 Meta secrets, matches IG (`platformAccountId`) and FB (`metaUserId` / `platformAccountId`) independently, and persists codes in `ActivityLog`. Live PostgreSQL execution not run locally. |
| 5 | Cloudflare environment compatibility (`getEnv()`) | **PASS** *(minor non-blocking note)* | `lib/env.ts:18-37`; `app/api/webhooks/facebook/route.ts`; `app/api/webhooks/instagram/route.ts`; `app/api/oauth/instagram-auto-dm/*`; `lib/meta-oauth.ts` | Webhook and Auto DM routes use `getEnv()`. Minor note: `lib/instagram-oauth.ts:37,103` and `lib/meta-token-service.ts:33` still use `process.env` for `INSTAGRAM_SCOPES`/`META_GRAPH_API_VERSION` (with safe defaults). |
| 6 | Facebook & Instagram OAuth scopes | **PASS** | `lib/meta-oauth.ts:202`; `lib/instagram-oauth.ts:102`; `app/api/oauth/instagram-auto-dm/connect/route.ts:56`; `wrangler.production.jsonc:51` | `META_SCOPES` includes `pages_show_list,pages_read_engagement,pages_manage_posts,pages_messaging,pages_manage_metadata,public_profile`; IG Publishing & IG Auto DM scopes preserved. |
| 7 | Webhook signature verification & OAuth replay protection | **PASS** | `lib/meta-webhook-security.ts:15-61`; `app/api/webhooks/facebook/route.ts:34-43`; `app/api/webhooks/instagram/route.ts:37-46`; `app/api/oauth/instagram-auto-dm/callback/route.ts:28-59` | Fail-closed HMAC-SHA256 in production (`401`/`500`), `timingSafeEqual` length guard, and atomic `consumedAt`/`expiresAt` state consumption verified. |
| 8 | Tenant isolation & customer-data security | **PASS** *(remediated 2026-12-22)* | `app/api/posts/[id]/refresh-status/route.ts:43-51`; `app/api/webhooks/instagram/route.ts:79-111`; `app/api/oauth/instagram-auto-dm/callback/route.ts:115-137`; `lib/instagram-auto-dm-identity.ts` | `refresh-status` scoped to `session.workspaceId`; Instagram webhook cross-workspace `/me` scan & self-username match removed; Auto DM OAuth binds & verifies IG identity and webhook fails closed on zero or ambiguous matches. |
| 9 | Production environment variables & Meta Dashboard requirements | **NEEDS MANUAL VERIFICATION** | `wrangler.production.jsonc:40-66`; `.env.example` | Production secrets (`ENCRYPTION_KEY`, `META_APP_SECRET`, `INSTAGRAM_APP_SECRET`, `AUTO_DM_INSTAGRAM_*`, webhook verify tokens) and live Meta Dashboard URLs/webhooks cannot be verified without production access. |

### Remaining Blockers Before App Review Submission
1. **Deploy updated build** to `https://app.postnexa.world` so `/privacy`, `/terms`, `/data-deletion`, `/api/webhooks/meta/data-deletion`, and hardened webhook handlers are live.
2. **Set Cloudflare Worker Secrets** for `ENCRYPTION_KEY`, `META_APP_SECRET`, `INSTAGRAM_APP_SECRET`, `AUTO_DM_INSTAGRAM_APP_ID`, `AUTO_DM_INSTAGRAM_APP_SECRET`, `AUTO_DM_INSTAGRAM_REDIRECT_URI`, `META_WEBHOOK_VERIFY_TOKEN`, and `AUTO_DM_WEBHOOK_VERIFY_TOKEN`.
3. **Configure Meta App Dashboard** with the Privacy Policy, Terms, Data Deletion Callback, and Webhook Callback URLs/verify tokens.
4. **Live Smoke Test** Facebook Page connection + `subscribed_apps` (`feed`), Instagram Auto DM connection + `subscribed_apps` (`comments`), and Meta Data Deletion test request.

---

## 9. Meta App Review Readiness Status

**Status: CONDITIONAL READY (Code-Ready for Deployment & Meta App Review)**

### Implementation Completed (2026-12-21)
- **Webhook Subscriptions (`lib/meta-webhook-subscriptions.ts`):**
  - Implemented `subscribeFacebookPageWebhooks()` (`GET` check + `POST /{pageId}/subscribed_apps?subscribed_fields=feed` with transient retry and sanitized error logging) and wired into `lib/meta-oauth.ts` (`connectSelectedMetaAccounts`) and `app/api/facebook-auto-dm/route.ts` (`POST` & `PATCH`).
  - Implemented `subscribeInstagramWebhooks()` (`GET` check + `POST https://graph.instagram.com/v21.0/me/subscribed_apps?subscribed_fields=comments` with transient retry) and wired into `app/api/oauth/instagram-auto-dm/callback/route.ts`, `app/api/instagram-auto-dm/route.ts`, and `app/api/instagram-auto-dm/[id]/route.ts`.
- **Facebook User ID & Data Deletion (`lib/meta-oauth.ts`, `lib/meta-token-service.ts`, `app/api/webhooks/meta/data-deletion/route.ts`, `app/data-deletion/page.tsx`):**
  - Added `metaUserId` to `MetaTokenMetadata`, fetched `GET /me?fields=id` in `discoverMetaAccounts()`, and stored it in `OAuthToken.scope` JSON metadata without a DB migration.
  - Updated `data-deletion/route.ts` to verify `signed_request` against `META_APP_SECRET`, `FACEBOOK_APP_SECRET`, `INSTAGRAM_APP_SECRET`, and `AUTO_DM_INSTAGRAM_APP_SECRET`, match Instagram and Facebook accounts independently, and persist confirmation codes in `ActivityLog` (`action: 'META_DATA_DELETION'`).
  - Updated `app/data-deletion/page.tsx` to look up persisted confirmation codes in `ActivityLog`.
- **Environment Compatibility (`getEnv()`):**
  - Standardized webhook and Instagram Auto DM routes (`app/api/webhooks/facebook/route.ts`, `app/api/webhooks/instagram/route.ts`, `app/api/oauth/instagram-auto-dm/connect/route.ts`, `app/api/oauth/instagram-auto-dm/callback/route.ts`, `lib/meta-oauth.ts`) to use `getEnv()` from `lib/env.ts`.
- **Meta OAuth Scopes:**
  - Updated default `META_SCOPES` in `lib/meta-oauth.ts`, `.env.example`, and `wrangler.production.jsonc` to include `pages_messaging` and `pages_manage_metadata` while preserving all existing scopes.

### Changed Files
- Created: `lib/meta-webhook-subscriptions.ts`, `tests/meta-production-readiness.test.ts`
- Modified: `lib/meta-token-service.ts`, `lib/meta-oauth.ts`, `app/api/webhooks/meta/data-deletion/route.ts`, `app/data-deletion/page.tsx`, `app/api/webhooks/facebook/route.ts`, `app/api/webhooks/instagram/route.ts`, `app/api/oauth/instagram-auto-dm/connect/route.ts`, `app/api/oauth/instagram-auto-dm/callback/route.ts`, `app/api/facebook-auto-dm/route.ts`, `app/api/instagram-auto-dm/route.ts`, `app/api/instagram-auto-dm/[id]/route.ts`, `.env.example`, `wrangler.production.jsonc`, `META-PRODUCTION-READINESS-REPORT.md`

### Verification & Test Results
| Check / Suite | Command | Result |
| :--- | :--- | :--- |
| Meta Production Readiness Tests | `node -r esbuild-register tests/meta-production-readiness.test.ts` | **PASS** (14/14 assertions) |
| Meta Compliance & Security Tests | `node -r esbuild-register tests/meta-compliance-security.test.ts` | **PASS** (18/18 assertions) |
| Security Posture Suite | `node --test tests/security.test.js` | **PASS** (5/5 tests) |
| TypeScript Type-Check | `npx tsc --noEmit` | **PASS** (exit code 0) |
| Next.js Production Build | `npm run build` | **PASS** (exit code 0, 85 routes) |

### Cross-Tenant Instagram Webhook Resolution Fix (2026-12-22)
- **Root Cause:** In `app/api/webhooks/instagram/route.ts`, when `entry.id` did not match `SocialAccount.platformAccountId`, `resolveAccountByEntryId()` queried enabled `instagramAutoDmRule`s across all workspaces, called `/me` with each tenant's token, and matched `data.username === acc.username` (a self-referential check against the candidate's own DB row rather than `entry.id`). Additionally, `app/api/oauth/instagram-auto-dm/callback/route.ts` did not verify the Auto DM token's Instagram identity or persist its `/me` user ID.
- **Exact Files Changed:**
  - Created: `lib/instagram-auto-dm-identity.ts`, `tests/instagram-webhook-tenant-isolation.test.ts`
  - Modified: `lib/meta-token-service.ts`, `app/api/oauth/instagram-auto-dm/callback/route.ts`, `app/api/webhooks/instagram/route.ts`, `META-PRODUCTION-READINESS-REPORT.md`
- **Fix Implementation Details:**
  - Added `autoDmIgUserId` to `MetaTokenMetadata` and `mergeMetaTokenMetadata()` in `lib/meta-token-service.ts` (no DB migration required).
  - Updated `app/api/oauth/instagram-auto-dm/callback/route.ts` to verify `finalToken` via `GET https://graph.instagram.com/v21.0/me?fields=id,username` (`Authorization: Bearer`) against `existingAccount.platformAccountId` / `existingAccount.username`, rejecting mismatches before saving `autoDmAccessToken`, and persisting `autoDmIgUserId` in `OAuthToken.scope`.
  - Replaced `resolveAccountByEntryId()` in `app/api/webhooks/instagram/route.ts` with deterministic exact-ID resolution (`platformAccountId === igAccountId` or `autoDmIgUserId === igAccountId`), failing closed when zero or multiple workspace accounts match, and scoping rule/execution queries to `account.workspaceId`.
- **Validation & Test Results (2026-12-22):**
  - `node -r esbuild-register tests/instagram-webhook-tenant-isolation.test.ts`: **PASS** (`13/13` assertions)
  - `node -r esbuild-register tests/meta-production-readiness.test.ts`: **PASS** (`14/14` assertions)
  - `node -r esbuild-register tests/meta-compliance-security.test.ts`: **PASS** (`18/18` assertions)
  - `node --test tests/security.test.js`: **PASS** (`5/5` tests)
  - `npx tsc --noEmit`: **PASS** (exit code `0`)
  - `npm run build`: **PASS** (exit code `0`, `85` routes built)
- **Remaining Manual Verification:** Live deployment to `https://app.postnexa.world`, Cloudflare Worker secrets, Meta App Dashboard URLs/webhooks, and live Graph API smoke tests (plus reconnecting any pre-existing IG Auto DM accounts so `autoDmIgUserId` is populated).
- **Updated Final Verdict:** **`CONDITIONAL READY`**

### Unresolved Issues & Manual Production Requirements
1. **Deploy to `https://app.postnexa.world`:** New compliance routes and webhook/data-deletion fixes are verified locally and must be deployed before Meta App Review.
2. **Cloudflare Worker Secrets:** Ensure `ENCRYPTION_KEY`, `META_APP_SECRET`, `INSTAGRAM_APP_SECRET`, `AUTO_DM_INSTAGRAM_APP_ID`, `AUTO_DM_INSTAGRAM_APP_SECRET`, `AUTO_DM_INSTAGRAM_REDIRECT_URI`, `META_WEBHOOK_VERIFY_TOKEN`, and `AUTO_DM_WEBHOOK_VERIFY_TOKEN` are set in production.
3. **Existing Connected Facebook Accounts:** Facebook Pages connected *before* this change will not have `metaUserId` in `OAuthToken.scope` until reconnected, and will need rule toggle/reconnect to trigger `subscribed_apps`.
4. **Remaining Non-Blocking Items:** `FacebookAdapter.getPostStatus()` and `InstagramAdapter.getPostStatus()` remain stubs; `FacebookAutoDmRule` `buttonLabel`/`destinationUrl` are not yet rendered in `sendFacebookPrivateReply()`.
