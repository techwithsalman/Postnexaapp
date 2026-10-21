import { BrandKitDetail } from './fabric-types';

/**
 * Applies brand kit colors, typography, and styling to a Fabric.js canvas
 * without disturbing element layout, sizes, or coordinates.
 */
export function applyBrandKitToCanvas(canvas: any, brandKit: BrandKitDetail): boolean {
  if (!canvas || !brandKit) return false;

  try {
    // 1. Update Canvas Background
    if (brandKit.backgroundColor) {
      canvas.backgroundColor = brandKit.backgroundColor;
    }

    const objects = canvas.getObjects ? canvas.getObjects() : [];

    // 2. Iterate through objects and map styles losslessly
    for (const obj of objects) {
      const type = obj.type;
      const role = obj.role;
      const name = obj.name;

      // Handle background placeholder rectangle
      if (name === 'background-canvas' || (obj.left === 0 && obj.top === 0 && obj.width === canvas.width && obj.height === canvas.height)) {
        obj.set('fill', brandKit.backgroundColor);
        continue;
      }

      // Handle Text & Typography
      if (type === 'textbox' || type === 'i-text' || type === 'text') {
        const fontSize = obj.fontSize || 32;

        if (role === 'heading' || fontSize >= 42) {
          obj.set({
            fontFamily: brandKit.fontHeading,
            fill: brandKit.primaryColor,
          });
        } else if (role === 'eyebrow' || role === 'badge') {
          obj.set({
            fontFamily: brandKit.fontHeading,
            fill: brandKit.primaryColor,
          });
        } else {
          // Body text, subtitles, footnotes
          obj.set({
            fontFamily: brandKit.fontBody,
            fill: brandKit.secondaryColor,
          });
        }
        continue;
      }

      // Handle Accent Shapes & Badges
      if (type === 'rect') {
        const rx = obj.rx || 0;
        if (rx >= 12 || role === 'badge' || name === 'cta-badge') {
          // Button or pill badge
          obj.set('fill', brandKit.primaryColor);
        } else if (obj.stroke && obj.stroke !== 'transparent') {
          obj.set('stroke', brandKit.primaryColor);
        }
      } else if (type === 'circle' || type === 'polygon') {
        // Decorative accents
        obj.set('fill', brandKit.accentColor);
      }
    }

    canvas.requestRenderAll();
    return true;
  } catch (err) {
    console.error('[applyBrandKitToCanvas] Error:', err);
    return false;
  }
}

/**
 * Inserts brand logo into the canvas with safe dimensions and non-destructive positioning
 */
export async function insertBrandLogoToCanvas(
  canvas: any,
  fabricLib: any,
  logoUrl: string
): Promise<any> {
  if (!canvas || !fabricLib || !logoUrl) return null;

  return new Promise((resolve, reject) => {
    fabricLib.Image.fromURL(
      logoUrl,
      (img: any) => {
        if (!img) {
          reject(new Error('Failed to load logo image.'));
          return;
        }

        // Scale logo to maximum 180px width or 70px height
        const maxW = 180;
        const maxH = 70;
        const scale = Math.min(maxW / (img.width || 1), maxH / (img.height || 1), 1);

        img.set({
          scaleX: scale,
          scaleY: scale,
          left: 60,
          top: 60,
          selectable: true,
          role: 'logo',
          name: 'brand-logo',
        });

        canvas.add(img);
        canvas.setActiveObject(img);
        canvas.requestRenderAll();
        resolve(img);
      },
      { crossOrigin: 'anonymous' }
    );
  });
}
