# PostNexa — Meta App Review Permission Audit

**Audit Type:** Read-Only Technical, OAuth, API & Security Audit  
**Project:** PostNexa (`E:\salman khan\PostNexa App`)  
**Live Domain:** `https://app.postnexa.world`  
**Audit Date:** 2026-12-21  
**Scope:** Facebook Pages, Instagram Business, Facebook Auto DM, Instagram Auto DM, Comments/Engagement, WhatsApp, and Meta App Review Security/Compliance.

---

## 1. Executive Summary

PostNexa is a multi-tenant social media management SaaS using **two separate Meta integration paths** in production:

1. **Facebook Login / Facebook Login for Business (`graph.facebook.com/v23.0`):**
   - Implemented in `lib/meta-oauth.ts`, `app/api/oauth/meta/*`, and `integrations/facebook/index.ts`.
   - Connects **Facebook Pages** (`FACEBOOK`) and can also discover linked Instagram Business accounts (`INSTAGRAM`) via `/me/accounts`.
   - Powers Facebook Page publishing (text, image, video), Facebook Auto DM post listing, and Facebook Auto DM private replies (`/{comment-id}/private_replies`).

2. **Instagram API with Instagram Login (`api.instagram.com` / `graph.instagram.com/v23.0` & `v21.0`):**
   - **Primary Instagram connection** (`app/(dashboard)/accounts/page.tsx` → `/api/oauth/instagram/connect` → `lib/instagram-oauth.ts`) uses **Instagram Login** (`https://www.instagram.com/oauth/authorize?enable_fb_login=0`), NOT Facebook Login.
   - **Instagram Auto DM** uses a **separate Instagram Login OAuth flow** (`/api/oauth/instagram-auto-dm/connect` → `https://api.instagram.com/oauth/authorize`) with a separate app ID/secret (`AUTO_DM_INSTAGRAM_APP_ID` / `AUTO_DM_INSTAGRAM_APP_SECRET`) and stores a separate `autoDmAccessToken` in `OAuthToken`.

### Key Findings
- **WhatsApp:** **Zero** WhatsApp functionality, API calls, webhooks, or UI exist in the codebase. Both `whatsapp_business_messaging` and `whatsapp_business_management` should be **removed**.
- **Comments & Engagement:** There is **no** comment-reading, comment-replying, or comment-moderation feature for Facebook or Instagram beyond **comment-triggered Auto DM webhooks** (`feed` comments on Facebook, `comments` on Instagram). `pages_manage_engagement` is not used.
- **Missing Scopes in Code vs. Features:**
  - `lib/meta-oauth.ts` currently defaults `META_SCOPES` to `pages_show_list,pages_read_engagement,pages_manage_posts,public_profile`. It **omits** `pages_messaging` and `pages_manage_metadata`, which are needed for Facebook Auto DM (`/{comment-id}/private_replies` and Page `feed` webhook delivery).
  - Neither Facebook Auto DM nor Instagram Auto DM calls `/{page-id}/subscribed_apps` or `/me/subscribed_apps` programmatically; webhook subscriptions are assumed to be configured externally or are incomplete.
- **Compliance & Security Gaps:**
  - **No Privacy Policy page, Terms of Service page, or Meta Data Deletion Callback endpoint** was found in `app/` or `public/`.
  - **Webhook signature verification** in `app/api/webhooks/facebook/route.ts` and `app/api/webhooks/instagram/route.ts` is bypassed if `x-hub-signature-256` is omitted or the app secret env var is missing.
  - **OAuth state validation** in `app/api/oauth/instagram-auto-dm/callback/route.ts` does not check `consumedAt` or `expiresAt` and never marks the state consumed.
  - **Cross-tenant fallback bug** in `app/api/posts/[id]/refresh-status/route.ts` (lines 45–68) looks up `platformPost` by `id` without filtering by `workspaceId`.

---

## 2. Facebook Integration Findings

### A. OAuth & Account Discovery
- **Initiation:** `GET /api/oauth/meta/connect` (`app/api/oauth/meta/connect/route.ts`) calls `createMetaAuthorizationUrl()` in `lib/meta-oauth.ts` (lines 305–339).
- **Authorization URL:** `https://www.facebook.com/v23.0/dialog/oauth`
  - Supports **Facebook Login for Business** (`config_id` + `override_default_response_type=true` when `META_LOGIN_CONFIG_ID` is set) OR standard OAuth `scope`.
  - Default `META_SCOPES` (`lib/meta-oauth.ts:199-202`):
    `pages_show_list,pages_read_engagement,pages_manage_posts,public_profile`
  - Always passes `auth_type=rerequest`.
- **Callback & Token Exchange:** `GET /api/oauth/meta/callback` (`app/api/oauth/meta/callback/route.ts`) validates CSRF state (`MetaOAuthState`), exchanges `code` for a short-lived user token (`GET /oauth/access_token`), then exchanges for a long-lived user token (`grant_type=fb_exchange_token`).
- **Page Discovery & Selection:** `discoverMetaAccounts()` (`lib/meta-oauth.ts:402-458`) calls paginated `GET /me/accounts` with fields:
  `id,name,username,access_token,tasks,picture{url},instagram_business_account{id,username,name,profile_picture_url}`
  Discovered Pages are stored in `MetaOAuthSelection` and presented at `/accounts/meta/select` (`app/api/oauth/meta/selection/route.ts`). Selected Pages are saved to `SocialAccount` + `OAuthToken` with AES-256-CBC encrypted **Page Access Tokens** (`encryptToken` in `lib/crypto.ts`).
- **Token Refresh:** Meta Page Access Tokens do not have refresh tokens (`FacebookAdapter.refreshToken()` throws; `app/api/accounts/refresh/route.ts` has no Meta refresh implementation). Expired tokens are flagged `EXPIRED` by `syncMetaAccountTokenStatuses()` (`lib/meta-token-service.ts:129-150`) and require user reconnection.
- **Disconnect:** `DELETE /api/accounts?id=...` (`app/api/accounts/route.ts:90-139`) deletes the `SocialAccount` row (scoped by `workspaceId`) without calling Meta's `DELETE /{user-id}/permissions`.

### B. Facebook Publishing
Implemented in `integrations/facebook/index.ts` (`FacebookAdapter.publishPost`, lines 137–286) using `https://graph.facebook.com/v23.0`:
- **Text-only / Link post:** `POST /{page-id}/feed` (`message`, `access_token`)
- **Image post:** `POST /{page-id}/photos` (`url`, `caption`, `published=true`, `access_token`)
- **Video post:** `POST /{page-id}/videos` (`file_url`, `description`, `access_token`)
- **Post Status / Metrics:** `FacebookAdapter.getPostStatus()` (`integrations/facebook/index.ts:288-290`) is a **stub** returning hardcoded `{ status: 'PUBLISHED', views: 1200, likes: 85, comments: 12, shares: 7 }`.

---

## 3. Instagram Integration Findings

### A. OAuth & Account Connection (Instagram Login vs. Facebook Login)
- **Primary UI Flow:** Clicking "Connect Instagram" in `app/(dashboard)/accounts/page.tsx:348` opens `/api/oauth/instagram/connect`, which uses **Instagram API with Instagram Login** (`lib/instagram-oauth.ts`), **NOT** Facebook Login:
  - Authorization URL: `https://www.instagram.com/oauth/authorize` (`enable_fb_login=0`)
  - Default Scopes (`lib/instagram-oauth.ts:102-103`): `instagram_business_basic,instagram_business_content_publish`
  - Short-lived token exchange: `POST https://api.instagram.com/oauth/access_token`
  - Long-lived token exchange (60 days): `GET https://graph.instagram.com/access_token?grant_type=ig_exchange_token`
  - Profile fetch: `GET https://graph.instagram.com/v23.0/me?fields=id,username,name,profile_picture_url`
- **Secondary Discovery via Facebook Login:** `discoverMetaAccounts()` (`lib/meta-oauth.ts:436-455`) also discovers `instagram_business_account`s attached to Facebook Pages and stores their **Page Access Token** (`EAA...`).
- **Dual-Host Routing:** `integrations/instagram/index.ts:20-27` and `lib/queue/publisher.ts:142-144` detect token prefix:
  - Tokens starting with `EAA` route to `https://graph.facebook.com/...`
  - All other tokens (Instagram Login tokens) route to `https://graph.instagram.com/v23.0/...`

### B. Instagram Publishing
Implemented in `integrations/instagram/index.ts` (`InstagramAdapter.publishPost`, lines 202–459), `lib/queue/publisher.ts` (lines 137–200), and `app/api/posts/[id]/refresh-status/route.ts` (lines 77–120):
- **Image Publishing:** `POST /{ig-user-id}/media` (`image_url`, `caption`, `access_token`) → `POST /{ig-user-id}/media_publish` (`creation_id`, `access_token`).
- **Video / Reels Publishing:** `POST /{ig-user-id}/media` (`media_type=REELS`, `video_url`, `caption`, `access_token`) → poll `GET /{container-id}?fields=status_code,status` → `POST /{ig-user-id}/media_publish`.
- **Permalink Retrieval:** `GET /{published-media-id}?fields=permalink` (`integrations/instagram/index.ts:435`, `app/api/posts/route.ts:160`, `lib/queue/publisher.ts:190`).
- **Post Status / Metrics:** `InstagramAdapter.getPostStatus()` (`integrations/instagram/index.ts:461-471`) is a **stub** returning `{ status: 'PUBLISHED' }` (or random numbers for mock tokens).

---

## 4. Facebook Auto DM Findings

- **UI & Rules CRUD:** Implemented in `app/(dashboard)/facebook-auto-dm/*` and `app/api/facebook-auto-dm/route.ts` (`FacebookAutoDmRule`, `FacebookAutoDmExecution` Prisma models). Supports `EXACT`, `CONTAINS`, and `ANY_COMMENT` keyword matching, per-post or `ANY` post.
- **Post Selection API:** `app/api/facebook-auto-dm/media/route.ts` calls `GET /{page-id}/posts?fields=id,message,created_time,full_picture,attachments{media_type,url,media}&limit=24`.
- **Webhook Receiver:** `app/api/webhooks/facebook/route.ts`
  - `GET`: Verifies `hub.mode === 'subscribe'` against `META_WEBHOOK_VERIFY_TOKEN`.
  - `POST`: Listens for `payload.object === 'page'`, `change.field === 'feed'`, `item === 'comment'`, `verb === 'add'`.
  - **Sending Private Reply:** `sendFacebookPrivateReply()` (`app/api/webhooks/facebook/route.ts:154-174`) calls:
    `POST https://graph.facebook.com/v23.0/{comment-id}/private_replies` with `{ message: rule.message }` and `Authorization: Bearer {pageAccessToken}`.
- **Incomplete / UI-Only Aspects:**
  1. `buttonLabel` and `destinationUrl` are saved on `FacebookAutoDmRule` (`app/api/facebook-auto-dm/route.ts:78-79`), **but `sendFacebookPrivateReply()` ignores them** and only sends plain text `{ message: rule.message }`.
  2. **No `/{page-id}/subscribed_apps` call** exists anywhere in the codebase to subscribe a customer's Page to `feed` webhooks automatically.
  3. **`pages_messaging` and `pages_manage_metadata` are missing** from `lib/meta-oauth.ts` default `META_SCOPES`.
  4. **Direct Messenger inbox/chat (receiving `messages` webhooks or replying to arbitrary Messenger threads)** is **not implemented**—only comment-triggered `private_replies` is implemented.

---

## 5. Instagram Auto DM Findings

- **Separate OAuth Flow:** `app/api/oauth/instagram-auto-dm/connect/route.ts` & `callback/route.ts` use `AUTO_DM_INSTAGRAM_APP_ID` and `AUTO_DM_INSTAGRAM_APP_SECRET` against `https://api.instagram.com/oauth/authorize` requesting:
  `instagram_business_basic,instagram_business_manage_messages,instagram_business_manage_comments`
  Stores encrypted token in `OAuthToken.autoDmAccessToken`.
- **UI & Rules CRUD:** Implemented in `app/(dashboard)/instagram-auto-dm/*` and `app/api/instagram-auto-dm/route.ts` & `[id]/route.ts`.
- **Media Listing API:** `app/api/instagram-auto-dm/media/route.ts` calls `GET https://graph.instagram.com/v21.0/me/media` (using `autoDmAccessToken`) or falls back to `GET https://graph.facebook.com/v23.0/{igUserId}/media` (using `accessToken`).
- **Webhook Receiver:** `app/api/webhooks/instagram/route.ts`
  - `GET`: Verifies `hub.mode === 'subscribe'` against `AUTO_DM_WEBHOOK_VERIFY_TOKEN` / `META_WEBHOOK_VERIFY_TOKEN`.
  - `POST`: Listens for `payload.object === 'instagram'`, `change.field === 'comments'`.
  - **Sending Private Reply:** `sendInstagramPrivateReply()` (`app/api/webhooks/instagram/route.ts:246-296`) calls:
    `POST https://graph.instagram.com/v21.0/me/messages` with `recipient: { comment_id: commentId }` and supports both plain `text` and `template_type: 'button'` (`web_url` button using `rule.buttonLabel` and `rule.destinationUrl`).
- **Incomplete / Notable Aspects:**
  1. **No `/me/subscribed_apps` call** exists to subscribe the Instagram account to `comments` webhooks programmatically.
  2. **Direct DM inbox / incoming `messages` webhook handling** is **not implemented**—only `change.field === 'comments'` triggering `me/messages` with `recipient: { comment_id }` is implemented.

---

## 6. Complete Permission-by-Permission Audit Table

| Permission | Status | App Review & Advanced Access | Source Files & Code References | Exact API Endpoint / OAuth Flow | Dependent PostNexa Feature | Impact if Removed |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `instagram_business_basic` | **Required** | **Yes** (Instagram Login) | `lib/instagram-oauth.ts:102,227`; `app/api/oauth/instagram-auto-dm/connect/route.ts:56`; `app/api/instagram-auto-dm/media/route.ts:35`; `app/api/webhooks/instagram/route.ts:103` | `instagram.com/oauth/authorize`; `api.instagram.com/oauth/authorize`; `GET graph.instagram.com/v23.0/me`; `GET graph.instagram.com/v21.0/me/media` | Instagram Login connection, profile fetch, Auto DM media listing, webhook owner resolution | **Breaks** Instagram connection, publishing, and Instagram Auto DM |
| `instagram_business_manage_messages` | **Required** | **Yes** (Instagram Login) | `app/api/oauth/instagram-auto-dm/connect/route.ts:56`; `app/api/webhooks/instagram/route.ts:247-290` | `api.instagram.com/oauth/authorize`; `POST graph.instagram.com/v21.0/me/messages` (`recipient: { comment_id }`) | Instagram Auto DM (sending private reply DMs to commenters) | **Breaks** Instagram Auto DM message sending |
| `instagram_business_content_publish` | **Required** | **Yes** (Instagram Login) | `lib/instagram-oauth.ts:102`; `integrations/instagram/index.ts:316,404`; `lib/queue/publisher.ts:171`; `app/api/posts/[id]/refresh-status/route.ts:99` | `instagram.com/oauth/authorize`; `POST graph.instagram.com/v23.0/{id}/media`; `POST /{id}/media_publish` | Instagram image & Reels publishing | **Breaks** Instagram publishing |
| `instagram_manage_comments` | **Not Required** *(see note)* | N/A *(Facebook Login permission)* | Not used in any `.ts`/`.tsx` file. Note: Instagram Login uses `instagram_business_manage_comments` in `app/api/oauth/instagram-auto-dm/connect/route.ts:56` | `api.instagram.com/oauth/authorize` requests `instagram_business_manage_comments` (Instagram Login), not `instagram_manage_comments` (Facebook Login) | Instagram Auto DM `comments` webhook depends on `instagram_business_manage_comments` | Removing `instagram_manage_comments` (FB Login) breaks **nothing**; do **not** remove `instagram_business_manage_comments` (IG Login) |
| `pages_show_list` | **Required** | **Yes** (Facebook Login) | `lib/meta-oauth.ts:202,403`; `integrations/facebook/index.ts:51` | `facebook.com/v23.0/dialog/oauth`; `GET graph.facebook.com/v23.0/me/accounts` | Facebook Page discovery & selection (and linked IG discovery) | **Breaks** `/me/accounts` Page discovery |
| `pages_manage_posts` | **Required** | **Yes** (Facebook Login) | `lib/meta-oauth.ts:202`; `integrations/facebook/index.ts:49,179,206,235,258` | `POST graph.facebook.com/v23.0/{page-id}/feed`, `/photos`, `/videos` | Facebook Page publishing (text, image, video) | **Breaks** all Facebook Page publishing |
| `pages_manage_metadata` | **Required** *(for FB Auto DM webhooks)* | **Yes** (Facebook Login) | Not yet in `lib/meta-oauth.ts` `META_SCOPES` and no `/{page-id}/subscribed_apps` call yet; required by Meta to subscribe Pages to `feed` webhooks for `app/api/webhooks/facebook/route.ts` | Required by Meta for `POST /{page-id}/subscribed_apps` & Page `feed` webhook delivery | Facebook Auto DM comment webhook delivery | Without it, Pages cannot be subscribed to `feed` webhooks for customer accounts |
| `pages_manage_engagement` | **Not Required** | N/A | Not referenced in any source file | None | None (no FB comment reply/moderation feature exists) | Removing breaks **nothing** |
| `pages_read_engagement` | **Required** | **Yes** (Facebook Login) | `lib/meta-oauth.ts:202`; `integrations/facebook/index.ts:50,180`; `app/api/facebook-auto-dm/media/route.ts:34`; `app/api/webhooks/facebook/route.ts:52` | `GET graph.facebook.com/v23.0/{page-id}/posts`; `feed` comment webhooks | Facebook Auto DM post selector & Page feed comment webhook payload | **Breaks** FB Auto DM post listing & Page engagement reading |
| `pages_messaging` | **Required** *(for FB Auto DM)* | **Yes** (Facebook Login) | `app/api/webhooks/facebook/route.ts:154-174` *(currently missing from `lib/meta-oauth.ts` default `META_SCOPES`)* | `POST graph.facebook.com/v23.0/{comment-id}/private_replies` | Facebook Auto DM private replies | **Breaks** Facebook Auto DM private reply sending |
| `business_management` | **Optional / Not Required** | Only if Business Manager APIs or FLB config requires it | Listed only in `integrations/instagram/index.ts:87` metadata; not in `lib/meta-oauth.ts` default `META_SCOPES` and no `/{business-id}` API calls exist | None in current code | None in current code | Removing breaks **nothing** in current code |
| `public_profile` | **Required** | **No** (Default permission, no App Review) | `lib/meta-oauth.ts:202` | `facebook.com/v23.0/dialog/oauth` | Baseline Facebook Login | Standard default |
| `whatsapp_business_messaging` | **Not Required** | N/A | **None** (0 occurrences in codebase) | None | None | Removing breaks **nothing** |
| `whatsapp_business_management` | **Not Required** | N/A | **None** (0 occurrences in codebase) | None | None | Removing breaks **nothing** |

---

## 7. Minimum Recommended Meta App Review Permission Set

Split by Meta App / Login product (since PostNexa uses **both** Facebook Login and Instagram Login):

### A. Facebook Login (Meta App)
1. `public_profile` *(Default, no review required)*
2. `pages_show_list` *(App Review required)*
3. `pages_read_engagement` *(App Review required)*
4. `pages_manage_posts` *(App Review required)*
5. `pages_messaging` *(App Review required — for Facebook Auto DM `/{comment-id}/private_replies`)*
6. `pages_manage_metadata` *(App Review required — for Facebook Page `feed` webhook subscriptions)*

### B. Instagram API with Instagram Login
1. `instagram_business_basic` *(App Review required)*
2. `instagram_business_content_publish` *(App Review required)*
3. `instagram_business_manage_messages` *(App Review required — for Instagram Auto DM)*
4. `instagram_business_manage_comments` *(App Review required — requested by `app/api/oauth/instagram-auto-dm/connect/route.ts:56` for Instagram `comments` webhooks)*

---

## 8. Optional Permissions for Future / Additional Features
- `business_management` — Only if you later manage Business Portfolio / Business Manager assets directly or your Facebook Login for Business `config_id` mandates it.
- `instagram_manage_comments` — Only if you later move Instagram comment management/webhooks to **Facebook Login** (`graph.facebook.com`) or build a comment moderation/reply inbox.
- `pages_manage_engagement` — Only if you later build Facebook Page comment replying, liking, or moderation.

---

## 9. Permissions That Should Be Removed
1. `whatsapp_business_messaging` — **Remove** (zero WhatsApp code or product feature exists).
2. `whatsapp_business_management` — **Remove** (zero WhatsApp code or product feature exists).
3. `pages_manage_engagement` — **Remove** from submission unless you implement Facebook comment reply/moderation before review.
4. `instagram_manage_comments` — **Remove** from Facebook Login submission if you continue using Instagram Login (`instagram_business_manage_comments`) for Instagram Auto DM.

---

## 10. Missing or Incomplete Implementation Findings
1. **Facebook OAuth Default Scopes:** `lib/meta-oauth.ts:202` omits `pages_messaging` and `pages_manage_metadata` from default `META_SCOPES` (must be set in `META_SCOPES` env or updated before App Review screencasts).
2. **Programmatic Webhook Subscriptions:** Neither `/{page-id}/subscribed_apps` (Facebook) nor `/me/subscribed_apps` (Instagram) is called when a user connects or enables Auto DM.
3. **Facebook Auto DM Button Support:** `FacebookAutoDmRule` stores `buttonLabel` and `destinationUrl`, but `sendFacebookPrivateReply()` (`app/api/webhooks/facebook/route.ts:154-174`) only sends plain text.
4. **Analytics / Engagement:** `FacebookAdapter.getPostStatus()` and `InstagramAdapter.getPostStatus()` return stubbed/hardcoded values; no real Insights or comment-management endpoints exist.
5. **Dual Instagram App Architecture:** Instagram Publishing (`INSTAGRAM_APP_ID`) and Instagram Auto DM (`AUTO_DM_INSTAGRAM_APP_ID`) use separate Instagram Login OAuth flows and separate tokens (`accessToken` vs `autoDmAccessToken`). Verify whether Meta App Review expects a single Instagram app or both apps reviewed.

---

## 11. Meta App Review & Security Preparation Checklist
- [ ] **Create Public Privacy Policy & Terms of Service Pages:** Required by Meta App Review; currently missing from `app/` and `public/`.
- [ ] **Implement Meta Data Deletion Callback / Instructions URL:** Required by Meta Platform Terms; currently missing.
- [ ] **Fix Webhook Signature Verification (`app/api/webhooks/facebook/route.ts` & `instagram/route.ts`):** Reject requests when `x-hub-signature-256` or app secret is missing (currently `if (signature && secret)` skips verification if header is omitted), and guard `Buffer` length before `crypto.timingSafeEqual`.
- [ ] **Fix OAuth State Replay/Expiry Check (`app/api/oauth/instagram-auto-dm/callback/route.ts`):** Enforce `consumedAt === null`, `expiresAt > now`, and mark `consumedAt = new Date()`.
- [ ] **Fix Cross-Tenant Lookup (`app/api/posts/[id]/refresh-status/route.ts:45-68`):** Add `contentPost: { workspaceId: session.workspaceId }` to the `platformPost.findFirst` fallback.
- [ ] **Ensure `ENCRYPTION_KEY` is Set in Production:** `lib/crypto.ts:33` falls back to `'0123456789abcdef0123456789abcdef'` if `ENCRYPTION_KEY` is unset.
- [ ] **Verify `META_SCOPES` & `INSTAGRAM_SCOPES`:** Ensure `META_SCOPES` includes `pages_messaging` and `pages_manage_metadata` if Facebook Auto DM is part of the review submission.
- [ ] **Record Screencasts:** Prepare end-to-end screencasts for each retained permission showing live customer-facing flows on `https://app.postnexa.world`.

---

## 12. Evidence Index (Source File Paths)
- Meta OAuth & Page Discovery: `lib/meta-oauth.ts`, `lib/meta-token-service.ts`, `app/api/oauth/meta/connect/route.ts`, `app/api/oauth/meta/callback/route.ts`, `app/api/oauth/meta/selection/route.ts`
- Instagram Login OAuth: `lib/instagram-oauth.ts`, `app/api/oauth/instagram/connect/route.ts`, `app/api/oauth/instagram/callback/route.ts`
- Instagram Auto DM OAuth: `app/api/oauth/instagram-auto-dm/connect/route.ts`, `app/api/oauth/instagram-auto-dm/callback/route.ts`
- Account Management & Token Isolation: `app/api/accounts/route.ts`, `app/api/accounts/refresh/route.ts`, `lib/crypto.ts`, `app/(dashboard)/accounts/page.tsx`
- Facebook Publishing: `integrations/facebook/index.ts`
- Instagram Publishing: `integrations/instagram/index.ts`, `lib/queue/publisher.ts`, `app/api/posts/[id]/refresh-status/route.ts`, `app/api/posts/route.ts`
- Facebook Auto DM & Webhook: `app/api/webhooks/facebook/route.ts`, `app/api/facebook-auto-dm/route.ts`, `app/api/facebook-auto-dm/media/route.ts`, `app/api/facebook-auto-dm/activity/route.ts`
- Instagram Auto DM & Webhook: `app/api/webhooks/instagram/route.ts`, `app/api/instagram-auto-dm/route.ts`, `app/api/instagram-auto-dm/[id]/route.ts`, `app/api/instagram-auto-dm/media/route.ts`, `app/api/instagram-auto-dm/activity/route.ts`
