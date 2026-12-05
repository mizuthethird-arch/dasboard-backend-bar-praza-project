const VENUE_TIME_ZONE = 'Europe/Madrid';

export interface VenueClock {
  /** The venue's business date, YYYY-MM-DD, in Europe/Madrid. */
  date: string;
  /** ISO weekday: 1 is Monday, 7 is Sunday. */
  weekday: number;
  /** Minutes since local midnight. */
  minutes: number;
}

const WEEKDAYS: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

const formatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: VENUE_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  weekday: 'short',
  hourCycle: 'h23',
});

interface LocalParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  weekday: number;
}

function localParts(at: Date): LocalParts {
  const map = new Map(formatter.formatToParts(at).map((p) => [p.type, p.value]));
  return {
    year: Number(map.get('year')),
    month: Number(map.get('month')),
    day: Number(map.get('day')),
    hour: Number(map.get('hour')),
    minute: Number(map.get('minute')),
    weekday: Number(WEEKDAYS[String(map.get('weekday'))]),
  };
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** The venue's business date and time of day for an instant. */
export function madridClock(at: Date): VenueClock {
  const p = localParts(at);
  return {
    date: `${String(p.year)}-${pad(p.month)}-${pad(p.day)}`,
    weekday: p.weekday,
    minutes: p.hour * 60 + p.minute,
  };
}

/** The business date `days` after (or before) a YYYY-MM-DD date. */
export function shiftDate(date: string, days: number): string {
  const [y = 0, m = 1, d = 1] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}
