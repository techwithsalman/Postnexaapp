export interface PostStatusColorConfig {
  dot: string;
  badge: string;
  label: string;
  description?: string;
}

export function isPostOverdue(scheduledFor: string | Date | null | undefined, graceMinutes = 30): boolean {
  if (!scheduledFor) return false;
  const date = typeof scheduledFor === 'string' ? new Date(scheduledFor) : scheduledFor;
  if (isNaN(date.getTime())) return false;
  return date.getTime() < Date.now() - graceMinutes * 60 * 1000;
}

export function sanitizeErrorMessage(msg?: string | null): string {
  if (!msg) return '';
  let sanitized = msg
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [REDACTED]')
    .replace(/access_token=[A-Za-z0-9._~+/-]+/gi, 'access_token=[REDACTED]')
    .replace(/client_secret=[A-Za-z0-9._~+/-]+/gi, 'client_secret=[REDACTED]')
    .replace(/(?:x-)?cron-secret[=:\s]+[A-Za-z0-9._~+/-]+/gi, 'cron-secret=[REDACTED]')
    .replace(/[?&]secret=[A-Za-z0-9._~+/-]+/gi, '?secret=[REDACTED]')
    .replace(/(?:password|client_key)[=:\s]+[A-Za-z0-9._~+/-]+/gi, 'credential=[REDACTED]')
    .replace(/postgres(?:ql)?:\/\/[^@\s]+@/gi, 'postgres://[REDACTED]@')
    .replace(/[a-zA-Z0-9_\-]{30,}/g, (token) => {
      // Don't redact standard words or URLs
      if (token.includes('http') || token.includes('workspace')) return token;
      return token.slice(0, 4) + '...' + token.slice(-4);
    })
    .trim();

  // If CRON_SECRET is loaded in Node/Edge process environment, scrub literal occurrences
  if (typeof process !== 'undefined' && process.env?.CRON_SECRET?.trim()) {
    sanitized = sanitized.replaceAll(process.env.CRON_SECRET.trim(), '[REDACTED]');
  }

  return sanitized;
}

export function getStatusColorClasses(status: string, isOverdue = false): PostStatusColorConfig {
  const s = status ? status.toUpperCase() : '';

  if (isOverdue && (s === 'SCHEDULED' || s === 'QUEUED')) {
    return {
      dot: 'bg-amber-500',
      badge: 'bg-amber-50 text-amber-700 border border-amber-200',
      label: 'Overdue',
      description: 'Scheduled in the past (> 30m ago). Skipped by auto-publishing policy.',
    };
  }

  if (s === 'PUBLISHED') {
    return {
      dot: 'bg-emerald-500',
      badge: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
      label: 'Published',
      description: 'Live broadcast verified on social network.',
    };
  }

  if (s === 'SIMULATED') {
    return {
      dot: 'bg-blue-500',
      badge: 'bg-blue-50 text-blue-700 border border-blue-200',
      label: 'Simulated',
      description: 'Simulated mode (Publishing Guard protected).',
    };
  }

  if (s === 'SCHEDULED') {
    return {
      dot: 'bg-blue-500',
      badge: 'bg-blue-50 text-blue-700 border border-blue-200',
      label: 'Scheduled',
      description: 'Queued for automatic background publishing.',
    };
  }

  if (s === 'INBOX_DRAFT') {
    return {
      dot: 'bg-[#F16A21]',
      badge: 'bg-orange-50 text-[#F16A21] border border-orange-200',
      label: 'Creator Inbox',
      description: 'Delivered as a draft to the creator mobile app inbox.',
    };
  }

  if (s === 'PROCESSING' || s === 'QUEUED' || s === 'RETRYING') {
    return {
      dot: 'bg-amber-500',
      badge: 'bg-amber-50 text-amber-700 border border-amber-200',
      label: s === 'RETRYING' ? 'Retrying' : 'Processing',
      description: 'Currently being processed or verified with remote API.',
    };
  }

  if (s === 'PARTIALLY_FAILED') {
    return {
      dot: 'bg-amber-500',
      badge: 'bg-amber-50 text-amber-700 border border-amber-200',
      label: 'Partially Failed',
      description: 'Published to some platforms, but failed on others.',
    };
  }

  if (s === 'FAILED') {
    return {
      dot: 'bg-red-500',
      badge: 'bg-red-50 text-red-700 border border-red-200',
      label: 'Failed',
      description: 'Publishing failed. Click to view reason and retry.',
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
