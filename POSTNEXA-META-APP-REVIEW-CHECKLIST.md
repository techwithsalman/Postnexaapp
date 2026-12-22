# PostNexa — Meta App Review Checklist

**Meta App:** `PostNexa` (App ID: `1131655072633689`)  
**Instagram App:** `PostNexa - IG` (Instagram App ID: `28708830558786610`)  
**Production URL:** `https://app.postnexa.world`

---

## 1. App Settings & Legal URLs

| Item | Status | Value / Location |
| :--- | :--- | :--- |
| Privacy Policy URL | **PASS** | `https://app.postnexa.world/privacy` (HTTP 200 & saved in Meta App Settings -> Basic) |
| Terms of Service URL | **PASS** | `https://app.postnexa.world/terms` (HTTP 200 & saved in Meta App Settings -> Basic) |
| Data Deletion Callback URL | **PASS** | `https://app.postnexa.world/api/webhooks/meta/data-deletion` (saved in Basic & Business Login Settings) |
| Data Deletion Instructions URL | **PASS** | `https://app.postnexa.world/data-deletion` (HTTP 200) |

---

## 2. OAuth Redirect URIs

| Flow | Status | Registered URI |
| :--- | :--- | :--- |
| Facebook Login | **PASS** | `https://app.postnexa.world/api/oauth/meta/callback` |
| Instagram Login (Publishing) | **PASS** | `https://app.postnexa.world/api/oauth/instagram/callback` |
| Instagram Login (Auto DM) | **PASS** | `https://app.postnexa.world/api/oauth/instagram-auto-dm/callback` |

---

## 3. Webhooks & Subscriptions

| Webhook | Status | Callback URL & Field |
| :--- | :--- | :--- |
| Instagram Webhooks | **PASS** | `https://app.postnexa.world/api/webhooks/instagram` → `comments` (`Subscribed`) |
| Facebook Page Webhooks | **NOT CONFIGURED** | `https://app.postnexa.world/api/webhooks/facebook` → `feed` (`Callback URL` empty, `Unsubscribed`) |

---

## 4. Permissions to Retain in Submission

### Facebook Login
- `public_profile` *(Standard default — no review required)*
- `pages_show_list` *(Page discovery)*
- `pages_read_engagement` *(Page posts & `feed` comment webhooks)*
- `pages_manage_posts` *(Page text, photo, and video publishing)*
- `pages_messaging` *(Facebook Auto DM `/{comment-id}/private_replies`)*
- `pages_manage_metadata` *(Page `feed` webhook subscriptions)*

### Instagram API with Instagram Login
- `instagram_business_basic` *(Profile, media listing, webhook identity)*
- `instagram_business_content_publish` *(Image & Reels publishing)*
- `instagram_business_manage_messages` *(Instagram Auto DM private replies)*
- `instagram_business_manage_comments` *(Instagram `comments` webhooks)*

### Permissions to Exclude / Remove
- `whatsapp_business_messaging` — **Not Used**
- `whatsapp_business_management` — **Not Used**
- `pages_manage_engagement` — **Not Used**
- `instagram_manage_comments` — **Not Used** (Instagram Login uses `instagram_business_manage_comments`)

---

## 5. Pre-Submission Operational Gates

| Gate | Status | Notes |
| :--- | :--- | :--- |
| Live Publishing Enabled for Reviewers | **NOT CONFIGURED** | Currently `DISABLE_REAL_PUBLISHING="true"` and `ALLOW_META_LIVE_PUBLISH="false"` (intentional during initial setup). Must enable `ALLOW_META_LIVE_PUBLISH="true"` (or `DISABLE_REAL_PUBLISHING="false"`) before recording App Review screencasts and submitting. |
| App Mode Published / Live | **NOT CONFIGURED** | Currently `In development` (`Unpublished`). Note Meta notice: *"To receive webhooks, your app must be in published state."* |
| Reviewer Screencasts & Test Instructions | **NOT CONFIGURED** | Record end-to-end screencasts for each requested permission on `https://app.postnexa.world`. |
| Meta App Review Submission | **NOT CONFIGURED** | Do not submit until Facebook Page Webhook (`feed`), screencasts, and reviewer test publishing are ready. |
