import { notFound } from 'next/navigation';
import { cookies } from 'next/headers';
import { getAdminUserDetail } from '@/lib/admin-data';
import { getPlans } from '@/lib/billing';
import { AUTH_COOKIE_NAME } from '@/lib/auth';
import { generateCsrfToken } from '@/lib/csrf';
import { UserDetailClient } from './UserDetailClient';

export default async function SuperAdminUserDetailPage({ params }: { params: { id: string } }) {
  const [detail, plans] = await Promise.all([
    getAdminUserDetail(params.id),
    getPlans()
  ]);

  if (!detail) {
    notFound();
  }

  const cookieStore = cookies();
  const sessionToken = cookieStore.get(AUTH_COOKIE_NAME)?.value;
  const csrfToken = sessionToken ? generateCsrfToken(sessionToken) : '';

  return (
    <div className="p-6 md:p-10 max-w-7xl mx-auto">
      <UserDetailClient detail={detail} plans={plans} csrfToken={csrfToken} />
    </div>
  );
}
