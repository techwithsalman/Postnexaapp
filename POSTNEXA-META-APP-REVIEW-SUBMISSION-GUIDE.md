# PostNexa — Meta App Review Submission Guide

**App Name:** `PostNexa` (Meta App ID: `1131655072633689`)  
**Instagram App:** `PostNexa - IG` (Instagram App ID: `28708830558786610`)  
**Production URL:** `https://app.postnexa.world`  
**Operator / Brand:** PostNexa (Developed by Tech With Salman)  
**Contact Email:** `postnexa.online@gmail.com`

---

## 1. App Settings > Basic Requirements (Before Submission)
In Meta for Developers → `PostNexa` (`1131655072633689`) → **App settings → Basic**:
1. **App Category:** Select **`Business and Pages`** (recommended for a multi-tenant social media management SaaS; resolves the `"Currently ineligible for submission"` banner).
2. **Website Platform:** Click **`+ Add platform`** → choose **Website** → set **Site URL** to `https://app.postnexa.world` → Save changes.
3. **Already Verified & Saved:**
   - **App domains:** `postnexaapp.netlify.app`, `app.postnexa.world`
   - **Privacy Policy URL:** `https://app.postnexa.world/privacy`
   - **Terms of Service URL:** `https://app.postnexa.world/terms`
   - **User data deletion:** `Data deletion callback URL` = `https://app.postnexa.world/api/webhooks/meta/data-deletion`
   - **App icon:** Uploaded
   - **Contact email:** `postnexa.online@gmail.com`

---

## 2. Reviewer Test Instructions (Draft for Meta App Review)
> **Application Access:**
> 1. Navigate to `https://app.postnexa.world/login`.
> 2. Sign in with the provided reviewer test account:
>    - Email: `<REVIEWER_TEST_EMAIL>`
>    - Password: `<REVIEWER_TEST_PASSWORD>`
> 3. **Facebook Pages Flow:** Go to **Connected Accounts** (`/accounts`), click **Connect Facebook**, approve the requested permissions in Facebook Login, select a test Facebook Page on `/accounts/meta/select`, and save. Go to **Create Post** (`/create-post`) to publish a test post/image/video to the selected Page, or go to **Facebook Auto DM** (`/facebook-auto-dm`) to view Page posts and configure a comment-triggered private reply rule.
> 4. **Instagram Business Flow:** Go to **Connected Accounts** (`/accounts`), click **Connect Instagram**, sign in with the test Instagram Business account, and approve permissions. Go to **Create Post** (`/create-post`) to publish an image or Reel, or go to **Instagram Auto DM** (`/instagram-auto-dm`) to enable Auto DM and attach a keyword rule to a post.

---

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

---

## 4. Screencast Checklist
Record clean, unedited screen recordings showing the full end-to-end flow on `https://app.postnexa.world`:
- [ ] **Screencast 1 (`pages_show_list`, `pages_manage_posts`):** Sign in to PostNexa → Connect Facebook → Select Page on `/accounts/meta/select` → Create & publish a post to the Page → Show the live post on Facebook.
- [ ] **Screencast 2 (`pages_read_engagement`, `pages_manage_metadata`, `pages_messaging`):** Open `/facebook-auto-dm/create` → Select connected Page & fetch Page posts → Create keyword rule → Comment keyword on the Facebook Page post → Show automated private reply received in Messenger and `SENT` status in `/facebook-auto-dm/activity`.
- [ ] **Screencast 3 (`instagram_business_basic`, `instagram_business_content_publish`):** Connect Instagram on `/accounts` → Show connected profile → Create & publish an image or Reel on `/create-post` → Show the live post on Instagram.
- [ ] **Screencast 4 (`instagram_business_manage_comments`, `instagram_business_manage_messages`):** Open `/instagram-auto-dm` → Enable Auto DM → Create keyword rule on a media item → Comment keyword on the Instagram post → Show automated private reply received in Instagram DM and `SENT` status in `/instagram-auto-dm/activity`.
