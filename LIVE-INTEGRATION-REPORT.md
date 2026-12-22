# PostNexa — Live Integration Verification Report (Phase 2)

**Production URL:** `https://app.postnexa.world`  
**Cloudflare Worker:** `postnexa-production` (Version `9030bfd0-1af4-47a8-961a-18325ad6a5f7`)  
**Workspace Tested:** `Post's Workspace` (`PRO Plan`, `postnexa.online@gmail.com`)  
**Test Date:** 2026-12-23 *(Updated after `GET /api/instagram-auto-dm/media` fix & deploy)*  
**Safety State:** `DISABLE_REAL_PUBLISHING="true"`, `STAGING_MODE="false"`, `ALLOW_META_LIVE_PUBLISH="false"` (no posts published, no customer DMs sent).

---

## 1. Live Test Results Summary

| Feature / Endpoint | Status | Exact Observed Evidence |
| :--- | :--- | :--- |
| **Facebook OAuth & Page Connection** | **PASS** | `/api/oauth/meta/connect?platform=FACEBOOK` redirected to `facebook.com/v23.0/dialog/oauth` with all 6 scopes (`pages_show_list,pages_read_engagement,pages_manage_posts,pages_messaging,pages_manage_metadata,public_profile`). Connected `Digital Vibes Hub` (`1372935139232832`, `status: CONNECTED`). |
| **Facebook `metaUserId` & Token Metadata** | **PASS** | `GET /api/accounts` returned `token.scope` with `"provider":"META"`, `"tokenType":"PAGE_ACCESS_TOKEN"`, `"linkedFacebookPageId":"1372935139232832"`, `"metaUserId":"122095063413516315"`, and `pageTasks`. No `accessToken` exposed. |
| **Facebook Read-Only Media API** | **PASS** | `GET /api/facebook-auto-dm/media?accountId=cmxz2ihhj000313gvt5nzu4me` → **HTTP 200**, returned **`24` posts**. |
| **Instagram OAuth Connection** | **PASS** | `/api/oauth/instagram/connect?mode=add` redirected to Instagram Login (`28708830558786610`). Connected `Post Nexa` (`@postnexa.online`, `id: cmxz2tctv0003w5kxa9s1xids`, `status: CONNECTED`, `expiresAt: 2027-02-20T19:07:48.289Z`). |
| **Instagram Auto DM OAuth & Identity Binding** | **PASS** | `/api/oauth/instagram-auto-dm/connect?accountId=cmxz2tctv0003w5kxa9s1xids` redirected to `instagram.com/consent/...` (`instagram_business_basic,instagram_business_manage_comments,instagram_business_manage_messages`), completed callback to `/instagram-auto-dm?success=enabled` (`Auto DM Enabled` banner). |
| **Instagram `autoDmIgUserId` & Metadata Preservation** | **PASS** | `GET /api/accounts` confirmed `hasAutoDmToken: true` and `token.scope`: `{"provider":"META","tokenType":"INSTAGRAM_USER_TOKEN","scopes":"instagram_business_basic,instagram_business_content_publish,instagram_business_manage_comments,instagram_business_manage_messages","autoDmIgUserId":"28899753056351501"}`. |
| **Instagram Read-Only Media API** | **PASS** *(remediated & re-verified)* | `GET /api/instagram-auto-dm/media?accountId=cmxz2tctv0003w5kxa9s1xids` → **HTTP 200**, returned **`24` media items**; `/instagram-auto-dm/create` modal rendered **`Auto DM Authorized`** and all **24** thumbnails cleanly. |
| **Auto DM Rules & Stats APIs** | **PASS** | `GET /api/instagram-auto-dm` → **HTTP 200** (`0` rules); `GET /api/facebook-auto-dm` → **HTTP 200** (`0` rules). |
| **Tenant Isolation & Error Handling (Live)** | **PASS** | `GET /api/instagram-auto-dm/media?accountId=nonexistent_cross_tenant_id` → **HTTP 400** (`{"error":"Invalid or disconnected account"}`); `GET /api/facebook-auto-dm/media?accountId=nonexistent_cross_tenant_id` → **HTTP 400** (`{"error":"Invalid or disconnected account"}`). |

---

## 2. Live Issue Resolved
- **`GET /api/instagram-auto-dm/media` Error `190` (`RESOLVED`):**
  - **Root Cause:** `app/api/instagram-auto-dm/media/route.ts` passed the decrypted token in the `?access_token=` query string (and routed non-`autoDmAccessToken` Instagram Login tokens to `graph.facebook.com`).
  - **Fix:** Extracted `buildInstagramMediaFetchRequest()` in `lib/instagram-auto-dm-identity.ts` to trim and validate the decrypted token, pass it via `Authorization: Bearer`, route Instagram Login tokens (`!token.startsWith('EAA')`) to `https://graph.instagram.com/v21.0/me/media`, and mark the route `force-dynamic`.
  - **Verification:** `62/62` unit/security tests, `npx tsc --noEmit`, `npm run deploy:production` (Worker `9030bfd0-1af4-47a8-961a-18325ad6a5f7`), and live `GET /api/instagram-auto-dm/media` (**HTTP 200**, **24** items) all passed.
