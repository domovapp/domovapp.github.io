/**
 * Поправки направо в таблицата (RG-55). Домоуправителят казва защо; Администраторът може и без
 * причина. Старата стойност винаги остава в историята. Връща операции за check() или текст на грешката.
 */
import { chargesForMonth } from './ledger.ts';
import { monthLabel } from './months.ts';
import { apply, check, newId, nextReceipt, type Op } from './ops.ts';
import type { Book, Charge, Expense, Income, Payment, Transfer } from './types.ts';

export type FixColl = 'expenses' | 'payments' | 'incomes' | 'transfers';
export type FixRecord = Expense | Payment | Income | Transfer;

/** Записва се вместо причина, когато Администраторът не е дал. */
export const NO_REASON = 'без посочена причина';
const why = (reason: string, admin: boolean) => reason.trim() || (admin ? NO_REASON : '');

const same = (a: object, b: object) => {
	const flat = (x: object) => JSON.stringify(Object.entries(x).filter(([, v]) => v !== undefined).sort(([p], [q]) => p.localeCompare(q)));
	return flat(a) === flat(b);
};

/** Нова стойност на записа. Плащането се сторнира и се въвежда ново, с нов номер на разписка. */
export function fixOps(book: Book, c: FixColl, next: FixRecord, said: string, at: string, admin = false): Op[] | string {
	const reason = why(said, admin);
	const old = (book[c] as FixRecord[]).find((x) => x.id === next.id);
	if (!old) return 'Записът не съществува.';
	if (!reason) return 'Нужна е причина.';
	if (same(old, next)) return 'Няма промяна.';
	if (c === 'expenses') return [{ t: 'put', c, r: next as Expense }];
	if (c === 'payments') return [{ t: 'reverse', id: old.id, reason, at }, { t: 'put', c, r: { ...(next as Payment), id: newId('p'), receipt: nextReceipt(book), reversed: undefined } }];
	return [{ t: 'del', c, id: old.id, reason }, { t: 'put', c, r: { ...next, id: newId(c === 'incomes' ? 'i' : 't') } as Income | Transfer }];
}

/** Махане на записа: плащането се сторнира, останалото се изтрива. */
export function dropOps(book: Book, c: FixColl, id: string, said: string, at: string, admin = false): Op[] | string {
	const reason = why(said, admin);
	if (!(book[c] as FixRecord[]).some((x) => x.id === id)) return 'Записът не съществува.';
	if (!reason) return 'Нужна е причина.';
	return [c === 'payments' ? { t: 'reverse', id, reason, at } : { t: 'del', c, id, reason }];
}

type Item = { op: Op; text: string };

/**
 * Администраторът не го спира приключен месец (RG-55): отваря само колкото месеци трябва, прави
 * промяната и ги приключва пак. Замразените дялове остават, както са били; наново се смятат само
 * тези на пипнатите сметки. Ако пречката е друга, връща items, а check() ще каже каква е.
 */
export function unlock(book: Book, items: Item[], at: string, today?: string): Item[] {
	const fails = (b: Book) => {
		for (const { op } of items) {
			if (check(b, op, today)) return true;
			b = apply(b, op);
		}
		return false;
	};
	if (!fails(book)) return items;
	const closed = [...book.closures].sort((a, b) => b.month.localeCompare(a.month));
	for (let k = 1; k <= closed.length; k++) {
		const open = closed.slice(0, k);
		const before = open.map((c): Item => ({ op: { t: 'reopen', month: c.month, at, reason: 'поправка на Администратора' }, text: `Отворен за поправка: ${monthLabel(c.month)}` }));
		let b = before.reduce((x, { op }) => apply(x, op), book);
		if (fails(b)) continue;
		b = items.reduce((x, { op }) => apply(x, op), b);
		const touched = new Set(items.flatMap(({ op }) => ((op.t === 'put' || op.t === 'del') && op.c === 'expenses' ? [op.t === 'put' ? op.r.id : op.id] : [])));
		const mine = (c: Charge) => touched.has(c.expenseId ?? '');
		const after = open.reverse().map((c): Item => ({ op: { t: 'close', month: c.month, at: c.at, charges: [...c.charges.filter((x) => !mine(x)), ...chargesForMonth(b, c.month).filter(mine)] }, text: `Приключен пак след поправка: ${monthLabel(c.month)}` }));
		return [...before, ...items, ...after];
	}
	return items;
}
