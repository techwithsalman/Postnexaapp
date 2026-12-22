# PostNexa — Meta Developer Dashboard Configuration Report

**Meta App:** `PostNexa` (App ID: `1131655072633689`, Status: `In development` / `Unpublished`)  
**Instagram App:** `PostNexa - IG` (Instagram App ID: `28708830558786610`)  
**Production URL:** `https://app.postnexa.world`  
**Deployed Commit:** `18916703f8562679ae6882ee9d1c649c6892b682`  
**Configuration Date:** 2026-12-22  

---

## 1. Configuration Status Summary

| Category / Setting | Status | Verified Value / Details |
| :--- | :--- | :--- |
| **Facebook Login OAuth Redirect URIs** | **PASS** | `https://postnexaapp.netlify.app/api/oauth/meta/callback`, `https://app.postnexa.world/api/oauth/meta/callback` |
| **Instagram Login OAuth Redirect URIs** | **PASS** | `https://postnexaapp.netlify.app/api/oauth/instagram/callback`, `https://app.postnexa.world/api/oauth/instagram/callback`, `https://app.postnexa.world/api/oauth/instagram-auto-dm/callback` |
| **Facebook Page Webhook Callback URL** | **PASS** | `https://app.postnexa.world/api/webhooks/facebook` (Meta `Verify and save` challenge succeeded; token saved & masked) |
| **Facebook Page Webhook Fields** | **PASS** | **Only `feed` (`v27.0`)** is `Subscribed` (1 active subscription) |
| **Instagram Webhook Callback URL** | **PASS** | `https://app.postnexa.world/api/webhooks/instagram` (Meta `Verify and save` challenge succeeded; token saved & masked) |
| **Instagram Webhook Fields** | **PASS** | **Only `comments` (`v26.0`)** is `Subscribed` (all 10 other fields remain `Unsubscribed`) |
| **Webhook Verify Token (`META_WEBHOOK_VERIFY_TOKEN`)** | **PASS** | Cryptographically random token generated, uploaded to `postnexa-production` via Wrangler, and verified by Meta's `Verify and save` challenge (never exposed) |
| **Data Deletion Callback URL** | **PASS** | `https://app.postnexa.world/api/webhooks/meta/data-deletion` (saved in both `App settings -> Basic` and `Business login settings`) |
| **User-Facing Data Deletion Instructions URL** | **PASS** *(via callback)* | `https://app.postnexa.world/data-deletion` is live (HTTP 200). Meta Basic Settings uses a single radio toggle between Callback URL and Instructions URL; `Data deletion callback URL` is selected and returns `https://app.postnexa.world/data-deletion?code=...` |
| **App Domains** | **PASS** | `postnexaapp.netlify.app`, `app.postnexa.world` |
| **Privacy Policy URL** | **PASS** | `https://app.postnexa.world/privacy` |
| **Terms of Service URL** | **PASS** | `https://app.postnexa.world/terms` |
| **App Icon** | **PASS** | Uploaded and present (`6fce7ed3-cde6-48f3-9557-87c229f6f429 1.png`) |
| **Contact Email** | **PASS** | `postnexa.online@gmail.com` |
| **App Category** | **NOT CONFIGURED** | Currently empty/unselected (Meta banner indicates `"Currently ineligible for submission"` until selected) |
| **Platforms (Website)** | **NOT CONFIGURED** | No platform added under `+ Add platform` at bottom of `App settings -> Basic` |
| **App Mode / Publishing** | **INTENTIONALLY HELD** | App remains `In development`; `DISABLE_REAL_PUBLISHING="true"`, `STAGING_MODE="false"`, `ALLOW_META_LIVE_PUBLISH="false"` |

---

## 2. Webhook Challenge & Callback Verification
- Both `https://app.postnexa.world/api/webhooks/facebook` and `https://app.postnexa.world/api/webhooks/instagram` passed Meta's live `GET` `hub.challenge` verification using the synchronized `META_WEBHOOK_VERIFY_TOKEN`.
- Unsigned `POST` requests to both endpoints were verified to fail closed with `HTTP 401` (`Missing X-Hub-Signature-256 header`).
- Note Meta's development-mode notice: live webhook event delivery requires the app to be in published/live state.

---

## 3. Remaining Non-Secret Dashboard Items Before App Review
1. Select an **App Category** in `App settings -> Basic` (required by Meta for App Review eligibility).
2. Add **Website** platform (`https://app.postnexa.world`) under `App settings -> Basic -> + Add platform` if required for your App Review checklist.
3. Enable live publishing for reviewer testing (`ALLOW_META_LIVE_PUBLISH="true"` or `DISABLE_REAL_PUBLISHING="false"`) and record screencasts when ready to submit App Review.
