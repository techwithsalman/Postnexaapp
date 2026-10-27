import type { Metadata } from 'next';
import { Plus_Jakarta_Sans } from 'next/font/google';
import './globals.css';

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
  display: 'swap',
  variable: '--font-plus-jakarta',
});

export const metadata: Metadata = {
  title: 'PostNexa — AI-Powered Social Media Management',
  description:
    'Plan, schedule, and streamline publishing workflows across Facebook, Instagram, YouTube, TikTok, and more. Developed by Tech With Salman.',
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: 'any' },
      { url: '/postnexa-icon.png', type: 'image/png', sizes: '601x601' },
    ],
    shortcut: '/postnexa-icon.png',
    apple: '/apple-touch-icon.png',
  },
  manifest: '/manifest.json',
  openGraph: {
    title: 'PostNexa — AI-Powered Social Media Management',
    description:
      'Plan, schedule, and streamline publishing workflows across Facebook, Instagram, YouTube, TikTok, and more.',
    siteName: 'PostNexa',
    images: [
      {
        url: '/postnexa-logo.png',
        width: 2172,
        height: 724,
        alt: 'PostNexa',
      },
    ],
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`${plusJakartaSans.variable} font-sans`}>
      <body className="bg-[#F8FAFC] text-[#181E23] min-h-screen antialiased selection:bg-[#F16A21] selection:text-white">
        {children}
      </body>
    </html>
  );
}


