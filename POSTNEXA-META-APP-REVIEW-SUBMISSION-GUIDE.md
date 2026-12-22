# PostNexa — Meta App Review Submission Guide

**App Name:** `PostNexa` (Meta App ID: `1131655072633689`)  
**Instagram App:** `PostNexa - IG` (Instagram App ID: `28708830558786610`)  
**Production URL:** `https://app.postnexa.world`  
**Operator / Brand:** PostNexa (Developed by Tech With Salman)  
**Contact Email:** `postnexa.online@gmail.com`

---

## 1. App Settings > Basic & Verification Status (Verified in Dashboard)
In Meta for Developers → `PostNexa` (`1131655072633689`) → **App settings → Basic** & **Review → Verification**:
1. **Business Verification:** **`Verified`** (`PostNexa`, Portfolio ID `1637606184709304`).
2. **App Category:** **`Business and pages`** (saved; `"Currently ineligible for submission"` banner cleared).
3. **Website Platform:** **Website** (`https://app.postnexa.world/`) saved.
4. **Already Verified & Saved:**
   - **App domains:** `postnexaapp.netlify.app`, `app.postnexa.world`
   - **Privacy Policy URL:** `https://app.postnexa.world/privacy`
   - **Terms of Service URL:** `https://app.postnexa.world/terms`
   - **User data deletion:** `Data deletion callback URL` = `https://app.postnexa.world/api/webhooks/meta/data-deletion`
   - **App icon:** Uploaded
   - **Contact email:** `postnexa.online@gmail.com`

### Dashboard Draft Status (`submission_id=1162150399584156`)
- **Final 9 Retained Permissions (Verified in `App Review -> New requests`):**
  - Facebook Login: `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `pages_messaging`, `pages_manage_metadata`
  - Instagram Login: `instagram_business_basic`, `instagram_business_content_publish`, `instagram_business_manage_comments`, `instagram_business_manage_messages`
  - *(Removed unused permissions: `whatsapp_business_messaging`, `whatsapp_business_management`, `pages_manage_engagement`, `instagram_manage_comments`, `business_management`, `public_profile`.)*
- **API Testing (`Review -> Testing`):** Currently `0` calls recorded across all 9 permissions (Meta notes up to 24h latency; tests valid for 30 days). Write permissions (`pages_manage_posts`, `pages_messaging`, `instagram_business_content_publish`, `instagram_business_manage_messages`) require 1 live `POST` call each when controlled testing is enabled.
- **Remaining Draft Steps:** `Allowed usage`, `Data handling`, and `Reviewer instructions` + screencasts.

---

## 2. Reviewer Test Instructions (Draft for Meta App Review)
> **Application Access:**
> 1. Navigate to `https://app.postnexa.world/login`.
> 2. Sign in with the provided reviewer test account:
>    - Email: `<REVIEWER_TEST_EMAIL>`
>    - Password: `<REVIEWER_TEST_PASSWORD>`
> 3. **Facebook Pages Flow:** Go to **Connected Accounts** (`/accounts`), click **Connect Facebook**, approve the requested permissions in Facebook Login, select a test Facebook Page on `/accounts/meta/select`, and save. Go to **Create Post** (`/create-post`) to publish a test post/image/video to the selected Page, or go to **Facebook Auto DM** (`/facebook-auto-dm`) to view Page posts and configure a comment-triggered private reply rule.
> 4. **Instagram Business Flow:** Go to **Connected Accounts** (`/accounts`), click **Connect Instagram**, sign in with the test Instagram Business account, and approve permissions. Go to **Create Post** (`/create-post`) to publish an image or Reel, or go to **Instagram Auto DM** (`/instagram-auto-dm`) to enable Auto DM and attach a keyword rule to a post.

### Reviewer Instructions Form Fields (`Provide your website for review`)
- **Site URL:** `https://app.postnexa.world/`
- **`fblogin-web-1` (Is Facebook Login integrated?):** **`Yes`**
- **`instructions-web-2`:** Paste the Application Access instructions above (confirming Facebook Login is used on `/accounts` via `/api/oauth/meta/connect`).
- **`accesscode-web-1`:** Provide `<REVIEWER_TEST_EMAIL>` / `<REVIEWER_TEST_PASSWORD>` (keep active for 1 year; do **not** commit real credentials to GitHub).
- **`geo-web-5`:** Leave blank / state no geographic restrictions.

---

## 2B. Data Handling Questions (Factual Answers Based on PostNexa Architecture)
1. **`processor-0` (Data processors / service providers):** **Yes** — **Cloudflare** (Workers runtime, R2 media storage, Hyperdrive) and **Neon** (PostgreSQL database storing encrypted OAuth tokens and workspace/automation records).
2. **`responsible-1` (Responsible person/entity):** `PostNexa / Tech With Salman` (enter exact legal entity/owner name in Dashboard).
3. **`responsible-2` (Country):** Select the actual country where the controller/owner is located.
4. **`requests-3` (National security data requests in past 12 months):** `No` (verify accurately before submitting).
5. **`requests-4` (Policies for public authority requests):** Select only policies genuinely in place (do not claim unimplemented policies).

## 3. Permission Explanations (For Meta App Review Form)

### Facebook Login Permissions
1. **`pages_show_list`**
   - *Use case:* Allows PostNexa to list the authenticated user's managed Facebook Pages (`GET /me/accounts`) on `/accounts/meta/select` so the user can choose which Pages to connect to their PostNexa workspace.
2. **`pages_read_engagement`**
   - *Use case:* Allows PostNexa to read the user's connected Page posts (`GET /{page-id}/posts`) in the Facebook Auto DM rule builder (`/facebook-auto-dm/create`) and receive `feed` comment webhook payloads so comment-triggered Auto DM rules can match keywords.
3. **`pages_manage_posts`**
   - *Use case:* Allows PostNexa to publish user-authored text, image, and video posts (`POST /{page-id}/feed`, `/photos`, `/videos`) to the user's selected Facebook Page from `/create-post` and the scheduled publishing queue.
4. **`pages_messaging`**
   - *Use case:* Allows PostNexa's Facebook Auto DM feature (`/api/webhooks/facebook`) to send a one-time private Messenger reply (`POST /{comment-id}/private_replies`) when a user's Page post receives a comment matching their configured Auto DM rule.
5. **`pages_manage_metadata`**
   - *Use case:* Allows PostNexa to programmatically subscribe the user's selected Facebook Page to `feed` webhooks (`POST /{page-id}/subscribed_apps?subscribed_fields=feed`) so comment-triggered Auto DM rules work automatically without manual developer setup.

### Instagram API with Instagram Login Permissions
1. **`instagram_business_basic`**
   - *Use case:* Allows PostNexa to retrieve the connected Instagram Business profile (`GET /me`) and media list (`GET /me/media`) so the user can identify their connected account and select posts for Instagram Auto DM rules.
2. **`instagram_business_content_publish`**
   - *Use case:* Allows PostNexa to create media containers (`POST /{ig-user-id}/media`) and publish user-scheduled images and Reels (`POST /{ig-user-id}/media_publish`) from `/create-post`.
3. **`instagram_business_manage_comments`**
   - *Use case:* Allows PostNexa to subscribe the user's Instagram Business account to `comments` webhooks (`POST /me/subscribed_apps?subscribed_fields=comments`) so PostNexa receives comment events for the user's configured Auto DM keyword rules.
4. **`instagram_business_manage_messages`**
   - *Use case:* Allows PostNexa's Instagram Auto DM feature (`/api/webhooks/instagram`) to send a private reply (`POST /me/messages` with `recipient: { comment_id }`) when a comment on the user's media matches their Auto DM rule.

### Reviewer Instructions Form Fields (`Provide your website for review`)
- **Site URL:** `https://app.postnexa.world/`
- **`fblogin-web-1` (Is Facebook Login integrated?):** **`Yes`**
- **`instructions-web-2`:** Paste the Application Access instructions above (confirming Facebook Login is used on `/accounts` via `/api/oauth/meta/connect`).
- **`accesscode-web-1`:** Provide `<REVIEWER_TEST_EMAIL>` / `<REVIEWER_TEST_PASSWORD>` (keep active for 1 year; do **not** commit real credentials to GitHub).
- **`geo-web-5`:** Leave blank / state no geographic restrictions.

---

## 2B. Data Handling Questions & Audit (Factual Answers Based on PostNexa Architecture)

| Data Category | Purpose | Storage & Encryption | Retention & Deletion | Third-Party Processors |
| :--- | :--- | :--- | :--- | :--- |
| Meta User ID, Page/IG Account IDs, Names, Usernames | Account connection, workspace isolation, publishing & Auto DM routing (`SocialAccount`, `OAuthToken.scope`) | Neon PostgreSQL via Cloudflare Hyperdrive (`prisma/schema.prisma`) | Retained while account is connected; deleted immediately on disconnect or Meta Data Deletion Callback (`POST /api/webhooks/meta/data-deletion`) | Cloudflare, Inc. (Workers, Hyperdrive), Neon, Inc. (PostgreSQL) |
| Facebook & Instagram OAuth Access Tokens | Publishing posts, fetching media/posts, webhook subscriptions, private replies (`OAuthToken`) | Encrypted at rest using AES-256-CBC (`lib/crypto.ts`) in Neon PostgreSQL | Deleted on account disconnect or `signed_request` Data Deletion Callback; confirmation codes logged in `ActivityLog` | Cloudflare, Inc., Neon, Inc. |
| Uploaded Media & Posts (`MediaAsset`, `ContentPost`) | Scheduled/manual publishing to connected Facebook Pages and Instagram Business accounts | Cloudflare R2 (`R2_BUCKET: postnexa-media`) & Neon PostgreSQL | Cascade-deleted with workspace/account cleanup or user deletion | Cloudflare, Inc. (R2, Workers), Neon, Inc. |
| Comment Trigger Metadata & DM Rule Logs (`AutoDmRule`, `AutoDmExecution`) | Matching comment keywords and preventing duplicate Auto DM replies | Neon PostgreSQL (`prisma/schema.prisma`) | Scoped to workspace; cascade-deleted with `SocialAccount` / workspace | Cloudflare, Inc., Neon, Inc. |

### Draft `1162150399584156` -> `Data handling` Field Status
1. **`processor-0` (Data processors / service providers):** **`Yes`** *(Auto-saved in Meta Dashboard)*.
   - **`processor-2` modal (Pending `processor-2b` countries):** Cloudflare, Inc. (Workers, Hyperdrive, R2 media storage) and Neon, Inc. (PostgreSQL database). Meta's `processor-2` modal requires selecting exact processing countries (`processor-2b`) per processor before saving; confirm exact processing regions with Cloudflare/Neon before saving the modal.
2. **`responsible-1` (Responsible person/entity):** **`PostNexa`** *(Auto-saved in Meta Dashboard — verified against Business Portfolio `1637606184709304`)*.
3. **`responsible-2` (Country):** **`Pakistan`** *(Auto-saved in Meta Dashboard — verified against Business Portfolio `1637606184709304` `Business info` & `Security Centre`)*.
4. **`requests-3` (National security data requests in past 12 months):** **BLOCKED — Pending owner/legal confirmation** *(left unselected; do not guess)*.
5. **`requests-4` (Policies for public authority requests):** **BLOCKED — Pending owner/legal confirmation** *(left unselected; select only policies genuinely in place)*.

- **`instagram_business_basic`:** Screencast must show connecting an Instagram Professional account and displaying profile info (username, profile picture) in `/accounts`. State in description that it is also a dependent permission for `instagram_business_content_publish`, `instagram_business_manage_comments`, and `instagram_business_manage_messages` (do **not** provide IG account credentials).
- **`instagram_business_manage_comments`:** Screencast must show a user commenting on a connected IG pro account post and receiving the Private Replies API DM **within 30 seconds**. Include a **link to the IG post** with automation configured and the **trigger keyword(s)** in the description (do **not** provide IG account credentials).
- **`pages_messaging`:** **`Digital Vibes Hub` (`1372935139232832`)** and step-by-step reproduction instructions are saved in Draft `1162150399584156`. Meta requires a **real Facebook account** granted the **Tester role in App Roles** (do not submit a synthetic test user, as they cannot receive bot messages).

---

## 4. Screencast Checklist & Ready-to-Execute Test Content
Record clean, unedited screen recordings showing the full end-to-end flow on `https://app.postnexa.world` *(requires `ALLOW_META_LIVE_PUBLISH="true"` for Screencasts 1 & 3, and Meta App **Published** state for real webhook delivery in Screencasts 2 & 4)*:
- [ ] **Screencast 1 (`pages_show_list`, `pages_manage_posts`):** Sign in to PostNexa → Connect/verify `Digital Vibes Hub` (`1372935139232832`) on `/accounts` → Create & publish test post on `/create-post` (e.g. caption: `"PostNexa App Review test post — Digital Vibes Hub"` + test image) → Show live post on Facebook (`POST /{pageId}/feed` or `/photos`).
- [ ] **Screencast 2 (`pages_read_engagement`, `pages_manage_metadata`, `pages_messaging`):** Open `/facebook-auto-dm/create` → Select `Digital Vibes Hub` & fetch Page posts (`GET /{pageId}/posts`) → Create rule with trigger keyword `POSTNEXA_FB_TEST` and reply `"Thanks for commenting! This is an automated PostNexa test reply."` → Comment `POSTNEXA_FB_TEST` from accepted Facebook Tester **`Salman Ai Automation`** → Show private reply received in Messenger (`POST /{commentId}/private_replies`) and `SENT` status in `/facebook-auto-dm/activity`.
- [ ] **Screencast 3 (`instagram_business_basic`, `instagram_business_content_publish`):** Show `@postnexa.online` (`28899753056351501`) on `/accounts` → Create & publish test image or Reel on `/create-post` (caption: `"PostNexa App Review IG test post"`) → Show live post on Instagram (`POST /{igId}/media` + `/media_publish`).
- [ ] **Screencast 4 (`instagram_business_manage_comments`, `instagram_business_manage_messages`):** Open `/instagram-auto-dm/create` → Select `@postnexa.online` post → Create rule with trigger keyword `POSTNEXA_IG_TEST` and reply `"Thanks for commenting! Automated PostNexa IG test reply."` → Comment `POSTNEXA_IG_TEST` from active Instagram Tester **`@funnyveggieai24`** → Show automated DM received within 30s (`POST https://graph.instagram.com/v21.0/me/messages`) and `SENT` status in `/instagram-auto-dm/activity`.
