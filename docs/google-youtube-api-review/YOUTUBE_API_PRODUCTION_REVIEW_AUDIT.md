# PostNexa — YouTube API Production Review: Technical Audit & Compliance Report

> **Target Platform:** Google Cloud Console / YouTube API Services Verification Team  
> **Production Application:** [https://app.postnexa.world](https://app.postnexa.world)  
> **Production Worker Target:** `postnexa-production`  
> **Active Production Version:** `427a93a4-f9d6-4540-b8c9-270eb7769dac`  
> **Database Architecture:** Supabase PostgreSQL (`vxrlxneexwpctvhkovbk`) via Cloudflare Hyperdrive (`285138a3ff9840f39c0b083cb1f3eb7e`)  
> **Google OAuth Client ID:** `1060685746552-3ko77k90n51nu0g7o9mnvcr1solrm15k.apps.googleusercontent.com`  
> **Authorized YouTube Channel:** `Post Nexa` (`UCXDBcnztMHaJOZIo7E9h74Q`)  
> **Verified Published YouTube Video:** [https://www.youtube.com/watch?v=aPfTqS5CKJ8](https://www.youtube.com/watch?v=aPfTqS5CKJ8)  

---

## 1. Technical Audit of Current Production Deployment

### 1.1 Deployment & Worker Identity
- **Host**: `app.postnexa.world` (Custom domain on Cloudflare Workers)
- **Deployment Platform**: Cloudflare Workers + OpenNext Next.js 14.2
- **Database**: 100% Free Supabase PostgreSQL instance in Northeast Asia (Seoul, `ap-northeast-2`) connected through Cloudflare Hyperdrive pooler on port 5432.
- **Media Storage**: Cloudflare R2 Bucket `postnexa-media` with direct binary streaming support.
- **Worker Configuration**: Fully locked down with zero secret exposure.

### 1.2 YouTube OAuth Architecture
- **Initiation Endpoint**: `/api/oauth/youtube/connect`
  - Validates active user session.
  - Generates 256-bit cryptographically secure state token.
  - Hashes state using SHA-256 and persists in PostgreSQL with a 10-minute expiry bound to user ID and workspace ID.
  - Redirects user to Google OAuth 2.0 endpoint (`https://accounts.google.com/o/oauth2/v2/auth`).
- **OAuth Scopes Enforced**:
  - `https://www.googleapis.com/auth/youtube.upload`
  - `https://www.googleapis.com/auth/youtube.readonly`
  - Parameters: `access_type=offline`, `prompt=consent`, `response_type=code`.
- **Callback Endpoint**: `/api/oauth/youtube/callback`
  - Consumes and invalidates state hash (`consumedAt: new Date()`) preventing replay attacks.
  - Exchanges authorization code for access and refresh tokens at `https://oauth2.googleapis.com/token`.
  - Verifies presence of `youtube.upload` scope in granted scopes.
  - Queries channel info via `https://youtube.googleapis.com/youtube/v3/channels?part=snippet&mine=true`.
  - Encrypts access and refresh tokens at rest with AES-256-CBC.
  - Uses Prisma `upsert` on `token` relation to ensure existing or reconnected accounts never fail with `P2025`.
  - Returns structured `postMessage` to parent window to auto-refresh UI.

---

## 2. OAuth Scopes & App Feature Mapping

| Requested OAuth Scope | Google Consent Text | Exact Functionality in PostNexa | Justification & Need |
| :--- | :--- | :--- | :--- |
| `https://www.googleapis.com/auth/youtube.upload` | *Manage your YouTube videos* | - Resumable video upload pipeline (`integrations/youtube/index.ts`)<br>- Publishing scheduled posts and instant posts to YouTube<br>- Setting video metadata (Title, Description, Tags, Category, Privacy) | **Core Feature:** Required to publish videos and YouTube Shorts directly to the user's channel without leaving the PostNexa dashboard. |
| `https://www.googleapis.com/auth/youtube.readonly` | *View your YouTube account* | - Retrieving channel title, channel ID, and avatar (`getYouTubeChannelInfo`)<br>- Verifying channel connection status<br>- Querying video processing status (`uploadStatus: processed`) via YouTube Data API | **Account Verification & Observability:** Required to display connected channel identity on the dashboard and verify that uploaded videos have completed YouTube processing. |

---

## 3. Verified Live YouTube Publishing Evidence

In live production tests, a real unlisted video was published and verified through the complete pipeline:
- **Video ID**: `aPfTqS5CKJ8`
- **YouTube Watch URL**: [https://www.youtube.com/watch?v=aPfTqS5CKJ8](https://www.youtube.com/watch?v=aPfTqS5CKJ8)
- **YouTube Embed URL**: `https://www.youtube.com/embed/aPfTqS5CKJ8`
- **Channel**: `Post Nexa` (`UCXDBcnztMHaJOZIo7E9h74Q`)
- **Video Title**: `PostNexa Verification Test Video (Unlisted)`
- **Visibility**: `unlisted`
- **Upload Status**: `processed`
- **Publishing Guard**: Enforced via `ALLOW_YOUTUBE_LIVE_PUBLISH="true"` and `YOUTUBE_LIVE_CHANNEL_ID="UCXDBcnztMHaJOZIo7E9h74Q"`.

---

## 4. Test Suite & Verification Results

All automated tests in the repository pass with 100% success rate:
- `tests/youtube-oauth-callback-resilience.test.ts`: **PASS (4/4)**
- `tests/google-oauth-compliance-remediation.test.ts`: **PASS (18/18)**
- `tests/youtube-publishing-guard.test.ts`: **PASS (20/20)**
- `tests/youtube-resumable-continuation-and-idempotency.test.ts`: **PASS (6/6)**
- `npx tsc --noEmit`: **PASS (0 errors)**
- `npm run build:cloudflare`: **PASS** (Zero warnings, production bundle ready)
