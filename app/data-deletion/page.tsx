import Link from 'next/link';
import type { Metadata } from 'next';
import prisma from '@/lib/prisma';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Data Deletion | PostNexa',
  description: 'Data deletion status and instructions for PostNexa.',
};

export default async function DataDeletionPage({
  searchParams,
}: {
  searchParams?: { code?: string };
}) {
  const confirmationCode = searchParams?.code?.trim();
  let deletionRecord: { status: string; requestedAt?: string } | null = null;

  if (confirmationCode) {
    try {
      const log = await prisma.activityLog.findFirst({
        where: {
          action: 'META_DATA_DELETION',
          details: confirmationCode,
        },
        orderBy: { createdAt: 'desc' },
        select: { metadata: true, createdAt: true },
      });
      if (log) {
        const parsed = log.metadata ? JSON.parse(log.metadata) : {};
        deletionRecord = {
          status: parsed.status || 'COMPLETED',
          requestedAt: parsed.requestedAt || log.createdAt.toISOString(),
        };
      }
    } catch {
      // Non-fatal fallback
    }
  }

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900 py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-2xl mx-auto bg-white border border-slate-200 rounded-2xl shadow-sm p-8 sm:p-10 space-y-6">
        <header className="border-b border-slate-200 pb-5">
          <h1 className="text-2xl font-black tracking-tight text-slate-900">
            PostNexa Data Deletion
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Facebook &amp; Instagram Account Data Removal
          </p>
        </header>

        {confirmationCode ? (
          <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm space-y-1">
            <p className="font-bold">
              {deletionRecord
                ? `Data Deletion Request Status: ${deletionRecord.status}`
                : 'Data Deletion Request Received'}
            </p>
            <p>
              Confirmation Code:{' '}
              <code className="font-mono font-semibold bg-white px-2 py-0.5 rounded border border-emerald-200">
                {confirmationCode}
              </code>
            </p>
            {deletionRecord?.requestedAt ? (
              <p className="text-xs text-emerald-800">
                Processed at: {deletionRecord.requestedAt}
              </p>
            ) : null}
            <p className="text-xs text-emerald-800 pt-1">
              Any matching connected Meta account records and OAuth tokens associated with this request have been
              removed from PostNexa.
            </p>
          </div>
        ) : null}

        <section className="space-y-3 text-sm leading-relaxed text-slate-700">
          <h2 className="text-base font-bold text-slate-900">How to Delete Your Data from PostNexa</h2>
          <ol className="list-decimal pl-5 space-y-2">
            <li>
              <strong>Disconnect Inside PostNexa:</strong> Sign in to PostNexa, go to{' '}
              <strong>Connected Accounts</strong>, and click <strong>Disconnect</strong> on any Facebook Page or
              Instagram Business account. This immediately deletes the account record, encrypted OAuth tokens, and
              associated Auto DM rules.
            </li>
            <li>
              <strong>Remove via Facebook / Instagram Settings:</strong> Go to your Facebook Settings &rarr;{' '}
              <em>Apps and Websites</em>, select <strong>PostNexa</strong>, and click <strong>Remove</strong>. Meta
              will notify our Data Deletion Callback automatically.
            </li>
            <li>
              <strong>Full Workspace Removal:</strong> To request complete deletion of your PostNexa user account,
              workspace, and uploaded media, email{' '}
              <span className="font-medium text-slate-900">postnexa.online@gmail.com</span> from your registered
              email address.
            </li>
          </ol>
        </section>

        <footer className="border-t border-slate-200 pt-5 flex items-center justify-between text-xs text-slate-500">
          <Link href="/privacy" className="text-[#F16A21] font-semibold hover:underline">
            Privacy Policy
          </Link>
          <Link href="/login" className="hover:text-slate-800 underline">
            Return to PostNexa
          </Link>
        </footer>
      </div>
    </main>
  );
}
