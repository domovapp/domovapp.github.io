/** Предаване на управлението (RG-99…RG-101; ЗУЕС чл. 23, ал. 7). */
import { cashByHolder } from './ledger.ts';
import { addMonths } from './months.ts';
import { holdersOf } from './ops.ts';
import type { Book, Handover, Month } from './types.ts';

/** Парите по книга при всеки държател. Преброеното започва със същата сума. */
export function moneyNow(book: Book): Handover['money'] {
	const by = cashByHolder(book);
	return holdersOf(book.settings).map((h) => {
		const now = by.get(h.id) ?? 0;
		return { holder: h.id, name: h.name, book: now, counted: Math.max(0, now) };
	});
}
/** Разликата между преброеното и книгата: + в повече, − липсва. */
export const gap = (h: Pick<Handover, 'money'>): number => h.money.reduce((s, m) => s + m.counted - m.book, 0);

/** Отминалите месеци, които още не са приключени: по-добре е да се приключат преди предаването. */
export function openMonths(book: Book, today: string): Month[] {
	const out: Month[] = [];
	for (let m = book.settings.startMonth; m < today.slice(0, 7); m = addMonths(m, 1)) if (!book.closures.some((c) => c.month === m)) out.push(m);
	return out;
}

export function checkHandover(h: Handover, was: Handover | undefined): string | null {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(h.date)) return 'Напишете деня на предаването.';
	if (!Array.isArray(h.money) || !h.money.length || !h.money.every((m) => m.name && Number.isInteger(m.book) && Number.isInteger(m.counted))) return 'Проверете преброените пари.';
	if (h.money.some((m) => m.counted < 0)) return 'Преброената сума не може да е под нулата.';
	if (!Array.isArray(h.items) || h.items.length > 40 || !h.items.every((x) => typeof x === 'string' && x.trim())) return 'Проверете какво се предава.';
	if (was?.accepted) return 'Предаването е прието и не се променя.';
	return h.accepted ? 'Управлението се приема от новия домоуправител, от неговия профил.' : null;
}
