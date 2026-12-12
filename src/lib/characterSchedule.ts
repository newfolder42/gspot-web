// Whether a character is at a location right now. Pure, with no imports: the schedule rows go
// in, today's window comes out. Everything up to `schedulePresence` is mirrored in
// admin/lib/character-schedule.ts — change both.

/** One row of `character_location_periods`. A null field does not narrow the period. */
export type SchedulePeriod = {
  /** YYYY-MM-DD, inclusive */
  startsOn: string | null;
  /** YYYY-MM-DD, inclusive */
  endsOn: string | null;
  /** ISO weekdays, 1 Monday to 7 Sunday */
  weekdays: number[] | null;
  /** HH:MM, inclusive. Set together with `toTime`, or neither (all day). */
  fromTime: string | null;
  /** HH:MM, exclusive. Earlier than `fromTime` when the window runs past midnight. */
  toTime: string | null;
};

/** The daily hours in force; null means all day. */
export type ScheduleHours = { from: string; to: string } | null;

export type SchedulePresence = { present: false } | { present: true; hours: ScheduleHours };

export type TbilisiMoment = {
  /** YYYY-MM-DD */
  date: string;
  /** HH:MM */
  time: string;
};

const TBILISI_PARTS = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Tbilisi',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** The Tbilisi calendar date and clock time of an instant, whatever zone the server is in. */
export function tbilisiMoment(instant: Date = new Date()): TbilisiMoment {
  const parts = Object.fromEntries(TBILISI_PARTS.formatToParts(instant).map((p) => [p.type, p.value]));
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`,
  };
}

// Calendar arithmetic on a bare date, done in UTC so no zone can shift it.
const asUtc = (date: string) => new Date(`${date}T00:00:00Z`);

function previousDay(date: string): string {
  const day = asUtc(date);
  day.setUTCDate(day.getUTCDate() - 1);
  return day.toISOString().slice(0, 10);
}

/** 1 Monday to 7 Sunday. */
function isoWeekday(date: string): number {
  return asUtc(date).getUTCDay() || 7;
}

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

function coversDay(period: SchedulePeriod, date: string): boolean {
  return (
    (period.startsOn === null || date >= period.startsOn) &&
    (period.endsOn === null || date <= period.endsOn) &&
    (period.weekdays === null || period.weekdays.includes(isoWeekday(date)))
  );
}

/**
 * Minutes the period still has to run if it covers the moment, otherwise null. An all-day
 * period outlasts any timed one.
 */
function minutesLeft(period: SchedulePeriod, { date, time }: TbilisiMoment): number | null {
  const { fromTime, toTime } = period;
  if (fromTime === null || toTime === null) {
    return coversDay(period, date) ? Number.POSITIVE_INFINITY : null;
  }

  const now = minutesOf(time);
  const from = minutesOf(fromTime);
  const to = minutesOf(toTime);

  if (from < to) {
    return now >= from && now < to && coversDay(period, date) ? to - now : null;
  }

  // Past midnight: the evening half belongs to today, the early-hours half to the day the
  // window opened.
  if (now >= from) return coversDay(period, date) ? to + 24 * 60 - now : null;
  if (now < to) return coversDay(period, previousDay(date)) ? to - now : null;
  return null;
}

/**
 * Where the schedule stands at a moment. No periods at all means always there; otherwise any
 * period covering the moment is enough, and the one that runs longest gives the hours.
 */
export function schedulePresence(
  periods: SchedulePeriod[],
  moment: TbilisiMoment = tbilisiMoment()
): SchedulePresence {
  if (periods.length === 0) return { present: true, hours: null };

  let best: { period: SchedulePeriod; left: number } | null = null;
  for (const period of periods) {
    const left = minutesLeft(period, moment);
    if (left !== null && (best === null || left > best.left)) best = { period, left };
  }
  if (best === null) return { present: false };

  const { fromTime, toTime } = best.period;
  return {
    present: true,
    hours: fromTime !== null && toTime !== null ? { from: fromTime, to: toTime } : null,
  };
}

function addDays(date: string, days: number): string {
  const day = asUtc(date);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

/** When a window next opens; a null time is an all-day one. */
export type ScheduleOpening = { date: string; time: string | null };

/**
 * The first opening still ahead of a moment the schedule does not cover. null means the
 * location is never open again.
 */
export function nextOpening(
  periods: SchedulePeriod[],
  moment: TbilisiMoment = tbilisiMoment()
): ScheduleOpening | null {
  let best: ScheduleOpening | null = null;
  let bestKey = '';
  for (const period of periods) {
    const start = period.startsOn !== null && period.startsOn > moment.date ? period.startsOn : moment.date;
    // eight days: every weekday once, plus today's again when today's window has passed
    for (let i = 0; i < 8; i++) {
      const date = addDays(start, i);
      if (!coversDay(period, date)) continue;
      if (date === moment.date && period.fromTime !== null && period.fromTime <= moment.time) continue;

      const key = `${date} ${period.fromTime ?? '00:00'}`;
      if (best === null || key < bestKey) {
        best = { date, time: period.fromTime };
        bestKey = key;
      }
      break;
    }
  }
  return best;
}

/** One day of the coming week: all day, or its windows (none when not there that day). */
export type ScheduleDay = { date: string; hours: 'all' | { from: string; to: string }[] };

/** Seven days from the moment's date. null when there are no periods, so it is always there. */
export function scheduleWeek(
  periods: SchedulePeriod[],
  moment: TbilisiMoment = tbilisiMoment()
): ScheduleDay[] | null {
  if (periods.length === 0) return null;

  return Array.from({ length: 7 }, (_, i): ScheduleDay => {
    const date = addDays(moment.date, i);
    const covering = periods.filter((p) => coversDay(p, date));
    if (covering.some((p) => p.fromTime === null || p.toTime === null)) return { date, hours: 'all' };

    const windows = new Map(covering.map((p) => [`${p.fromTime}-${p.toTime}`, { from: p.fromTime!, to: p.toTime! }]));
    return { date, hours: [...windows.keys()].sort().map((key) => windows.get(key)!) };
  });
}
