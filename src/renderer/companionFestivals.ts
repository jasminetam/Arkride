export type Festival = 'Halloween' | 'Christmas' | 'Lunar New Year';

const chinese = new Intl.DateTimeFormat('en-US-u-ca-chinese-nu-latn', { month: 'numeric', day: 'numeric', timeZone: 'UTC' });
const gregorian = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const windows = new Map<number, { start: number; end: number; label: string }>();

// Compare local calendar days on a UTC scale so DST cannot shorten a festival.
function localDay(date: Date) {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
}

// ICU identifies the right lunation but can put a near-midnight new moon on the
// wrong day (e.g. Feb 2027). Refine its date in China Standard Time using the
// principal new-moon terms from Meeus, Astronomical Algorithms, ch. 49.
function newMoonDay(estimate: number) {
  const day = 86_400_000;
  const epoch = 2451550.09765 - 2440587.5; // Julian date of lunation zero, relative to Unix time
  const period = 29.530588853;
  const k = Math.round((estimate / day - epoch) / period);
  const rad = Math.PI / 180;
  const sun = (2.5534 + 29.1053567 * k) * rad;
  const moon = (201.5643 + 385.81693528 * k) * rad;
  const latitude = (160.7108 + 390.67050284 * k) * rad;
  const { sin } = Math;
  const correction =
    -0.4072 * sin(moon) +
    0.17241 * sin(sun) +
    0.01608 * sin(2 * moon) +
    0.01039 * sin(2 * latitude) +
    0.00739 * sin(moon - sun) -
    0.00514 * sin(moon + sun) +
    0.00208 * sin(2 * sun) -
    0.00111 * sin(moon - 2 * latitude) -
    0.00057 * sin(moon + 2 * latitude) +
    0.00056 * sin(2 * moon + sun) -
    0.00042 * sin(3 * moon) +
    0.00042 * sin(sun + 2 * latitude) +
    0.00038 * sin(sun - 2 * latitude) -
    0.00024 * sin(2 * moon - sun);
  // Terrestrial time is about 70 seconds ahead of UTC in the current era.
  return Math.floor(epoch + period * k + correction - 70 / 86400 + 8 / 24) * day;
}

function lunarWindow(year: number) {
  const cached = windows.get(year);
  if (cached) return cached;

  // New Year falls Jan 21–Feb 20. One of these probes is always in lunar month one.
  for (const day of [10, 21]) {
    const parts = chinese.formatToParts(Date.UTC(year, 1, day));
    if (parts.find(part => part.type === 'month')?.value !== '1') continue;
    const first = day + 1 - Number(parts.find(part => part.type === 'day')?.value);
    const start = newMoonDay(Date.UTC(year, 1, first));
    const end = start + 14 * 86_400_000;
    const result = { start, end, label: gregorian.formatRange(start, end) };
    windows.set(year, result);
    return result;
  }
  throw new Error('Chinese calendar unavailable');
}

export function festivalAt(date: Date): Festival | undefined {
  const month = date.getMonth();
  const day = date.getDate();
  if (month === 9 && day >= 25) return 'Halloween';
  if (month === 11 && day >= 20 && day <= 26) return 'Christmas';
  if (month <= 2) {
    const { start, end } = lunarWindow(date.getFullYear());
    const today = localDay(date);
    if (today >= start && today <= end) return 'Lunar New Year';
  }
  return undefined;
}

export function festivalWindow(festival: Festival, now = new Date()): string {
  if (festival === 'Halloween') return 'Oct 25–31';
  if (festival === 'Christmas') return 'Dec 20–26';
  const year = now.getFullYear();
  const current = lunarWindow(year);
  return localDay(now) <= current.end ? current.label : lunarWindow(year + 1).label;
}
