import { shiftDate, shiftMonth } from "./dates.js";

export interface StudySums {
  readonly reviews: number;
  readonly remembered: number;
  readonly firsts: number;
  readonly firstsRemembered: number;
  /** Time on cards, without the cards in `leftOpen`. */
  readonly activeMs: number;
  /** Reviews whose card was open longer than `LEFT_OPEN_MS`. */
  readonly leftOpen: number;
}

export interface StudyDay extends StudySums {
  readonly date: string;
}

export interface StudySpan extends StudySums {
  readonly from: string;
  readonly to: string;
}

export const RANGES = ["14d", "12w", "12m"] as const;
export type StudyRange = (typeof RANGES)[number];

export interface RangeView {
  readonly bars: readonly StudySpan[];
  readonly total: StudySpan;
  /** The same length of time, just before. For 12 months, the same dates a year earlier. */
  readonly before: StudySpan;
}

export function sumDays(days: readonly StudyDay[], from: string, to: string): StudySpan {
  const sum = { reviews: 0, remembered: 0, firsts: 0, firstsRemembered: 0, activeMs: 0, leftOpen: 0 };
  for (const day of days) {
    if (day.date < from || day.date > to) continue;
    sum.reviews += day.reviews;
    sum.remembered += day.remembered;
    sum.firsts += day.firsts;
    sum.firstsRemembered += day.firstsRemembered;
    sum.activeMs += day.activeMs;
    sum.leftOpen += day.leftOpen;
  }
  return { from, to, ...sum };
}

/** The oldest day any range compares against. */
export const historyFrom = (today: string): string => `${shiftMonth(today.slice(0, 7), -23)}-01`;

export function rangeView(days: readonly StudyDay[], today: string, range: StudyRange): RangeView {
  const bars: StudySpan[] = [];
  if (range === "12m") {
    const month = today.slice(0, 7);
    for (let i = 11; i >= 0; i -= 1) {
      const from = `${shiftMonth(month, -i)}-01`;
      const end = shiftDate(`${shiftMonth(month, 1 - i)}-01`, -1);
      bars.push(sumDays(days, from, end < today ? end : today));
    }
    return {
      bars,
      total: sumDays(days, `${shiftMonth(month, -11)}-01`, today),
      before: sumDays(days, historyFrom(today), `${shiftMonth(month, -12)}${today.slice(7)}`),
    };
  }
  const step = range === "14d" ? 1 : 7;
  const count = range === "14d" ? 14 : 12;
  const length = step * count;
  for (let i = count - 1; i >= 0; i -= 1) {
    const to = shiftDate(today, -i * step);
    bars.push(sumDays(days, shiftDate(to, 1 - step), to));
  }
  return {
    bars,
    total: sumDays(days, shiftDate(today, 1 - length), today),
    before: sumDays(days, shiftDate(today, 1 - 2 * length), shiftDate(today, -length)),
  };
}
