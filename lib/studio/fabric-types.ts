export interface StudioElement {
  id: string;
  type: 'textbox' | 'rect' | 'circle' | 'triangle' | 'polygon' | 'line' | 'image' | 'group';
  name?: string;
  left: number;
  top: number;
  width?: number;
  height?: number;
  scaleX?: number;
  scaleY?: number;
  angle?: number;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  opacity?: number;
  rx?: number;
  ry?: number;
  radius?: number;
  text?: string;
  fontSize?: number;
  fontFamily?: string;
  fontWeight?: string | number;
  fontStyle?: '' | 'normal' | 'italic' | 'oblique';
  underline?: boolean;
  linethrough?: boolean;
  textAlign?: 'left' | 'center' | 'right' | 'justify';
  lineHeight?: number;
  charSpacing?: number;
  src?: string;
  selectable?: boolean;
  locked?: boolean;
  visible?: boolean;
  role?: 'heading' | 'subheading' | 'body' | 'eyebrow' | 'badge' | 'logo' | 'background';
  shadow?: {
    color: string;
    blur: number;
    offsetX: number;
    offsetY: number;
  };
}

export interface LayerItem {
  id: string;
  index: number;
  name: string;
  type: string;
  visible: boolean;
  locked: boolean;
  previewColor?: string;
  previewText?: string;
}

export interface CanvasDimensions {
  width: number;
  height: number;
  category: string;
  label: string;
}

export const SOCIAL_PRESETS: Record<string, CanvasDimensions> = {
  INSTAGRAM_POST: {
    width: 1080,
    height: 1080,
    category: 'INSTAGRAM_POST',
    label: 'Instagram Square (1:1)',
  },
  INSTAGRAM_PORTRAIT: {
    width: 1080,
    height: 1350,
    category: 'INSTAGRAM_PORTRAIT',
    label: 'Instagram Portrait (4:5)',
  },
  INSTAGRAM_STORY: {
    width: 1080,
    height: 1920,
    category: 'INSTAGRAM_STORY',
    label: 'Instagram Story / Reel (9:16)',
  },
  TIKTOK_COVER: {
    width: 1080,
    height: 1920,
    category: 'TIKTOK_COVER',
    label: 'TikTok Video Cover (9:16)',
  },
  FACEBOOK_POST: {
    width: 1200,
    height: 630,
    category: 'FACEBOOK_POST',
    label: 'Facebook Post (1.91:1)',
  },
  YOUTUBE_THUMBNAIL: {
    width: 1280,
    height: 720,
    category: 'YOUTUBE_THUMBNAIL',
    label: 'YouTube Thumbnail (16:9)',
  },
  LINKEDIN_POST: {
    width: 1200,
    height: 627,
    category: 'LINKEDIN_POST',
    label: 'LinkedIn Post (1.91:1)',
  },
  PINTEREST_PIN: {
    width: 1000,
    height: 1500,
    category: 'PINTEREST_PIN',
    label: 'Pinterest Pin (2:3)',
  },
  TWITTER_POST: {
    width: 1200,
    height: 675,
    category: 'TWITTER_POST',
    label: 'Twitter / X Post (16:9)',
  },
};

export const AVAILABLE_FONTS = [
  { name: 'Inter', family: 'Inter, sans-serif', category: 'Sans-Serif' },
  { name: 'Poppins', family: 'Poppins, sans-serif', category: 'Sans-Serif' },
  { name: 'Roboto', family: 'Roboto, sans-serif', category: 'Sans-Serif' },
  { name: 'Montserrat', family: 'Montserrat, sans-serif', category: 'Sans-Serif' },
  { name: 'Bebas Neue', family: '"Bebas Neue", sans-serif', category: 'Display' },
  { name: 'Oswald', family: 'Oswald, sans-serif', category: 'Sans-Serif' },
  { name: 'Playfair Display', family: '"Playfair Display", serif', category: 'Serif' },
  { name: 'Merriweather', family: 'Merriweather, serif', category: 'Serif' },
  { name: 'Lato', family: 'Lato, sans-serif', category: 'Sans-Serif' },
  { name: 'Space Grotesk', family: '"Space Grotesk", sans-serif', category: 'Modern' },
];

export interface BrandKitDetail {
  id: string;
  name: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  backgroundColor: string;
  fontHeading: string;
  fontBody: string;
  logoUrl?: string | null;
  tagline?: string | null;
}

export interface PlatformPublishCapability {
  platformId: string;
  name: string;
  supportsDirectImagePublish: boolean;
  recommendedPresets: string[];
  notes: string;
}

export const PLATFORM_PUBLISH_CAPABILITIES: Record<string, PlatformPublishCapability> = {
  INSTAGRAM: {
    platformId: 'INSTAGRAM',
    name: 'Instagram',
    supportsDirectImagePublish: true,
    recommendedPresets: ['INSTAGRAM_POST', 'INSTAGRAM_PORTRAIT', 'INSTAGRAM_STORY'],
    notes: 'Direct feed photo & carousel publishing supported via Meta Graph API.',
  },
  FACEBOOK: {
    platformId: 'FACEBOOK',
    name: 'Facebook',
    supportsDirectImagePublish: true,
    recommendedPresets: ['FACEBOOK_POST', 'INSTAGRAM_POST'],
    notes: 'Direct photo feed publishing to Pages supported via Meta Graph API.',
  },
  LINKEDIN: {
    platformId: 'LINKEDIN',
    name: 'LinkedIn',
    supportsDirectImagePublish: true,
    recommendedPresets: ['LINKEDIN_POST', 'INSTAGRAM_POST'],
    notes: 'Direct single-image and multi-image posts supported via LinkedIn v2 API.',
  },
  PINTEREST: {
    platformId: 'PINTEREST',
    name: 'Pinterest',
    supportsDirectImagePublish: true,
    recommendedPresets: ['PINTEREST_PIN'],
    notes: 'Direct Pin creation with image and destination link supported.',
  },
  TWITTER: {
    platformId: 'TWITTER',
    name: 'X (Twitter)',
    supportsDirectImagePublish: true,
    recommendedPresets: ['TWITTER_POST', 'INSTAGRAM_POST'],
    notes: 'Direct photo tweet publishing supported via X API v2.',
  },
  TIKTOK: {
    platformId: 'TIKTOK',
    name: 'TikTok',
    supportsDirectImagePublish: false,
    recommendedPresets: ['TIKTOK_COVER'],
    notes: 'TikTok is a video-first platform. Exported images serve as high-impact video covers or story stills. PostNexa enforces video-only publishing for TikTok.',
  },
  YOUTUBE: {
    platformId: 'YOUTUBE',
    name: 'YouTube',
    supportsDirectImagePublish: false,
    recommendedPresets: ['YOUTUBE_THUMBNAIL'],
    notes: 'YouTube requires video uploads. Exported graphics are formatted as 1280x720 video thumbnails.',
  },
};
