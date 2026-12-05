// The sunspot number (R12) the HF Planner uses for a month when none is typed:
// NOAA SWPC's predicted solar cycle (services.swpc.noaa.gov/json/solar-cycle/
// predicted-solar-cycle.json), June 2026 to December 2030, taken 2026-12-05.
// This is the low edge of NOAA's range, not its middle. Fewer sunspots means
// lower usable frequencies, so the prediction leans toward "won't work", and
// recent months have come in below NOAA's middle value. Refresh the table now
// and then.

/** The first month in the table: June 2026. */
const START_YEAR = 2026;
const START_MONTH = 6;

/** R12 by month from START, twelve to a line (June to May). */
const R12 = [
  75, 71, 68, 68, 67, 66, 65, 65, 64, 63, 61, 60,
  57, 55, 52, 49, 47, 44, 43, 41, 40, 39, 38, 36,
  34, 32, 30, 28, 26, 23, 21, 19, 17, 15, 13, 11,
  9, 8, 6, 6, 5, 5, 5, 4, 3, 2, 1, 1,
  0, 0, 0, 0, 0, 0, 0,
];

/** NOAA's forecast R12 for a month (1 to 12) of a year, at least 1; months past either end take the nearest. */
export function forecastSsn(year: number, month: number): number {
  const i = (year - START_YEAR) * 12 + (month - START_MONTH);
  return Math.max(1, R12[Math.min(R12.length - 1, Math.max(0, i))]!);
}

/** The year a planned month falls in: this year if it hasn't passed, otherwise next year. */
export const planYear = (month: number, now = new Date()) => now.getFullYear() + (month < now.getMonth() + 1 ? 1 : 0);
