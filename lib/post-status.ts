export interface PostStatusColorConfig {
  dot: string;
  badge: string;
  label: string;
}

export function getStatusColorClasses(status: string): PostStatusColorConfig {
  const s = status ? status.toUpperCase() : '';
  if (s === 'PUBLISHED') {
    return {
      dot: 'bg-emerald-500',
      badge: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
      label: 'Published',
    };
  }
  if (s === 'SCHEDULED') {
    return {
      dot: 'bg-blue-500',
      badge: 'bg-blue-50 text-blue-700 border border-blue-200',
      label: 'Scheduled',
    };
  }
  if (s === 'PROCESSING' || s === 'QUEUED' || s === 'PARTIALLY_FAILED' || s === 'INBOX_DRAFT') {
    return {
      dot: 'bg-orange-500',
      badge: 'bg-orange-50 text-orange-700 border border-orange-200',
      label: s === 'INBOX_DRAFT' ? 'Creator Inbox' : s === 'PARTIALLY_FAILED' ? 'Partially Published' : 'Processing',
    };
  }
  if (s === 'FAILED') {
    return {
      dot: 'bg-red-500',
      badge: 'bg-red-50 text-red-700 border border-red-200',
      label: 'Failed',
    };
  }
  if (s === 'CANCELLED') {
    return {
      dot: 'bg-slate-400',
      badge: 'bg-slate-100 text-slate-600 border border-slate-200',
      label: 'Cancelled',
    };
  }
  return {
    dot: 'bg-slate-400',
    badge: 'bg-slate-100 text-slate-600 border border-slate-200',
    label: s || 'Draft',
  };
}
