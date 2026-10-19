import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';

export const WORKSPACE_TIMEZONE = 'Asia/Karachi';

export const TIMEZONE_OPTIONS = [
  {
    value: 'Asia/Karachi',
    label: 'Asia/Karachi (PKT +05:00)',
    shortLabel: 'PKT',
  },
  {
    value: 'UTC',
    label: 'UTC (Coordinated Universal Time)',
    shortLabel: 'UTC',
  },
  {
    value: 'America/New_York',
    label: 'America/New_York (ET)',
    shortLabel: 'ET',
  },
  {
    value: 'America/Los_Angeles',
    label: 'America/Los_Angeles (PT)',
    shortLabel: 'PT',
  },
  {
    value: 'Europe/London',
    label: 'Europe/London (GMT/BST)',
    shortLabel: 'GMT/BST',
  },
];

export function getTimezoneLabel(timezone?: string | null) {
  if (!timezone) return TIMEZONE_OPTIONS[0].label;
  return TIMEZONE_OPTIONS.find((option) => option.value === timezone)?.label || timezone;
}

export function getTimezoneShortLabel(timezone?: string | null) {
  if (!timezone) return TIMEZONE_OPTIONS[0].shortLabel;
  return TIMEZONE_OPTIONS.find((option) => option.value === timezone)?.shortLabel || timezone;
}

export function getDateKeyInTimeZone(
  date: Date | string | number,
  timezone = WORKSPACE_TIMEZONE
) {
  return formatInTimeZone(date, timezone, 'yyyy-MM-dd');
}

export function getTodayDateKey(timezone = WORKSPACE_TIMEZONE) {
  return getDateKeyInTimeZone(new Date(), timezone);
}

export function createDateFromDateKey(dateKey: string) {
  const [year, month, day] = dateKey.split('-').map(Number);
  if (!year || !month || !day) return new Date();
  return new Date(year, month - 1, day);
}

export function isValidDateKey(dateKey: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return false;

  const date = createDateFromDateKey(dateKey);
  const [year, month, day] = dateKey.split('-').map(Number);

  return (
    date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day
  );
}

export function zonedDateTimeToUtcDate(
  dateKey: string,
  timeValue: string,
  timezone = WORKSPACE_TIMEZONE
) {
  if (!isValidDateKey(dateKey) || !timeValue) {
    throw new Error('A valid publish date and publish time are required.');
  }

  const utcDate = fromZonedTime(`${dateKey}T${timeValue}:00`, timezone);
  if (Number.isNaN(utcDate.getTime())) {
    throw new Error('A valid publish date and publish time are required.');
  }

  return utcDate;
}

export function zonedDateTimeToUtcIso(
  dateKey: string,
  timeValue: string,
  timezone = WORKSPACE_TIMEZONE
) {
  return zonedDateTimeToUtcDate(dateKey, timeValue, timezone).toISOString();
}

export function formatDateInTimeZone(
  date: Date | string | number,
  timezone = WORKSPACE_TIMEZONE
) {
  try {
    return formatInTimeZone(date, timezone || WORKSPACE_TIMEZONE, 'MMM d, yyyy');
  } catch {
    try {
      return formatInTimeZone(date, WORKSPACE_TIMEZONE, 'MMM d, yyyy');
    } catch {
      return 'N/A';
    }
  }
}

export function formatMonthYearInTimeZone(
  date: Date | string | number,
  timezone = WORKSPACE_TIMEZONE
) {
  try {
    return formatInTimeZone(date, timezone || WORKSPACE_TIMEZONE, 'MMMM yyyy');
  } catch {
    return formatInTimeZone(date, WORKSPACE_TIMEZONE, 'MMMM yyyy');
  }
}

export function formatTimeInTimeZone(
  date: Date | string | number,
  timezone = WORKSPACE_TIMEZONE
) {
  try {
    return formatInTimeZone(date, timezone || WORKSPACE_TIMEZONE, 'h:mm a');
  } catch {
    try {
      return formatInTimeZone(date, WORKSPACE_TIMEZONE, 'h:mm a');
    } catch {
      return '';
    }
  }
}

export function formatTimeInputInTimeZone(
  date: Date | string | number,
  timezone = WORKSPACE_TIMEZONE
) {
  return formatInTimeZone(date, timezone, 'HH:mm');
}

export function formatDateKeyForDisplay(dateKey: string) {
  return formatInTimeZone(`${dateKey}T00:00:00Z`, 'UTC', 'MMM d, yyyy');
}

export function formatTimeInputForDisplay(timeValue: string) {
  if (!timeValue) return '';
  const [hourText, minuteText] = timeValue.split(':');
  const hour = Number(hourText);
  const minute = Number(minuteText);

  if (Number.isNaN(hour) || Number.isNaN(minute)) return timeValue;

  const period = hour >= 12 ? 'PM' : 'AM';
  const displayHour = hour % 12 || 12;

  return `${displayHour}:${String(minute).padStart(2, '0')} ${period}`;
}

/**
 * Unifies parsing of scheduling date inputs across API routes and forms.
 *
 * Handles:
 * 1. Explicit `scheduledDate` (YYYY-MM-DD) + `scheduledTime` (HH:mm) in a timezone (defaults to Asia/Karachi).
 * 2. `scheduledFor` as an ISO string with explicit timezone/UTC offset (e.g. "2026-10-14T12:05:00.000Z").
 * 3. `scheduledFor` as a bare date-time string lacking offset (e.g. "2026-10-14 17:05:00"), safely converted via fromZonedTime in the given timezone.
 */
export function parseScheduleDateInput(
  body: {
    scheduledFor?: string | Date | null;
    scheduledDate?: string | null;
    scheduledTime?: string | null;
  },
  timezone = WORKSPACE_TIMEZONE
): Date | null {
  if (!body) return null;

  if (body.scheduledDate || body.scheduledTime) {
    if (!body.scheduledDate || !body.scheduledTime) {
      throw new Error('Both publish date and publish time are required.');
    }
    return zonedDateTimeToUtcDate(body.scheduledDate, body.scheduledTime, timezone);
  }

  if (body.scheduledFor === null || body.scheduledFor === undefined) {
    return null;
  }

  if (body.scheduledFor instanceof Date) {
    if (Number.isNaN(body.scheduledFor.getTime())) {
      throw new Error('Scheduled date and time is invalid.');
    }
    return body.scheduledFor;
  }

  if (typeof body.scheduledFor === 'string') {
    const trimmed = body.scheduledFor.trim();
    if (!trimmed) return null;

    // Check if the string already includes an ISO/UTC indicator (Z or offset [+-]\d{2}(:?\d{2})?)
    const hasExplicitOffset = /(Z|[+-]\d{2}:?\d{2})$/i.test(trimmed);
    if (hasExplicitOffset) {
      const parsed = new Date(trimmed);
      if (Number.isNaN(parsed.getTime())) {
        throw new Error('Scheduled date and time is invalid.');
      }
      return parsed;
    }

    // Bare date-time string without timezone offset: interpret in the specified timezone (default Asia/Karachi)
    const normalized = trimmed.replace(' ', 'T');
    const withSeconds = normalized.length === 16 ? `${normalized}:00` : normalized;
    const zoned = fromZonedTime(withSeconds, timezone || WORKSPACE_TIMEZONE);
    if (Number.isNaN(zoned.getTime())) {
      throw new Error('Scheduled date and time is invalid.');
    }
    return zoned;
  }

  const parsed = new Date(body.scheduledFor as any);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error('Scheduled date and time is invalid.');
  }
  return parsed;
}

