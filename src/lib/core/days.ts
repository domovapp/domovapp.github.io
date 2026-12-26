/** Дни и официални празници — за сроковете на общото събрание (RG-91). */

const DAY = 864e5;
const utc = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (d: string, n: number): string => iso(utc(d) + n * DAY);
/** Същият ден на следващия месец, а ако го няма — последният му ден: 31.01 → 28.02. */
export function monthLater(d: string): string {
	const [y, m, day] = d.split('-').map(Number);
	const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
	return iso(Date.UTC(y, m, Math.min(day, last)));
}
/** 0 = неделя … 6 = събота. */
export const weekday = (d: string): number => new Date(utc(d)).getUTCDay();
export const isDate = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(utc(s)) && iso(utc(s)) === s;
export const isTime = (s: unknown): s is string => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
/** Час по-късно: „19:00“ → „20:00“. */
export const hourLater = (t: string): string => `${String((Number(t.slice(0, 2)) + 1) % 24).padStart(2, '0')}${t.slice(2)}`;
/** Колко часа има между два момента по часовника на стената. */
export const hoursBetween = (a: { date: string; at: string }, b: { date: string; at: string }): number =>
	(Date.parse(`${b.date}T${b.at}:00Z`) - Date.parse(`${a.date}T${a.at}:00Z`)) / 36e5;

/** Православният Великден по нов стил (важи за 1900–2099). */
export function easter(y: number): string {
	const d = (19 * (y % 19) + 15) % 30;
	const e = (2 * (y % 4) + 4 * (y % 7) - d + 34) % 7;
	const m = Math.floor((d + e + 114) / 31);
	return addDays(`${y}-${String(m).padStart(2, '0')}-${String(((d + e + 114) % 31) + 1).padStart(2, '0')}`, 13);
}

/** Официалните празници по чл. 154, ал. 1 от Кодекса на труда. */
const FIXED = ['01-01', '03-03', '05-01', '05-06', '05-24', '09-06', '09-22', '12-24', '12-25', '12-26'];
const easterDays = (y: number) => [-2, -1, 0, 1].map((n) => addDays(easter(y), n));
export const isHoliday = (d: string): boolean => FIXED.includes(d.slice(5)) || easterDays(Number(d.slice(0, 4))).includes(d);

/** Почивни заради празник в събота или неделя: първият или първите два работни дни след него (чл. 154, ал. 2). */
function movedDays(y: number): Set<string> {
	const out = new Set<string>();
	for (const f of [...FIXED].sort()) {
		let d = `${y}-${f}`;
		if (![0, 6].includes(weekday(d))) continue;
		do d = addDays(d, 1);
		while ([0, 6].includes(weekday(d)) || isHoliday(d) || out.has(d));
		out.add(d);
	}
	return out;
}
/** Делничен ден, обявен за почивен, защото празник се е паднал в събота или неделя (чл. 13, ал. 8, т. 3). */
export const isMovedRest = (d: string): boolean => ![0, 6].includes(weekday(d)) && !isHoliday(d) && movedDays(Number(d.slice(0, 4))).has(d);
export const isWorkday = (d: string): boolean => {
	const y = Number(d.slice(0, 4));
	return ![0, 6].includes(weekday(d)) && !isHoliday(d) && !movedDays(y).has(d);
};
export function nextWorkday(d: string): string {
	do d = addDays(d, 1);
	while (!isWorkday(d));
	return d;
}
