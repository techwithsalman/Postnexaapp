import Link from 'next/link';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Terms of Service | PostNexa',
  description: 'Terms of Service for PostNexa social media management platform.',
};

export default function TermsOfServicePage() {
  return (
    <main className="min-h-screen bg-slate-50 text-slate-900 py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-3xl mx-auto bg-white border border-slate-200 rounded-2xl shadow-sm p-8 sm:p-10 space-y-8">
        <header className="border-b border-slate-200 pb-6">
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <h1 className="text-3xl font-black tracking-tight text-slate-900">Terms of Service</h1>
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
          <h2 className="text-lg font-bold text-slate-900">1. Acceptance of Terms</h2>
          <p>
            By creating an account or using PostNexa at{' '}
            <span className="font-medium text-slate-900">https://app.postnexa.world</span>, you agree to these Terms
            of Service and our{' '}
            <Link href="/privacy" className="text-[#F16A21] font-semibold hover:underline">
              Privacy Policy
            </Link>
            .
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-slate-700">
          <h2 className="text-lg font-bold text-slate-900">2. Account &amp; Workspace Usage</h2>
          <p>
            You are responsible for maintaining the confidentiality of your PostNexa login credentials and for all
            activity performed within your workspace, including actions taken by invited team members.
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-slate-700">
          <h2 className="text-lg font-bold text-slate-900">3. Connected Social Platforms</h2>
          <p>
            PostNexa integrates with third-party platforms including Facebook Pages and Instagram Business via official
            OAuth flows. You represent that you own or have administrative authority over every social account you
            connect, and you agree to comply with each platform&rsquo;s terms and policies (including Meta Platform
            Terms and Community Standards).
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-slate-700">
          <h2 className="text-lg font-bold text-slate-900">4. Scheduled Publishing &amp; Automated Messaging</h2>
          <p>
            You are solely responsible for all content scheduled or published through PostNexa and for all automated
            comment-reply / Auto DM rules you enable. You must not use PostNexa for spam, unsolicited bulk
            messaging, harassment, or deceptive practices.
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-slate-700">
          <h2 className="text-lg font-bold text-slate-900">5. Service Availability &amp; Termination</h2>
          <p>
            Third-party platform APIs may change, rate-limit, or revoke access at any time. We reserve the right to
            suspend workspaces that violate these terms or platform policies. You may disconnect your accounts or
            request data deletion at any time.
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-slate-700">
          <h2 className="text-lg font-bold text-slate-900">6. Contact</h2>
          <p>
            Questions regarding these Terms may be directed to{' '}
            <span className="font-medium text-slate-900">postnexa.online@gmail.com</span>.
          </p>
        </section>

        <footer className="border-t border-slate-200 pt-6 flex items-center justify-between text-xs text-slate-500 flex-wrap gap-3">
          <span>&copy; {new Date().getFullYear()} PostNexa &middot; Developed by Tech With Salman</span>
          <div className="flex items-center gap-4">
            <Link href="/privacy" className="hover:text-slate-800 underline">
              Privacy Policy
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
