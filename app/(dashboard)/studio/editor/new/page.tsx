'use client';

import { useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';

function NewStudioProjectInner() {
  const router = useRouter();
  const searchParams = useSearchParams();

  useEffect(() => {
    const initProject = async () => {
      const category = searchParams.get('category') || 'INSTAGRAM_POST';
      const width = parseInt(searchParams.get('width') || '1080', 10);
      const height = parseInt(searchParams.get('height') || '1080', 10);
      const title = searchParams.get('title') || 'Untitled Design';
      const templateId = searchParams.get('templateId') || undefined;

      try {
        const res = await fetch('/api/studio/projects', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title,
            category,
            width,
            height,
            templateId,
          }),
        });

        if (res.ok) {
          const data = await res.json();
          router.replace(`/studio/editor/${data.project.id}`);
        } else {
          router.replace('/studio');
        }
      } catch (err) {
        console.error('Failed to initialize studio project:', err);
        router.replace('/studio');
      }
    };

    initProject();
  }, [router, searchParams]);

  return (
    <div className="min-h-screen bg-slate-900 flex flex-col items-center justify-center space-y-3 text-white">
      <div className="w-8 h-8 border-3 border-orange-500 border-t-transparent rounded-full animate-spin" />
      <p className="text-xs font-semibold text-slate-400">Initializing your studio canvas...</p>
    </div>
  );
}

export default function NewStudioProjectPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-900 flex flex-col items-center justify-center space-y-3 text-white">
          <div className="w-8 h-8 border-3 border-orange-500 border-t-transparent rounded-full animate-spin" />
          <p className="text-xs font-semibold text-slate-400">Loading studio...</p>
        </div>
      }
    >
      <NewStudioProjectInner />
    </Suspense>
  );
}
