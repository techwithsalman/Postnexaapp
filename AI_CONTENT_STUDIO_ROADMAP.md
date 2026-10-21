# PostNexa — AI Content Studio Implementation Roadmap

**Product:** PostNexa  
**Feature:** Phase 2: AI Content Studio  
**Strategy:** Phased, Non-Destructive, Backward-Compatible Rollout  
**Date:** October 21, 2026  

---

## 1. Roadmap Overview & Timeline

The implementation of PostNexa's **AI Content Studio** is divided into five strictly sequential phases. Each phase is self-contained, fully testable, and guaranteed not to interfere with existing working features (OAuth, Instagram/Facebook live publishing, TikTok sandbox safeguards, R2 storage, or Gemini caption quotas).

```
Phase A: Foundation & Schema       Phase B: Canvas & Templates
┌───────────────────────────┐      ┌───────────────────────────┐
│ • Prisma Schema Extension │ ───> │ • Fabric.js Canvas Engine │
│ • Next.js Studio Routes   │      │ • Interactive Artboard    │
│ • Projects & Media APIs   │      │ • 40+ Social Templates    │
└───────────────────────────┘      └───────────────────────────┘
                                                 │
                                                 ▼
Phase D: AI Design Copilot         Phase C: Brand Kit & Projects
┌───────────────────────────┐      ┌───────────────────────────┐
│ • Gemini Layout Generator │ <─── │ • Brand Kit Management    │
│ • Structured Copy Engine  │      │ • 1-Click "Apply Brand"   │
│ • Text-to-Image Adapter   │      │ • Autosave & Versioning   │
└───────────────────────────┘      └───────────────────────────┘
              │
              ▼
Phase E: Publishing & Integration
┌───────────────────────────┐
│ • Studio -> Composer Pipe │
│ • High-DPI R2 Export      │
│ • E2E Tests & Production  │
└───────────────────────────┘
```

---

## 2. Phase-by-Phase Execution Plan

### Phase A: Database, Routes & Editor Foundation

#### Objectives
1. Extend Prisma schema with `BrandKit`, `DesignProject`, and `DesignTemplate` models without modifying existing tables.
2. Build core CRUD API endpoints for studio projects, templates, and workspace media assets.
3. Establish the base studio dashboard routing structure (`/studio`, `/studio/editor/[id]`, `/studio/templates`, `/studio/brand-kit`).

#### Exact Files to Create or Modify
* **Modify:** `prisma/schema.prisma` (Add `BrandKit`, `DesignProject`, and `DesignTemplate` models).
* **Create:** `prisma/migrations/20261022000000_add_ai_content_studio/migration.sql` (PostgreSQL baseline migration).
* **Create:** `app/api/studio/projects/route.ts` (List & Create design projects).
* **Create:** `app/api/studio/projects/[id]/route.ts` (Get, Update/Autosave, Delete project).
* **Create:** `app/api/studio/templates/route.ts` (List & Filter system and custom templates).
* **Create:** `app/api/media/route.ts` (Workspace media asset listing with pagination & mime filtering).
* **Modify:** `components/layout/Sidebar.tsx` (Add "AI Content Studio" navigation item).
* **Create:** `app/(dashboard)/studio/page.tsx` (Studio dashboard hub & "My Designs" view).
* **Create:** `app/(dashboard)/studio/editor/[id]/page.tsx` (Studio editor route container).

#### Database Changes
* New tables: `BrandKit`, `DesignProject`, `DesignTemplate`.
* Foreign keys to `Workspace` (Cascade delete on workspace removal) and `User`.
* Zero changes or migrations applied to existing tables (`User`, `Workspace`, `ContentPost`, `MediaAsset`, etc.).

#### Dependencies
* `fabric` (v5.3.0 or v6.x) — Added to `package.json` for client-side canvas.

#### Testing Requirements
* Test API authentication: Ensure `/api/studio/projects` enforces active workspace isolation.
* Test project CRUD: Create, read, patch, and delete a design project record.
* Run `npx tsc --noEmit` and Prisma client validation.

#### Risks & Mitigations
* *Risk:* Database migration locking on Neon PostgreSQL.  
  *Mitigation:* Create only additive tables with standard indexes; zero alter statements on existing production tables.

---

### Phase B: Canvas Editing & Template Library

#### Objectives
1. Implement the responsive interactive canvas artboard with Fabric.js.
2. Build canvas toolbar (undo, redo, zoom, pan, snap to center, grid lines, dimensions selector).
3. Build left drawer panels:
   * **Elements:** Rectangles, circles, stars, arrows, lines, badges.
   * **Text Presets:** Heading (H1), Subheading (H2), Body text (P), Callouts.
   * **Uploads:** Direct image upload and browsing existing workspace `MediaAsset` gallery.
4. Build right properties panel:
   * Font selector (Inter, Roboto, Poppins, Montserrat, Playfair Display).
   * Fill color, stroke color, gradient, opacity, shadow.
   * Alignment (left, center, right, top, middle, bottom), layer order (bring to front, send to back).
5. Pre-load 40+ professional social media templates across all platforms (Instagram, TikTok, Facebook, YouTube, LinkedIn, Pinterest).

#### Exact Files to Create
* `components/studio/CanvasStage.tsx` (Core interactive Fabric.js canvas wrapper).
* `components/studio/StudioToolbar.tsx` (Top navigation, title, undo/redo, zoom, export buttons).
* `components/studio/panels/ElementsPanel.tsx` (Shapes, icons, lines, decorative badges).
* `components/studio/panels/TextPanel.tsx` (Pre-styled typography blocks).
* `components/studio/panels/UploadsPanel.tsx` (Media library integration & file uploader).
* `components/studio/panels/PropertiesPanel.tsx` (Object-specific formatting controls).
* `components/studio/panels/TemplatesPanel.tsx` (Categorized template selector).
* `lib/studio/templates-data.ts` (System template definitions and blueprints).
* `lib/studio/canvas-utils.ts` (Canvas resizing, coordinate scaling, high-DPI export).

#### Dependencies
* `fabric` (Client-side interactive rendering).

#### Testing Requirements
* Verify text editing: Double-click to edit text, change font size, line spacing, font family.
* Verify shape transformations: Resize, rotate, and move shapes with bounding box snapping.
* Verify cross-browser canvas rendering on Chrome, Edge, Safari, Firefox.

#### Risks & Mitigations
* *Risk:* Server-side rendering crash when importing Fabric.js in Next.js.  
  *Mitigation:* Use Next.js `dynamic(() => import('@/components/studio/CanvasStage'), { ssr: false })` with a smooth skeleton loader.

---

### Phase C: Brand Kit & Saved Designs

#### Objectives
1. Implement the **Brand Kit Manager** (`/studio/brand-kit`).
2. Support brand logo upload (stored in R2), primary/secondary/accent color pickers, and font pairings.
3. Build the 1-click **"Apply Brand"** algorithm that transforms any template into the user's brand identity.
4. Enable autosave with debounced background synchronization and local storage conflict recovery.
5. Build the **"My Designs"** grid with rename, duplicate, search, and delete actions.

#### Exact Files to Create or Modify
* **Create:** `app/api/studio/brand-kit/route.ts` (GET & PUT brand kit settings).
* **Create:** `app/(dashboard)/studio/brand-kit/page.tsx` (Brand Kit UI).
* **Create:** `components/studio/BrandKitModal.tsx` (Quick brand selector inside editor).
* **Create:** `lib/studio/brand-applicator.ts` (Color and font mapping engine).
* **Create:** `components/studio/DesignsGrid.tsx` (Grid of saved projects with previews).
* **Modify:** `components/studio/StudioToolbar.tsx` (Add "Apply Brand" button and autosave indicator).

#### Testing Requirements
* Test "Apply Brand": Verify all text and shape colors instantly adopt the workspace Brand Kit colors.
* Test autosave: Simulate disconnect and verify changes persist after page reload.
* Test duplicate design: Clone an existing project and verify independent editing.

---

### Phase D: AI Design Assistant (Gemini Integration)

#### Objectives
1. Implement the **AI Design Copilot** inside the Studio editor.
2. Prompt Gemini (`gemini-flash-lite-latest`) to generate structured design copy and layouts from a user's topic.
3. Apply AI-generated headlines, subheadings, badges, and color schemes directly to the editable canvas.
4. Integrate with PostNexa's existing AI credit accounting and rate limiting.
5. Create an extensible Text-to-Image driver (`lib/ai/image-generation/`) for optional Imagen 3 / FLUX integration.

#### Exact Files to Create
* `lib/ai/studio-prompts.ts` (Prompt engineering for structured canvas layouts).
* `app/api/studio/ai/generate-layout/route.ts` (API endpoint returning structured canvas blueprints).
* `components/studio/panels/AiDesignAssistantPanel.tsx` (Prompt input, style picker, one-click "Generate Design").
* `lib/ai/image-generation/types.ts` (Abstract interface for text-to-image providers).
* `lib/ai/image-generation/imagen.ts` (Google Cloud Vertex AI Imagen 3 driver).

#### Dependencies
* Reuses existing Google Gemini API key and `lib/ai/service.ts`.

#### Testing Requirements
* Test prompt builder: Verify Gemini returns valid, parseable JSON matching the layout schema.
* Test canvas layout injection: Verify generated textboxes and colors are placed with proper coordinates.
* Test credit deduction: Verify 1 credit is deducted per layout generation and refunded on error.

---

### Phase E: Composer Integration, Testing & Production Deployment

#### Objectives
1. Connect the Studio **"Use in Post"** button to the Create Post composer (`/create-post`).
2. High-DPI client-side canvas rasterization (2x PNG) uploaded directly to Cloudflare R2 via `/api/upload`.
3. Ingest exported `MediaAsset` into `create-post/page.tsx` without re-uploading.
4. Comprehensive end-to-end regression testing across all existing features (OAuth, Instagram/Facebook publishing, TikTok demo, R2 storage).
5. Build Cloudflare Worker bundle (`npm run build:cloudflare`) and verify with `wrangler.production.jsonc`.

#### Exact Files to Modify
* **Modify:** `components/studio/StudioToolbar.tsx` (Implement "Use in Post" and "Download Image" handlers).
* **Modify:** `app/(dashboard)/create-post/page.tsx` (Support incoming query parameters `?mediaId=...` and session ingestion).
* **Create:** `tests/ai-content-studio.test.ts` (Unit and integration tests for studio APIs, brand kit, and canvas utilities).

#### Testing Requirements
* Full test suite: `npx tsx --test tests/ai-content-studio.test.ts` and `npx tsx --test tests/ai-caption-generator.test.ts`.
* TypeScript check: `npx tsc --noEmit` with zero errors.
* Cloudflare build: `npm run build:cloudflare` exiting with code 0.
* Manual staging verification: Create a design, apply brand, export to composer, and schedule a test post.

---

## 3. Strict Safety & Guardrail Checkpoints

1. **OAuth Integrity:** No changes will be made to Meta, Instagram, TikTok, LinkedIn, YouTube, X, or Pinterest OAuth handlers.
2. **Publishing Safeguards:** `DISABLE_REAL_PUBLISHING=true` and `ALLOW_META_LIVE_PUBLISH=true` will remain active throughout all phases.
3. **Secret Security:** No API keys or credentials will be stored in code or repository files.
4. **Cloudflare Worker Limits:** No heavy Node.js C++ binaries will be imported. Server remains lightweight and fast.
5. **No Production Database Modifications until Phase A Plan Approval:** Migration SQL scripts will be reviewed and verified prior to applying to production Neon PostgreSQL.
