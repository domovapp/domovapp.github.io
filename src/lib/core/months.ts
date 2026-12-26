import type { Month } from './types.ts';

export function monthOf(date: Date | string): Month {
	if (typeof date === 'string') return date.slice(0, 7);
	return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

/** Днес по местно време: "2027-01-05". */
export function todayIso(d: Date = new Date()): string {
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Последният ден на месеца: "2027-06" → "2027-06-30". */
export function lastDayOf(m: Month): string {
	const [y, mo] = m.split('-').map(Number);
	return `${m}-${String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, '0')}`;
}

export function addMonths(m: Month, n: number): Month {
	const [y, mo] = m.split('-').map(Number);
	const d = new Date(y, mo - 1 + n, 1);
	return monthOf(d);
}

/** Всички месеци от from до to включително. */
export function monthRange(from: Month, to: Month): Month[] {
	const out: Month[] = [];
	for (let m = from; m <= to; m = addMonths(m, 1)) out.push(m);
	return out;
}

export function isMonth(s: string): boolean {
	return /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
}

export function monthLabel(m: Month): string {
	return new Date(`${m}-01T12:00:00`).toLocaleDateString('bg-BG', { month: 'long', year: 'numeric' });
}

/** Месеци с думи, а поредните — като период: „януари–март 2026 г., май 2026 г.“. */
export function monthsText(list: Month[]): string {
	const runs: Array<[Month, Month]> = [];
	for (const m of [...new Set(list)].sort()) {
		const last = runs.at(-1);
		if (last && addMonths(last[1], 1) === m) last[1] = m;
		else runs.push([m, m]);
	}
	const name = (m: Month) => new Date(`${m}-01T12:00:00`).toLocaleDateString('bg-BG', { month: 'long' });
	return runs.map(([a, b]) => (a === b ? monthLabel(a) : a.slice(0, 4) === b.slice(0, 4) ? `${name(a)}–${monthLabel(b)}` : `${monthLabel(a)} – ${monthLabel(b)}`)).join(', ');
}
