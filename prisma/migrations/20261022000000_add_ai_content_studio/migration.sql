-- Migration: 20261022000000_add_ai_content_studio
-- Description: Adds BrandKit, DesignTemplate, and DesignProject models for PostNexa AI Content Studio (Phase A)

-- CreateTable BrandKit
CREATE TABLE IF NOT EXISTS "BrandKit" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT 'My Brand',
    "logoUrl" TEXT,
    "logoMediaAssetId" TEXT,
    "primaryColor" TEXT NOT NULL DEFAULT '#F16A21',
    "secondaryColor" TEXT NOT NULL DEFAULT '#1E293B',
    "accentColor" TEXT NOT NULL DEFAULT '#FFCE38',
    "backgroundColor" TEXT NOT NULL DEFAULT '#FFFFFF',
    "fontHeading" TEXT NOT NULL DEFAULT 'Inter',
    "fontBody" TEXT NOT NULL DEFAULT 'Inter',
    "tagline" TEXT,
    "website" TEXT,
    "handlesJson" TEXT,
    "isDefault" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BrandKit_pkey" PRIMARY KEY ("id")
);

-- CreateTable DesignTemplate
CREATE TABLE IF NOT EXISTS "DesignTemplate" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "category" TEXT NOT NULL,
    "niche" TEXT NOT NULL DEFAULT 'GENERAL',
    "width" INTEGER NOT NULL DEFAULT 1080,
    "height" INTEGER NOT NULL DEFAULT 1080,
    "canvasData" TEXT NOT NULL,
    "thumbnailUrl" TEXT NOT NULL,
    "isSystem" BOOLEAN NOT NULL DEFAULT true,
    "workspaceId" TEXT,
    "tags" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DesignTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable DesignProject
CREATE TABLE IF NOT EXISTS "DesignProject" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL DEFAULT 'Untitled Design',
    "category" TEXT NOT NULL DEFAULT 'INSTAGRAM_POST',
    "width" INTEGER NOT NULL DEFAULT 1080,
    "height" INTEGER NOT NULL DEFAULT 1080,
    "canvasData" TEXT NOT NULL,
    "thumbnailUrl" TEXT,
    "exportedMediaAssetId" TEXT,
    "brandKitId" TEXT,
    "templateId" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "isArchived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DesignProject_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "BrandKit_workspaceId_isDefault_idx" ON "BrandKit"("workspaceId", "isDefault");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "DesignTemplate_category_niche_isSystem_idx" ON "DesignTemplate"("category", "niche", "isSystem");
CREATE INDEX IF NOT EXISTS "DesignTemplate_workspaceId_idx" ON "DesignTemplate"("workspaceId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "DesignProject_workspaceId_isArchived_updatedAt_idx" ON "DesignProject"("workspaceId", "isArchived", "updatedAt");
CREATE INDEX IF NOT EXISTS "DesignProject_userId_idx" ON "DesignProject"("userId");

-- AddForeignKey
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'BrandKit_workspaceId_fkey') THEN
        ALTER TABLE "BrandKit" ADD CONSTRAINT "BrandKit_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'DesignTemplate_workspaceId_fkey') THEN
        ALTER TABLE "DesignTemplate" ADD CONSTRAINT "DesignTemplate_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'DesignProject_workspaceId_fkey') THEN
        ALTER TABLE "DesignProject" ADD CONSTRAINT "DesignProject_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'DesignProject_userId_fkey') THEN
        ALTER TABLE "DesignProject" ADD CONSTRAINT "DesignProject_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'DesignProject_brandKitId_fkey') THEN
        ALTER TABLE "DesignProject" ADD CONSTRAINT "DesignProject_brandKitId_fkey" FOREIGN KEY ("brandKitId") REFERENCES "BrandKit"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'DesignProject_templateId_fkey') THEN
        ALTER TABLE "DesignProject" ADD CONSTRAINT "DesignProject_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "DesignTemplate"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'DesignProject_exportedMediaAssetId_fkey') THEN
        ALTER TABLE "DesignProject" ADD CONSTRAINT "DesignProject_exportedMediaAssetId_fkey" FOREIGN KEY ("exportedMediaAssetId") REFERENCES "MediaAsset"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
END $$;
