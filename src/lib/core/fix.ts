/**
 * Поправки направо в таблицата (RG-55). Домоуправителят казва защо; Администраторът може и без
 * причина. Старата стойност винаги остава в историята. Връща операции за check() или текст на грешката.
 */
import { allocate } from './allocate.ts';
import { chargesForMonth, partsOf } from './ledger.ts';
import type { Cents } from './money.ts';
import { addMonths, isMonth, monthLabel, monthRange } from './months.ts';
import { apply, check, newId, nextReceipt, type Op } from './ops.ts';
import type { Book, Charge, Expense, Income, Month, Payment, Transfer } from './types.ts';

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

/**
 * Една сметка за месеците от from до to (RG-169): по един запис за всеки месец, с равни части от сумата.
 * Без остатък: сборът на частите е точно total. ids — досегашните записи на сметката, поред; липсващите са нови.
 */
export function spreadBill(bill: Omit<Expense, 'id' | 'month' | 'amount' | 'span'>, total: Cents, from: Month, to: Month, ids: string[] = []): Expense[] | string {
	if (!isMonth(from) || !isMonth(to)) return 'Изберете за кой месец е сметката.';
	if (to < from) return 'Последният месец е преди първия.';
	if (from === to) return [{ ...bill, id: ids[0] ?? newId('x'), month: from, amount: total, span: undefined }];
	if (to > addMonths(from, MOST - 1)) return `Една сметка може да е най-много за ${MOST} месеца.`;
	const months = monthRange(from, to);
	if (total < months.length) return 'Сумата е твърде малка, за да се раздели по месеци.';
	const parts = allocate(total, months.map((m) => [m, 1] as const));
	const span = { id: newId('s'), from, to, total };
	return months.map((month, i) => ({ ...bill, id: ids[i] ?? newId('x'), month, amount: parts.get(month)!, span }));
}
/** Толкова месеца най-много: годишен абонамент или застраховка за две години. */
const MOST = 24;

/** Поправка на цялата сметка: next.amount е общата сума, а месеците може да станат повече или по-малко. */
export function fixBill(book: Book, next: Expense, from: Month, to: Month, said: string, admin = false): Op[] | string {
	const reason = why(said, admin);
	const old = book.expenses.find((x) => x.id === next.id);
	if (!old) return 'Записът не съществува.';
	if (!reason) return 'Нужна е причина.';
	const parts = partsOf(book, old);
	const { id: _, month: __, amount, span: ___, ...bill } = next;
	const made = spreadBill(bill, amount, from, to, parts.map((x) => x.id));
	if (typeof made === 'string') return made;
	// Номерът на общото не е промяна.
	const keep = old.span ? made.map((x) => (x.span ? { ...x, span: { ...x.span, id: old.span!.id } } : x)) : made;
	const ops: Op[] = [
		...parts.slice(keep.length).map((x): Op => ({ t: 'del', c: 'expenses', id: x.id, reason })),
		...keep.filter((x, i) => !parts[i] || !same(parts[i], x)).map((r): Op => ({ t: 'put', c: 'expenses', r }))
	];
	return ops.length ? ops : 'Няма промяна.';
}

/** Махане на записа: плащането се сторнира, останалото се изтрива. Сметка за няколко месеца се маха цялата. */
export function dropOps(book: Book, c: FixColl, id: string, said: string, at: string, admin = false): Op[] | string {
	const reason = why(said, admin);
	const old = (book[c] as FixRecord[]).find((x) => x.id === id);
	if (!old) return 'Записът не съществува.';
	if (!reason) return 'Нужна е причина.';
	if (c === 'expenses') return partsOf(book, old as Expense).map((x) => ({ t: 'del', c, id: x.id, reason }));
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
