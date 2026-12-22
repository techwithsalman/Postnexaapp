# PostNexa — Remaining Tasks Before Full Production & Meta App Review

**Current Status:** Deployed at commit `18916703f8562679ae6882ee9d1c649c6892b682` (`postnexa-production`, Version `4e99a4d2-3077-46ca-87d2-56536fe2c75d`). Real customer publishing is safely disabled.

---

## 1. Meta Developer Dashboard Tasks
1. **Configure Facebook Page Webhook (`NOT CONFIGURED`):**
   - In Meta for Developers → `PostNexa` (`1131655072633689`) → **Use cases → Manage everything on your Page → Webhooks**:
     - Set **Callback URL:** `https://app.postnexa.world/api/webhooks/facebook`
     - Set **Verify token:** matching `META_WEBHOOK_VERIFY_TOKEN` on `postnexa-production`
     - Click **Verify and save** and subscribe to **`feed`** (`v27.0`).
2. **Clean Up Unused Meta Permissions (Before Submission):**
   - Ensure `whatsapp_business_messaging`, `whatsapp_business_management`, `pages_manage_engagement`, and `instagram_manage_comments` are not included in the App Review submission.

## 2. Production Configuration Tasks (When Ready to Go Live)
1. **Enable Scheduled Publishing Cron (if using Cloudflare Cron):**
   - Uncomment `triggers.crons` (`* * * * *`) in `wrangler.production.jsonc` (or configure an external cron calling `POST https://app.postnexa.world/api/queue/process` with `CRON_SECRET`).
2. **Enable Live Publishing (Only When Approved):**
   - For controlled reviewer/admin testing: set `"ALLOW_META_LIVE_PUBLISH": "true"` in `wrangler.production.jsonc` and deploy.
   - For all customers: set `"DISABLE_REAL_PUBLISHING": "false"` and `"STAGING_MODE": "false"` in `wrangler.production.jsonc` and deploy.
3. **Reconnect Pre-Existing Accounts (If Any):**
   - Any Facebook Pages or Instagram Auto DM accounts connected *prior* to commit `1891670` should be reconnected once so `metaUserId` and `autoDmIgUserId` are populated in `OAuthToken.scope` and `subscribed_apps` is triggered.

## 3. App Review Preparation & Live Verification
1. **Publish App / Switch Mode When Ready:** Meta notes that live webhook delivery (`comments` and `feed`) requires the app to be in published/live state.
2. **Record Screencasts:** Record live screencasts for Facebook Page connection + publishing + Auto DM, and Instagram connection + publishing + Auto DM.
3. **Submit Meta App Review:** Submit only after all items above are verified.
