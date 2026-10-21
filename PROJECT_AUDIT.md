# PostNexa — Comprehensive Project Audit (Phase 2: AI Content Studio)

**Product:** PostNexa  
**Repository:** `techwithsalman/Postnexaapp`  
**Production URL:** `https://app.postnexa.world`  
**Worker:** `postnexa-production`  
**Branch:** `cloudflare-staging`  
**Audit Date:** October 21, 2026  
**Auditor:** Antigravity AI Engineering Assistant  

---

## 1. Executive Summary

This audit assesses the current state of the PostNexa application codebase to establish a concrete, evidence-backed foundation for **Phase 2: AI Content Studio** (Canva/Ocoya-style integrated content designer, template library, brand kit, AI design assistance, and direct publishing workflow).

Every finding in this document was verified by inspecting the actual source code, database schema, routing architecture, Cloudflare bindings, and production configuration.

---

## 2. Detailed Codebase Audit by Functional Area

### 2.1 Dashboard Pages, Navigation & UI System

| Page / Component | Route / Location | Status | Analysis & Evidence |
| :--- | :--- | :--- | :--- |
| **Sidebar Navigation** | `components/layout/Sidebar.tsx` | **Fully Implemented** | Clean, responsive sidebar with active route highlighting, workspace switcher, and user identity hydration via `/api/auth/me`. Contains links to Dashboard, Create Post, Bulk Upload, Calendar, Scheduled, Published, Accounts, Analytics, Auto DMs, Team, Billing, and Settings. |
| **App Layout Shell** | `components/layout/AppLayout.tsx` | **Fully Implemented** | Provides standard responsive wrapper with desktop sidebar, mobile drawer, and top navigation header (`Header.tsx`). |
| **Header & Notifications** | `components/layout/Header.tsx`, `NotificationsDrawer.tsx` | **Fully Implemented** | Workspace selector, profile dropdown, logout trigger, and interactive slide-over notification drawer connected to `/api/notifications`. |
| **Main Dashboard** | `app/(dashboard)/dashboard/page.tsx` | **Fully Implemented** | Displays post stats (drafts, scheduled, published, failed), upcoming scheduled posts, account status badges, and recent publishing activity. |
| **Content Calendar** | `app/(dashboard)/calendar/page.tsx` | **Fully Implemented** | Interactive month/week calendar view showing scheduled and published posts with time, thumbnail, and status badge. Supports drag/click date scheduling. |
| **Scheduled Posts View** | `app/(dashboard)/scheduled/page.tsx` | **Fully Implemented** | Detailed list view of pending posts with cancellation, immediate publish, and rescheduling capabilities. |
| **Published Posts View** | `app/(dashboard)/published/page.tsx` | **Fully Implemented** | History table/grid showing confirmed published posts with live external links, platform post IDs, and timestamps. |
| **Bulk Video Upload** | `app/(dashboard)/bulk-upload/page.tsx` | **Fully Implemented** | Multi-video uploader supporting batch scheduling with CSV and staggered interval distribution. |
| **Connected Accounts** | `app/(dashboard)/accounts/page.tsx` | **Fully Implemented** | Multi-platform account management (Instagram, Facebook Pages, TikTok, LinkedIn, YouTube, X, Pinterest). Handles connect, reconnect, disconnect, and mock demo toggles. |
| **Instagram / Facebook Auto DM**| `app/(dashboard)/instagram-auto-dm/`, `facebook-auto-dm/` | **Fully Implemented** | Keyword-based automated comment responder and direct message dispatcher with audit logging. |
| **Team Management** | `app/(dashboard)/team/page.tsx` | **Fully Implemented** | Workspace member invitation, role assignment (`OWNER`, `ADMIN`, `EDITOR`, `VIEWER`), and member removal. |
| **Billing & Plans** | `app/(dashboard)/billing/page.tsx` | **Fully Implemented** | Displays active plan tier, limits, payment history, and integration with Safepay and manual bank transfer. |
| **Settings** | `app/(dashboard)/settings/page.tsx` | **Fully Implemented** | Workspace name, default timezone (`Asia/Karachi` default), notification preferences, and danger zone actions. |
| **Super Admin Shell** | `app/super-admin/`, `components/layout/SuperAdminShell.tsx` | **Fully Implemented** | Administrative dashboard restricted to `postnexa.online@gmail.com` for system metrics, user impersonation, plan overrides, usage credits, and diagnostics. |

---

### 2.2 Media Library, Image Upload & Cloudflare R2 Storage

| Feature / Subsystem | Location | Status | Analysis & Evidence |
| :--- | :--- | :--- | :--- |
| **Cloudflare R2 Native Binding** | `lib/storage/r2.ts` (`getR2Bucket()`) | **Fully Implemented** | Direct access to Cloudflare Worker R2 bucket binding (`env.R2_BUCKET`), eliminating egress charges and providing low-latency storage operations at the edge. |
| **S3 SDK Fallback Client** | `lib/storage/r2.ts` (`getR2Client()`) | **Fully Implemented** | Uses `@aws-sdk/client-s3` and `@aws-sdk/s3-request-presigner` as fallback when running in local Node development mode. |
| **Direct Server Upload** | `app/api/upload/route.ts` | **Fully Implemented** | Server-side upload handler validating mime types (`image/jpeg`, `image/png`, `image/webp`, `image/gif`, `video/mp4`, `video/quicktime`), enforcing 50MB limits, asserting workspace storage quotas, saving to R2, and inserting `MediaAsset` records into PostgreSQL. |
| **Presigned URL Upload** | `app/api/upload/presigned/route.ts` | **Fully Implemented** | Generates presigned S3 PUT URLs for direct browser-to-R2 uploads, bypassing worker request body size limits. |
| **Multipart Video Upload** | `app/api/upload/multipart/route.ts` | **Fully Implemented** | Multi-part chunked upload pipeline for 50MB–500MB videos. |
| **Streaming Media Proxy** | `app/api/media/[...key]/route.ts` | **Fully Implemented** | High-performance edge streaming proxy reading directly from R2 binding. Supports HTTP `Range` headers for video scrubbing, immutable cache headers, and content negotiation. |
| **Standalone Media Library Gallery** | `app/(dashboard)/media/` | **Missing** | There is currently **no dedicated Media Library page** or gallery UI. Users cannot browse previously uploaded assets, search their media, filter by images/videos, or reuse uploaded assets across posts without re-uploading. |
| **Workspace Media List API** | `app/api/media/route.ts` | **Missing** | There is currently **no API endpoint** to retrieve a paginated or filtered list of `MediaAsset` records for a workspace. |
| **Media Asset Deletion API** | `app/api/media/[id]` | **Missing** | No endpoint exists to safely delete an asset from R2 and PostgreSQL with referential integrity checks (e.g. verifying it is not linked to pending scheduled posts). |

---

### 2.3 Post Composer & Scheduling Workflows

| Feature | Location | Status | Analysis & Evidence |
| :--- | :--- | :--- | :--- |
| **Multi-Platform Composer** | `app/(dashboard)/create-post/page.tsx` | **Fully Implemented** | Rich post creator supporting simultaneous posting to 7 platforms. Supports Master Caption, platform-specific overrides, hashtags, contentType selection, and account toggling. |
| **Session Draft Persistence** | `create-post/page.tsx` (`COMPOSER_DRAFT_KEY`) | **Fully Implemented** | Draft state is continuously synced to browser `sessionStorage` (`smos:create-post-composer`), allowing lossless page navigation. |
| **Media Attachment to Composer** | `create-post/page.tsx` (`mediaFile`) | **Fully Implemented** | Handles drag-and-drop and file input uploads. Displays real-time upload progress, preview thumbnail, and file metadata. Stores `mediaAssetId` in `ContentPost`. |
| **Timezone-Aware Scheduling** | `lib/timezone.ts`, `create-post/page.tsx` | **Fully Implemented** | Converts user-selected date/time in workspace timezone (`Asia/Karachi`) to UTC ISO string before storing in database. |
| **Publishing Queue & Worker** | `app/api/queue/process/route.ts`, `lib/queue/` | **Fully Implemented** | Automated queue processor picking up `SCHEDULED` posts and executing publishing jobs per platform. |
| **Admin Real-Publishing Guard**| `lib/platforms.ts` (`ALLOW_META_LIVE_PUBLISH`) | **Fully Implemented** | Restricts real Meta publishing to Instagram `@postnexa.online` and Facebook Page `Digital Vibes Hub`. All other accounts remain safely simulated without generating broken public links. |
| **External Media Ingestion** | `create-post/page.tsx` | **Partially Implemented** | The composer can receive draft state via `sessionStorage`, but does not currently accept URL search parameters (e.g. `/create-post?mediaId=...`) to directly open with a pre-selected media asset. |

---

### 2.4 AI Caption & Hashtag Studio (Gemini Integration)

| Feature | Location | Status | Analysis & Evidence |
| :--- | :--- | :--- | :--- |
| **Gemini Flash Lite Engine** | `lib/ai/service.ts`, `lib/ai/prompts.ts` | **Fully Implemented** | Production-ready Gemini integration (`gemini-flash-lite-latest` with automated 404 fallback to `gemini-3.8-flash` and `gpt-4o-mini`). |
| **Three Length Tiers** | `lib/ai/prompts.ts`, `lib/ai/validator.ts` | **Fully Implemented** | Generates exactly 3 distinct variations: `SHORT` (50–150 chars), `MEDIUM` (150–400 chars), and `LONG` (400–900 chars), with platform-specific budget caps for X (≤280 total) and Pinterest (≤500 total). |
| **Single-Variation Regeneration**| `lib/ai/service.ts`, `AiCaptionModal.tsx` | **Fully Implemented** | Individual "Regenerate" button on each variation card that requests only that specific length tier without disturbing the other two. |
| **Master Caption Insertion** | `components/ai/AiCaptionModal.tsx` | **Fully Implemented** | One-click insertion into Create Post master text area with "Replace Caption" and "Append to Caption" modes. |
| **Credit & Quota Management** | `lib/ai/credits.ts` | **Fully Implemented** | Dual-tier rate limiting (in-memory + PostgreSQL distributed timestamps), row-level locks on `Workspace`, shared 10 RPM / 20 RPD Gemini limits, credit reservations, and automatic refunds on failure. |
| **Super Admin Access Guard** | `app/api/ai/generate-caption/route.ts` | **Fully Implemented** | Server-side restriction (`AI_ADMIN_ONLY=true`) restricting AI calls to Super Admin (`postnexa.online@gmail.com`). |

---

### 2.5 Database Models & Schema Structure (Prisma / Neon PostgreSQL)

| Model Name | Table Purpose | Phase 2 Content Studio Relevance |
| :--- | :--- | :--- |
| `Workspace` | Tenant boundary for all data | Top-level parent for all brand kits, design projects, and media assets. |
| `User` | User accounts and authentication | Author/creator relationship on design projects. |
| `MediaAsset` | Uploaded images and videos | Target destination for exported canvas graphics (PNG, JPG, WebP). |
| `ContentPost` | Multi-platform post container | Accepts `mediaAssetId` from exported studio designs. |
| `PlatformPost` | Platform-specific posting record | Holds platform overrides, hashtags, and metadata. |
| `Subscription` & `Plan` | Billing tiers and feature limits | Controls studio limits (e.g. number of brand kits, saved designs, AI credits). |
| `UsagePeriod` & `UsageCredit`| Usage accounting | Tracks storage bytes and monthly limits. |
| `ActivityLog` | Audit trail | Logs design creation, export, and brand kit modifications. |
| **`BrandKit`** | **Missing** | Model needed to store brand colors, fonts, logos, and style rules per workspace. |
| **`DesignProject`** | **Missing** | Model needed to persist editable canvas JSON, dimensions, thumbnail, and version. |
| **`DesignTemplate`** | **Missing** | Model needed for pre-built social media templates (system and user-created). |

---

### 2.6 Image Editing, Canvas, Templates & Brand Kit Features

| Feature | Codebase State | Status | Detailed Finding |
| :--- | :--- | :--- | :--- |
| **Canvas Design Editor** | None | **Missing** | No canvas element, drawing library, or visual layout tool exists. Only video thumbnail extraction uses native 2D canvas in `lib/video-thumbnail.ts`. |
| **Social Media Templates** | None | **Missing** | No pre-designed templates, layout blueprints, or dimension presets exist. |
| **Brand Kit** | None | **Missing** | No mechanism exists to store brand logos, primary/secondary colors, typography, or brand guidelines. |
| **Editable Design Persistence** | None | **Missing** | No database model, API endpoint, or storage structure exists to save and reload graphic design projects. |
| **Image Export Pipeline** | None | **Missing** | No client-to-R2 export pipeline exists to convert an editable canvas into a web-optimized social media image (PNG/JPG/WebP) and register it as a `MediaAsset`. |

---

### 2.7 Subscriptions, Plan Limits & Permissions

| Plan Code | AI Credits / Mo | Max Social Accounts | Monthly Posts | Storage Limit | Auto DM Rules |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **FREE** | 50 | 4 | 100 | 500 MB | 3 |
| **STARTER** | 300 | 15 | 500 | 5 GB | 20 |
| **PRO** | 1,500 | 30 | 1,500 | 25 GB | 75 |
| **AGENCY** | 5,000 | 100 | 5,000 | 100 GB | 250 |

* **Analysis:** The existing billing framework (`lib/billing/plan-limits.ts`) is cleanly architected around `PLAN_LIMITS`. Adding studio entitlements (e.g. `savedDesignsLimit`, `brandKitsLimit`, `aiStudioGenerations`) can be integrated additively without breaking billing.

---

### 2.8 Dependency Audit (Current vs. Required for Phase 2)

#### Existing Dependencies in `package.json`
* **UI & Styling:** `tailwindcss` 3.4.15, `lucide-react` 0.468.0, `clsx`, `tailwind-merge` — *Ready for studio toolbars and panels.*
* **Framework:** `next` 14.2.18, `react` 18.3.1, `react-dom` 18.3.1 — *Modern React hook architecture.*
* **Database & Cloud:** `@prisma/client` 5.22.0, `@neondatabase/serverless`, `@opennextjs/cloudflare` 1.15.1, `@aws-sdk/client-s3` — *Serverless PostgreSQL and R2 ready.*

#### Dependencies Required for Phase 2 AI Content Studio
1. **`fabric` (v5.3.0 or v6.x):**
   * *Purpose:* Canva-style interactive canvas engine (IText, Rect, Circle, Image, Group, z-index, selection handles, rotation, JSON serialization `canvas.toJSON()`, and high-DPI export `canvas.toDataURL()`).
   * *Runtime Compatibility:* 100% client-side DOM. Zero impact on Cloudflare Worker server bundle. Loaded via dynamic import (`ssr: false`).
2. **`canvas-confetti` (Optional, dev-only):** For celebratory export feedback.
3. **No heavy server-side image manipulation binaries (e.g. `sharp`, `canvas` native C++ bindings):**
   * *Critical Architecture Rule:* Cloudflare Workers cannot run native C++ node modules like `sharp`. All canvas rasterization, cropping, resizing, and filtering **must occur client-side in the browser** using HTML5 Canvas / Fabric.js. The final rendered `Blob` (image/png or image/jpeg) is sent directly to `/api/upload` as standard binary data.

---

## 3. Comprehensive Feature Classification Summary

### Fully Implemented
1. Multi-platform social OAuth (Meta / Instagram Graph API, TikTok, LinkedIn, YouTube, X, Pinterest).
2. Cloudflare Worker R2 native storage binding and media streaming proxy (`/api/media/[...key]`).
3. Dual-tier direct and presigned media upload pipelines.
4. Create Post composer with multi-account selection, custom captions, hashtags, and scheduling.
5. Timezone-aware scheduling engine with UTC database synchronization.
6. Gemini Flash Lite AI Caption & Hashtag Studio with 3 length tiers (`SHORT`, `MEDIUM`, `LONG`), regeneration, and credit holds.
7. Role-based workspace authentication, session management, and Super Admin system shell.
8. Neon PostgreSQL database with Prisma schema, connection pooling, and atomic transaction locks.

### Partially Implemented
1. **Create Post Draft Ingestion:** Works via `sessionStorage`, but lacks URL query parameter ingestion (e.g. `/create-post?mediaId=...`) to receive images directly from other views.
2. **Media Usage Tracking:** Tracks byte count in `UsagePeriod`, but lacks a visual gallery to view and manage stored assets.

### Missing
1. **AI Content Studio Editor:** No visual canvas designer for social media graphics.
2. **Social Media Template Library:** No pre-built templates for Instagram, Facebook, TikTok, YouTube, LinkedIn, or Pinterest.
3. **Brand Kit Manager:** No facility to store brand colors, fonts, logos, and apply them across designs.
4. **Editable Design Storage:** No database tables or API routes to save, list, rename, duplicate, and reopen canvas projects.
5. **Standalone Media Library:** No workspace media gallery to search, preview, and reuse uploaded assets.
6. **AI Design Layout Generator:** No prompt builder to translate topics into structured canvas layouts (headlines, color schemes, badges).

### Broken or Requiring Improvement
1. **Media Asset Discovery:** When a user uploads an image in Create Post, it cannot be reused in another post without uploading the file a second time from disk. The new Media Library and Studio asset picker will resolve this permanently.

---

## 4. Reusable Architectural Assets

The following existing subsystems will be directly reused without modification:

1. **Authentication & Workspaces:** `getSession()` in `lib/auth.ts` will provide tenant isolation (`workspaceId`) and author verification (`userId`).
2. **Media Storage Pipeline:** `uploadMediaAsset()` in `lib/storage/r2.ts` and `POST /api/upload` will receive exported canvas images from the Studio, store them in Cloudflare R2, and create `MediaAsset` records.
3. **Media Streaming:** `GET /api/media/[...key]` will serve exported graphics and brand logos with fast caching and CDN distribution.
4. **AI Foundation:** `callGeminiApi()` in `lib/ai/service.ts` will power the AI Design Assistant to generate structured design copy and layouts.
5. **Billing & Credit System:** `lib/ai/credits.ts` and `lib/billing/plan-limits.ts` will govern AI layout generations and storage quotas.
6. **Post Composer:** `create-post/page.tsx` will receive the exported `MediaAsset` to immediately schedule and publish designs across all connected social channels.
