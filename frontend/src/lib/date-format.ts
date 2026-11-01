type DateValue = string | number | Date | null | undefined;

const DATE_LOCALE = 'en-IN';

function toValidDate(value: DateValue): Date | null {
  if (value === null || value === undefined || value === '') return null;

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }

  if (typeof value === 'string') {
    const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (dateOnly) {
      const localDate = new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]));
      return Number.isNaN(localDate.getTime()) ? null : localDate;
    }
  }

  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDate(value: DateValue, fallback = '—'): string {
  const date = toValidDate(value);
  return date
    ? new Intl.DateTimeFormat(DATE_LOCALE, { day: 'numeric', month: 'short', year: 'numeric' }).format(date)
    : fallback;
}

export function formatLongDate(value: DateValue, fallback = '—'): string {
  const date = toValidDate(value);
  return date
    ? new Intl.DateTimeFormat(DATE_LOCALE, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(date)
    : fallback;
}

export function formatTime(value: DateValue, fallback = '—'): string {
  const date = toValidDate(value);
  return date
    ? new Intl.DateTimeFormat(DATE_LOCALE, { hour: 'numeric', minute: '2-digit' }).format(date)
    : fallback;
}

export function formatDateTime(value: DateValue, fallback = '—'): string {
  const date = toValidDate(value);
  return date
    ? new Intl.DateTimeFormat(DATE_LOCALE, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(date)
    : fallback;
}

export function formatCurrentYear(): number {
  return new Date().getFullYear();
}
