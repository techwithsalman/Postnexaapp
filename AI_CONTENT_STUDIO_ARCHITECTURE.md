# PostNexa — AI Content Studio Technical Architecture

**Component:** Phase 2: AI Content Studio  
**Target Environment:** Cloudflare Workers (OpenNext) + Neon PostgreSQL + Cloudflare R2  
**Document Version:** 1.0.0  
**Date:** October 21, 2026  

---

## 1. Architectural Overview & Design Philosophy

The **AI Content Studio** is an integrated visual design suite built directly into PostNexa. Rather than requiring users to switch between Canva or Photoshop and then download and re-upload files, PostNexa provides an in-dashboard design workflow where graphics can be designed, enhanced with AI, branded with 1-click styling, and sent straight to the multi-platform post composer.

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                       POSTNEXA AI CONTENT STUDIO                            │
├─────────────────────┬──────────────────────────┬────────────────────────────┤
│ Left Drawer         │ Center Responsive Stage  │ Right Properties Panel     │
│ ─────────────────── │ ──────────────────────── │ ────────────────────────── │
│ • Templates Gallery │ • Pan & Zoom Controls    │ • Typography & Fonts       │
│ • Elements & Shapes │ • Multi-Ratio Artboard   │ • Color Fill & Gradients   │
│ • Custom Text Presets│ (1:1, 9:16, 16:9, etc.) │ • Opacity & Blending       │
│ • Brand Kit Assets  │ • Drag/Resize/Rotate     │ • Layering & Alignment     │
│ • Media Uploads     │ • Smart Guides & Snapping│ • Shadow & Effects         │
│ • AI Design Copilot │ • Undo/Redo & Autosave   │ • Quick Brand Styler       │
└─────────────────────┴──────────────────────────┴────────────────────────────┘
                                   │
                                   ▼
             Export Canvas (High-DPI Client-Side Render)
                                   │
             ┌─────────────────────┴──────────────────────┐
             ▼                                            ▼
Save Design Project (PostgreSQL)            Save Media Asset (Cloudflare R2)
  • Project Title                             • Key: `workspaces/{id}/media/...`
  • Canvas JSON State                         • High-Res PNG / JPG / WebP
  • Dimensions & Version                      • Database `MediaAsset` Record
             │                                            │
             └─────────────────────┬──────────────────────┘
                                   ▼
                   Send to Post Composer (/create-post)
                     • Auto-attaches Media Asset
                     • Retains Design Project ID link
                     • Pre-populates AI Caption & Schedule
```

---

## 2. Canvas Engine Evaluation & Selection

We evaluated the leading open-source web canvas libraries against PostNexa's architecture:

| Criterion | **Fabric.js (Recommended)** | **Konva.js / React-Konva** | **Native HTML5 Canvas** |
| :--- | :--- | :--- | :--- |
| **Interactive Controls** | **Built-in:** Native resize handles, rotation point, corner styling, multi-selection bounding box. | Custom Transformer component required; more boilerplate. | None. Must be built from scratch. |
| **In-Canvas Text Editing** | **Native `IText` & `Textbox`:** Direct double-click editing, auto word wrapping, font styling, line height, char spacing. | Requires HTML `<textarea>` overlays positioned over canvas coordinates. | None. |
| **JSON Serialization** | **Native:** `canvas.toJSON()` and `canvas.loadFromJSON()` are human-readable, lossless, and standardized. | Custom serialization logic needed for complex nested groups and images. | Manual state serialization required. |
| **Export Quality** | **High-DPI:** `canvas.toDataURL({ multiplier: 2 })` renders crisp 2x/3x retina images (e.g. 2160x2160 from 1080x1080 canvas). | Supported via `stage.toDataURL({ pixelRatio: 2 })`. | Supported via custom offscreen canvas. |
| **Next.js SSR Safety** | Excellent when loaded via dynamic client import (`ssr: false`). Zero server footprint. | Requires client-only boundary. | Native. |
| **Cloudflare Worker Impact** | **0 KB server impact.** Fully executed in browser DOM. | 0 KB server impact. | 0 KB server impact. |
| **Ecosystem & Community** | Decades of battle-testing, thousands of open-source plugins, filters, SVG parsing. | Strong for gaming and canvas animation, weaker for DTP text tools. | Raw browser API. |

### Decision
**Fabric.js (v5.3.0 / v6.x)** is selected as the core engine. It delivers the precise feature set needed for a Canva/Ocoya-style experience with native JSON serialization and zero server-side baggage.

---

## 3. Cloudflare Workers Compatibility & Edge Rendering Strategy

### Critical Constraint
Cloudflare Workers run in V8 isolate environments without Node.js C++ bindings. This means native image manipulation libraries such as `sharp`, `jimp`, or `node-canvas` **cannot run on the Cloudflare Worker server**.

### The Solution: Client-Side Edge Rasterization Pipeline
All canvas manipulation, rendering, layer composition, and file encoding are performed **in the client's browser** via the HTML5 Canvas API and Web APIs:

1. **Client-Side Rendering:**
   * User builds graphic on the interactive Fabric.js canvas.
   * On export, Fabric renders an offscreen canvas at full target resolution (e.g., `1080x1080` or `1920x1080` with `multiplier: 2` for high-DPI clarity).
   * Browser converts canvas to a binary `Blob`:
     ```typescript
     canvas.getElement().toBlob((blob) => { ... }, 'image/png', 1.0);
     ```
2. **Standard Upload Ingestion:**
   * The binary `Blob` is uploaded directly via PostNexa's existing `POST /api/upload` endpoint using `FormData`.
   * The server-side Worker receives standard `multipart/form-data`, streams it straight into Cloudflare R2 (`env.R2_BUCKET`), and inserts a row into `MediaAsset`.
3. **No Duplicate Architecture:**
   * Zero custom server rendering code needed.
   * Full fidelity, zero font-rendering discrepancies between preview and export.
   * Negligible server CPU utilization on Cloudflare Workers.

---

## 4. Database Schema Extensions (PostgreSQL / Neon)

Three new models are introduced cleanly without modifying existing tables:

```prisma
// ==========================================
// PHASE 2: AI CONTENT STUDIO MODELS
// ==========================================

model BrandKit {
  id               String          @id @default(cuid())
  workspaceId      String
  name             String          @default("My Brand")
  logoUrl          String?
  logoMediaAssetId String?
  primaryColor     String          @default("#F16A21") // PostNexa Brand Orange default
  secondaryColor   String          @default("#1E293B") // Slate 800 default
  accentColor      String          @default("#FFCE38") // Warm Yellow default
  backgroundColor  String          @default("#FFFFFF")
  fontHeading      String          @default("Inter")
  fontBody         String          @default("Inter")
  tagline          String?
  website          String?
  handlesJson      String?         // JSON: { "instagram": "@postnexa.online", "facebook": "Digital Vibes Hub" }
  isDefault        Boolean         @default(true)
  createdAt        DateTime        @default(now())
  updatedAt        DateTime        @updatedAt

  workspace        Workspace       @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  designProjects   DesignProject[]

  @@index([workspaceId, isDefault])
}

model DesignProject {
  id                   String          @id @default(cuid())
  workspaceId          String
  userId               String
  title                String          @default("Untitled Design")
  category             String          @default("INSTAGRAM_POST") // INSTAGRAM_POST, INSTAGRAM_STORY, FACEBOOK_POST, TIKTOK_COVER, YOUTUBE_THUMBNAIL, LINKEDIN_POST, PINTEREST_PIN, CUSTOM
  width                Int             @default(1080)
  height               Int             @default(1080)
  canvasData           String          @db.Text // Full Fabric.js JSON state
  thumbnailUrl         String?         // Low-res preview thumbnail in R2
  exportedMediaAssetId String?         // Link to latest exported MediaAsset in R2
  brandKitId           String?
  templateId           String?
  version              Int             @default(1)
  isArchived           Boolean         @default(false)
  createdAt            DateTime        @default(now())
  updatedAt            DateTime        @updatedAt

  workspace            Workspace       @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  user                 User            @relation(fields: [userId], references: [id])
  brandKit             BrandKit?       @relation(fields: [brandKitId], references: [id], onDelete: SetNull)
  template             DesignTemplate? @relation(fields: [templateId], references: [id], onDelete: SetNull)

  @@index([workspaceId, isArchived, updatedAt])
  @@index([userId])
}

model DesignTemplate {
  id             String          @id @default(cuid())
  title          String
  description    String?
  category       String          // INSTAGRAM_POST, INSTAGRAM_STORY, FACEBOOK_POST, TIKTOK_COVER, YOUTUBE_THUMBNAIL, LINKEDIN_POST, PINTEREST_PIN
  niche          String          @default("GENERAL") // E_COMMERCE, AGENCY, TECH, REAL_ESTATE, FOOD, FITNESS, QUOTES, GENERAL
  width          Int             @default(1080)
  height         Int             @default(1080)
  canvasData     String          @db.Text // Blueprint JSON with placeholder tags
  thumbnailUrl   String          // Static SVG / WebP preview
  isSystem       Boolean         @default(true) // System templates vs user-created custom templates
  workspaceId    String?         // null for system-wide templates; workspaceId for private templates
  tags           String?         // Comma-separated search tags (e.g. "sale, minimal, bold, modern")
  sortOrder      Int             @default(0)
  createdAt      DateTime        @default(now())
  updatedAt      DateTime        @updatedAt

  designProjects DesignProject[]

  @@index([category, niche, isSystem])
  @@index([workspaceId])
}
```

---

## 5. Standard Social Media Dimension Specifications

The studio ships with pre-configured artboard presets tailored to all 7 supported platforms:

| Format Name | Category Identifier | Dimensions (W x H) | Aspect Ratio | Platform Target |
| :--- | :--- | :--- | :--- | :--- |
| **Instagram Square** | `INSTAGRAM_POST` | 1080 x 1080 px | 1:1 | Instagram Feed, Facebook Post |
| **Story / Reel / TikTok** | `INSTAGRAM_STORY` / `TIKTOK_COVER` | 1080 x 1920 px | 9:16 | Instagram Stories, TikTok, YouTube Shorts |
| **Instagram Portrait** | `INSTAGRAM_PORTRAIT` | 1080 x 1350 px | 4:5 | High-engagement Instagram Feed |
| **Facebook Shared Image** | `FACEBOOK_POST` | 1200 x 630 px | 1.91:1 | Facebook Feed & Link Previews |
| **YouTube Thumbnail** | `YOUTUBE_THUMBNAIL` | 1280 x 720 px | 16:9 | YouTube Video Covers |
| **LinkedIn Update** | `LINKEDIN_POST` | 1200 x 627 px | 1.91:1 | LinkedIn Post & Articles |
| **Pinterest Standard Pin** | `PINTEREST_PIN` | 1000 x 1500 px | 2:3 | Pinterest Feed & Boards |
| **Custom Size** | `CUSTOM` | User Defined (100–4000 px) | Variable | Custom banners and creative ads |

---

## 6. Canvas JSON Data Structure

The `canvasData` field stores Fabric.js serialized state including layer hierarchy, z-index, vector paths, fonts, and custom branding metadata:

```json
{
  "version": "5.3.0",
  "objects": [
    {
      "type": "rect",
      "version": "5.3.0",
      "left": 0,
      "top": 0,
      "width": 1080,
      "height": 1080,
      "fill": "#FFF9F5",
      "selectable": false,
      "name": "background-canvas"
    },
    {
      "type": "textbox",
      "version": "5.3.0",
      "left": 80,
      "top": 240,
      "width": 920,
      "text": "SCALE YOUR BRAND WITH POSTNEXA",
      "fontSize": 64,
      "fontWeight": "800",
      "fontFamily": "Inter",
      "fill": "#1E293B",
      "textAlign": "left",
      "lineHeight": 1.1,
      "role": "heading",
      "brandColorSlot": "primary"
    },
    {
      "type": "textbox",
      "version": "5.3.0",
      "left": 80,
      "top": 420,
      "width": 840,
      "text": "Automate multi-platform publishing, AI captions, and engagement from a single unified studio.",
      "fontSize": 28,
      "fontWeight": "400",
      "fontFamily": "Inter",
      "fill": "#64748B",
      "textAlign": "left",
      "lineHeight": 1.4,
      "role": "body",
      "brandColorSlot": "secondary"
    },
    {
      "type": "group",
      "left": 80,
      "top": 600,
      "role": "cta-badge",
      "objects": [
        {
          "type": "rect",
          "width": 260,
          "height": 64,
          "rx": 32,
          "ry": 32,
          "fill": "#F16A21",
          "brandColorSlot": "accent"
        },
        {
          "type": "text",
          "left": 36,
          "top": 18,
          "text": "TRY FOR FREE",
          "fontSize": 20,
          "fontWeight": "700",
          "fontFamily": "Inter",
          "fill": "#FFFFFF"
        }
      ]
    }
  ],
  "background": "#FFFFFF"
}
```

---

## 7. Autosave, Versioning & Conflict Resolution

1. **Debounced Autosave:**
   * Any canvas change (`object:modified`, `object:added`, `object:removed`) marks the state as dirty.
   * A 1500ms debounce timer triggers a background `PATCH /api/studio/projects/[id]` updating `canvasData` and incrementing `version`.
   * A visual status indicator in the top toolbar displays `"Saving..."` $\rightarrow$ `"All changes saved"`.
2. **Local Fallback:**
   * If network connection is interrupted, the latest state is stored in `localStorage` under `smos:studio-backup:[id]`.
   * Upon re-opening, if `localStorage` has a newer timestamp than the server record, the user is offered a 1-click restore.
3. **Manual Save Point:**
   * A `Ctrl+S` / `Cmd+S` keyboard shortcut immediately flushes dirty changes.

---

## 8. Brand Kit Architecture & 1-Click Styler

The Brand Kit allows social media managers and agency teams to store cohesive brand assets:
* **Palette:** Primary (`#F16A21`), Secondary (`#1E293B`), Accent (`#FFCE38`), Background (`#FFFFFF`).
* **Typography:** Heading font, body font.
* **Logos:** High-res transparent PNGs in R2.
* **Social Footers:** Handle text (e.g. `@postnexa.online`).

### The 1-Click "Apply Brand" Algorithm
When user clicks **Apply Brand Kit** on any template or design:
1. All canvas objects with `role: "heading"` receive `fontFamily = brandKit.fontHeading` and `fill = brandKit.primaryColor`.
2. All canvas objects with `role: "body"` receive `fontFamily = brandKit.fontBody` and `fill = brandKit.secondaryColor`.
3. Badges, CTA buttons, and accent lines receive `fill = brandKit.accentColor`.
4. Background canvas receives `fill = brandKit.backgroundColor`.
5. If canvas contains a placeholder logo element (`role: "logo"`), its source is swapped with `brandKit.logoUrl`.
6. Canvas re-renders instantly without altering positions, scales, or alignments.

---

## 9. AI Design Assistant: Layout Copilot vs. Real Image Generation

### A. AI Layout & Copy Copilot (Powered by existing Gemini Integration)
* **How It Works:** The existing Gemini engine (`gemini-flash-lite-latest`) is prompted with a topic (e.g. *"Flash 50% discount on summer shoes"*).
* **Gemini Returns Structured JSON:**
  ```json
  {
    "recommendedCategory": "INSTAGRAM_POST",
    "headline": "SUMMER FLASH SALE",
    "subheading": "Up to 50% off all handcrafted leather styles this weekend only.",
    "ctaText": "SHOP THE SALE",
    "badgeText": "LIMITED TIME",
    "palette": {
      "primary": "#E11D48",
      "secondary": "#1E293B",
      "accent": "#F59E0B",
      "background": "#FFF1F2"
    },
    "layoutTemplate": "SALE_BOLD_CENTER"
  }
  ```
* **Execution:** The studio applies this structured layout directly onto the Fabric.js canvas as editable vectors and textboxes.
* **Cost & Quota:** Consumes existing workspace AI credits (1 credit per generation) and operates within existing Gemini limits (10 RPM / 20 RPD Free Tier).
* **Benefit:** 100% editable, ultra-fast (<2s response time), zero extra API fees.

### B. Real Text-to-Image Generation Provider Assessment
For users who want genuine AI-synthesized background photos or illustrations (e.g. *"Photorealistic glass perfume bottle sitting on pink marble with sunbeams"*):

| Provider | Model | Quality | Cost per Image | Latency | Viability for PostNexa |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Google Cloud Vertex AI** | Imagen 3 (`imagen-3.0-generate-002`) | Exceptional photorealism, sharp text | ~$0.030 | 4–6s | **Recommended First Choice:** Matches Google Gemini ecosystem. Requires billing-enabled GCP project (Free Gemini text keys cannot generate Imagen images). |
| **Black Forest Labs (via Replicate / Together)** | FLUX.1 [schnell] | Near-instant, top-tier aesthetic, excellent typography | ~$0.003 | 1.5–2.5s | **Best Value Choice:** Ultra-low cost (10 images for 3 cents), rapid generation. |
| **Stability AI** | Stable Diffusion 3.5 Large / Core | Strong artistic control, stylization | ~$0.035–$0.065 | 5–8s | Good alternative, requires Stability API key balance. |
| **OpenAI** | DALL-E 3 | High prompt fidelity, strict safety filters | $0.040–$0.080 | 10–14s | Expensive, slower response times. |

### Architectural Recommendation
Phase 2 will implement the **AI Layout & Copy Copilot** first using the existing verified Gemini infrastructure. The Text-to-Image generation adapter will be designed as an optional pluggable driver (`lib/ai/image-generation/`), enabling workspaces or Super Admin to supply an Imagen 3 or FLUX API key without requiring it for standard canvas operations.

---

## 10. Direct Publishing Pipeline (Studio $\rightarrow$ Post Composer)

The workflow from completed design to live social media broadcast is 100% seamless:

```
[ Studio Canvas ]
       │  Click "Use in Post"
       ▼
[ Client Export ] ───> Renders 2x PNG Blob in memory
       │
       ▼
[ POST /api/upload ] ──> Streams to Cloudflare R2
       │                 Creates `MediaAsset` record
       ▼
[ Storage Success ] ───> Returns `mediaAsset.id` and URL
       │
       ▼
[ Session Sync ] ─────> Injects into `sessionStorage` (`smos:create-post-composer`)
       │                 Sets `mediaFile: { id, url, name, size, mimeType }`
       ▼
[ Redirect ] ──────────> `router.push('/create-post?fromStudio=true&designId=...')`
       │
       ▼
[ Create Post View ] ──> Composer opens immediately with:
                         • Attached high-res graphic in preview
                         • Multi-account selectors ready
                         • AI Caption generator pre-filled with design topic
                         • One-click Schedule or Instant Broadcast!
```

This guarantees **zero duplicate file uploads**, full compatibility with existing Instagram and Facebook publishing guards, and preservation of all existing scheduling logic.
