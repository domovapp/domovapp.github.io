/**
 * Проверка на чужда история, преди да стане книга (RG-148). Архивът е обикновен файл и може да е променян на ръка,
 * а приключеният месец носи дяловете си готови. Тук те се смятат наново и се сравняват.
 * Разлика не значи измама: по-стара версия може да е смятала другояче. Затова се казва, а не се спира.
 */
import { chargesForMonth } from './ledger.ts';
import { formatEur, type Cents } from './money.ts';
import { monthLabel } from './months.ts';
import { unitName } from './names.ts';
import { apply, check, type Coll, type Entry, type Op } from './ops.ts';
import { CASH_SHARE, type Book, type Charge } from './types.ts';

/** Записите за пари и за имотите; за събранията и гласовете правилата са по дата и се менят. */
const MONEY = new Set<Coll>(['expenses', 'payments', 'transfers', 'incomes', 'ownerChanges', 'units']);
const MOST = 6;

/** Дяловете в приключването са цели центове за познати имоти и за същия месец. */
export function badClosing(book: Book | null, op: Op): boolean {
	if (op.t !== 'close') return false;
	const ids = new Set(book?.units.map((u) => u.id));
	return !op.charges.every((c) => c && Number.isInteger(c.amount) && c.month === op.month && (c.unitId === CASH_SHARE || ids.has(c.unitId)) && (c.source === 'fund' || typeof c.expenseId === 'string') && [c.weight, c.totalWeight, c.base].every((n) => Number.isFinite(n)));
}

const total = (list: Charge[]) => {
	const out = new Map<string, Cents>();
	for (const c of list) out.set(c.unitId, (out.get(c.unitId) ?? 0) + c.amount);
	return out;
};

/** Какво в историята не е такова, каквото програмата сама би записала. Празно — всичко се връзва. */
export function audit(entries: Entry[]): string[] {
	const out: string[] = [];
	const refused = new Map<string, number>();
	let book: Book | null = null;
	for (const { op, by } of entries) {
		if (book && op.t === 'close') {
			const is = total(op.charges);
			const want = total(chargesForMonth(book, op.month));
			// Излишният цент от закръглянето е обикалял различно във версиите: по един за всяка сметка не се брои.
			const slack = book.expenses.filter((e) => e.month === op.month).length + 1;
			const off = [...new Set([...is.keys(), ...want.keys()])].filter((id) => Math.abs((is.get(id) ?? 0) - (want.get(id) ?? 0)) > slack);
			if (off.length) {
				const name = (id: string) => (id === CASH_SHARE ? 'Каса' : unitName(book!.units.find((u) => u.id === id) ?? { kind: 'other', number: '?' }));
				const list = off.slice(0, 4).map((id) => `${name(id)}: ${formatEur(is.get(id) ?? 0)} вместо ${formatEur(want.get(id) ?? 0)}`);
				out.push(`${monthLabel(op.month)}${by === 'admin' ? ' (поправен от Администратора)' : ''}: ${list.join('; ')}${off.length > 4 ? ` и още ${off.length - 4}` : ''}`);
			}
		}
		if (book && (op.t === 'reverse' || op.t === 'close' || op.t === 'reopen' || ((op.t === 'put' || op.t === 'del') && MONEY.has(op.c)))) {
			const err = check(book, op);
			if (err) refused.set(err, (refused.get(err) ?? 0) + 1);
		}
		book = apply(book, op);
	}
	for (const [err, n] of refused) out.push(`${n === 1 ? 'Запис, който' : `${n} записа, които`} програмата не би приела: „${err}“`);
	return out.length > MOST ? [...out.slice(0, MOST), `и още ${out.length - MOST}`] : out;
}
