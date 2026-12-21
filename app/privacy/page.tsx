import Link from 'next/link';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Privacy Policy | PostNexa',
  description: 'Privacy Policy for PostNexa social media management platform.',
};

export default function PrivacyPolicyPage() {
  return (
    <main className="min-h-screen bg-slate-50 text-slate-900 py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-3xl mx-auto bg-white border border-slate-200 rounded-2xl shadow-sm p-8 sm:p-10 space-y-8">
        <header className="border-b border-slate-200 pb-6">
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <h1 className="text-3xl font-black tracking-tight text-slate-900">Privacy Policy</h1>
            <Link
              href="/login"
              className="text-sm font-semibold text-[#F16A21] hover:underline"
            >
              Back to PostNexa
            </Link>
          </div>
          <p className="text-sm text-slate-500 mt-2">
            Effective Date: December 21, 2026 &middot; Product: PostNexa (app.postnexa.world)
          </p>
        </header>

        <section className="space-y-3 text-sm leading-relaxed text-slate-700">
          <h2 className="text-lg font-bold text-slate-900">1. Overview</h2>
          <p>
            PostNexa (&ldquo;we&rdquo;, &ldquo;our&rdquo;, or &ldquo;the Service&rdquo;), operated by Tech With Salman,
            is a multi-tenant social media management application. This Privacy Policy explains how we collect,
            use, store, and delete information when you use PostNexa at{' '}
            <span className="font-medium text-slate-900">https://app.postnexa.world</span>.
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-slate-700">
          <h2 className="text-lg font-bold text-slate-900">2. Information We Collect</h2>
          <ul className="list-disc pl-5 space-y-1.5">
            <li>
              <strong>Account &amp; Workspace Data:</strong> Name, email address, hashed password (or Google sign-in
              identifier), and workspace membership roles.
            </li>
            <li>
              <strong>Connected Social Account Data:</strong> When you connect Facebook Pages, Instagram Business
              accounts, or other supported platforms, we store platform account IDs, page/profile names, usernames,
              profile image URLs, and granted OAuth scopes.
            </li>
            <li>
              <strong>Content &amp; Media:</strong> Captions, hashtags, scheduled timestamps, uploaded images/videos,
              and publishing status records created by workspace members.
            </li>
            <li>
              <strong>Automation &amp; Webhook Data:</strong> For Facebook Auto DM and Instagram Auto DM, we store
              user-configured keyword rules, reply templates, and execution logs (comment IDs, commenter IDs,
              comment text, and delivery status) needed to prevent duplicate replies and display activity logs.
            </li>
          </ul>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-slate-700">
          <h2 className="text-lg font-bold text-slate-900">3. Facebook &amp; Instagram Data Usage</h2>
          <p>
            PostNexa accesses Meta APIs strictly to perform actions explicitly initiated or configured by you:
          </p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li>Discovering and connecting the Facebook Pages and Instagram Business accounts you select.</li>
            <li>Publishing posts, photos, videos, and Reels to your connected accounts on your schedule.</li>
            <li>Listing your Page posts or Instagram media so you can attach Auto DM rules to specific posts.</li>
            <li>
              Receiving comment webhooks and sending private replies on your behalf when a comment matches your
              configured Auto DM rule.
            </li>
          </ul>
          <p>
            We do not sell your social data, use it for third-party advertising, or share it with unauthorized parties.
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-slate-700">
          <h2 className="text-lg font-bold text-slate-900">4. Token Storage &amp; Security</h2>
          <p>
            OAuth access tokens and refresh tokens are encrypted at rest using AES-256-CBC encryption before being
            stored in our database, are never returned to frontend browser code, and are isolated per workspace.
            Webhook payloads from Meta are verified using HMAC-SHA256 signatures.
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-slate-700">
          <h2 className="text-lg font-bold text-slate-900">5. Data Retention &amp; Deletion</h2>
          <p>
            We retain your workspace data and connected account tokens only while your account or connection remains
            active. You may disconnect any Facebook Page or Instagram account at any time from the{' '}
            <strong>Accounts</strong> page in PostNexa, which removes the stored social account record and encrypted
            tokens from our database.
          </p>
          <p>
            You may also revoke PostNexa&rsquo;s access from your Facebook or Instagram settings, which triggers our
            Meta Data Deletion Callback. For full deletion instructions or to request complete workspace removal, visit{' '}
            <Link href="/data-deletion" className="text-[#F16A21] font-semibold hover:underline">
              Data Deletion Instructions
            </Link>{' '}
            or email <span className="font-medium text-slate-900">postnexa.online@gmail.com</span>.
          </p>
        </section>

        <footer className="border-t border-slate-200 pt-6 flex items-center justify-between text-xs text-slate-500 flex-wrap gap-3">
          <span>&copy; {new Date().getFullYear()} PostNexa &middot; Developed by Tech With Salman</span>
          <div className="flex items-center gap-4">
            <Link href="/terms" className="hover:text-slate-800 underline">
              Terms of Service
            </Link>
            <Link href="/data-deletion" className="hover:text-slate-800 underline">
              Data Deletion
            </Link>
          </div>
        </footer>
      </div>
    </main>
  );
}
