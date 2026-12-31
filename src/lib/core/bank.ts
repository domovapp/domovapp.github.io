/**
 * Разпознаване на движенията по банката (RG-70). Програмата предлага, а сигурно е само едно:
 * верен код и точна сума. Всичко друго чака човек.
 */
import { accounts, annualStatus, chargesNow, ownerAccounts, splitForOwner, unpaidExpenses, type Account, type PayLine } from './ledger.ts';
import { monthOf, todayIso } from './months.ts';
import { apply, bankUse, check, holdersOf, isClosed, newId, nextReceipt, type Op } from './ops.ts';
import { findCodes, findTypo, plainCode } from './paycode.ts';
import { firstOpenMonth } from './timeline.ts';
import type { Cents } from './money.ts';
import type { Book, Charge, Expense, Holder, Income, IncomeKind, Movement, Payment, Transfer } from './types.ts';

export const bankHolders = (book: Book): Holder[] => holdersOf(book.settings).filter((h) => h.bank);
export const cashHolders = (book: Book): Holder[] => holdersOf(book.settings).filter((h) => !h.bank);
export const payOn = (book: Book): boolean => !!book.settings.pay?.on;

export type MovementState = 'waiting' | 'done' | 'ignored';
export function movementState(book: Book, m: Movement): MovementState {
	return m.ignored ? 'ignored' : bankUse(book, m.id) ? 'done' : 'waiting';
}
export const waiting = (book: Book): Movement[] => (book.movements.length ? book.movements.filter((m) => movementState(book, m) === 'waiting').sort((a, b) => a.date.localeCompare(b.date)) : []);

/** Какво е движението. */
export type Decision =
	| { as: 'payment'; lines: PayLine[] }
	| { as: 'income'; kind: IncomeKind; note?: string }
	| { as: 'expense'; categoryId: string; note?: string }
	| { as: 'bill'; expenseId: string }
	| { as: 'transfer'; holder: string }
	| { as: 'ignore'; reason: string };

/**
 * Защо се предлага точно това:
 * exact — верен код и точна сума; amount — верен код, друга сума; many — кодове на няколко имота без ясни суми;
 * typo — код с една грешка; number, name, payer, sum — без код, но познат по номера, името, сметката или сумата;
 * bill, fee, payee, cash — за парите, които излизат; none — не е познато.
 */
export type Why = 'exact' | 'amount' | 'many' | 'typo' | 'number' | 'name' | 'payer' | 'sum' | 'bill' | 'fee' | 'payee' | 'cash' | 'none';
export interface Suggestion {
	why: Why;
	decision?: Decision;
}

/** Нещата, които се смятат веднъж за цялото извлечение. */
export interface Context {
	charges: Charge[];
	today: string;
}
export const context = (book: Book, today = todayIso()): Context => ({ charges: chargesNow(book, new Date(`${today}T12:00:00`)), today });

/** Сумите, които този имот има причина да плати точно сега. */
function expected(book: Book, byUnit: Map<string, Account>, unitId: string, x: Context): Set<Cents> {
	const a = byUnit.get(unitId);
	const u = book.units.find((v) => v.id === unitId);
	const out = new Set<Cents>();
	if (!a || !u) return out;
	const add = (v: Cents) => v > 0 && out.add(v);
	add(-a.balance);
	add(-(a.balance - a.fundBalance));
	add(ownerAccounts(book, byUnit).find((g) => g.unitIds.includes(unitId))?.owes ?? 0);
	const an = annualStatus(book, u, Number(x.today.slice(0, 4)), x.today);
	if (an.state !== 'none') add(an.expected - an.paid);
	return out;
}

/** „K7M3-07-42 30 K7M3-12-88 12,50“: сумите, написани след всеки код. */
function statedAmounts(text: string, codes: string[]): Cents[] {
	return codes.map((c) => {
		// Кодът може да е с други тирета, интервали или на кирилица, затова се търси знак по знак.
		let i = 0;
		let k = 0;
		for (; i < text.length && k < c.length; i++) {
			const p = plainCode(text[i]);
			if (p) k = p === c[k] ? k + 1 : p === c[0] ? 1 : 0;
		}
		const m = k === c.length ? /^\s*[-–:=]?\s*(\d{1,6})(?:[.,](\d{1,2}))?(?=\s|[;,+]|€|е|e|$)/i.exec(text.slice(i)) : null;
		return m ? Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0')) : 0;
	});
}

const words = (s: string) => s.toLowerCase().split(/[^\p{L}]+/u).filter((w) => w.length > 2);

export function suggest(book: Book, m: Movement, x: Context, byUnit = accounts(book, x.charges)): Suggestion {
	const text = m.text ?? '';
	if (m.amount < 0) return suggestOut(book, m, text);

	const split = (unitId: string): Decision => ({ as: 'payment', lines: splitForOwner(book, byUnit, unitId, m.amount) });
	const codes = findCodes(book, text).map((c) => c.unitId);
	if (codes.length === 1) {
		const ok = expected(book, byUnit, codes[0], x).has(m.amount);
		return { why: ok ? 'exact' : 'amount', decision: split(codes[0]) };
	}
	if (codes.length > 1) {
		const stated = statedAmounts(text, codes.map((id) => plainCode(book.payCodes[id])));
		if (stated.every((v) => v > 0) && stated.reduce((s, v) => s + v, 0) === m.amount) return { why: 'exact', decision: { as: 'payment', lines: codes.map((unitId, i) => ({ unitId, amount: stated[i] })) } };
		const debts = codes.map((id) => Math.max(0, -(byUnit.get(id)?.balance ?? 0)));
		let left = m.amount;
		const lines = codes.map((unitId, i) => {
			const amount = Math.min(left, debts[i]);
			left -= amount;
			return { unitId, amount };
		});
		lines[0].amount += left;
		return { why: left === 0 && debts.every((d) => d > 0) && debts.reduce((s, d) => s + d, 0) === m.amount ? 'exact' : 'many', decision: { as: 'payment', lines: lines.filter((l) => l.amount > 0) } };
	}
	const typo = findTypo(book, text);
	if (typo) return { why: 'typo', decision: split(typo) };

	// „вноска ап. 7“, „апартамент 12“, „ap 7“
	const no = /(?:^|[^\p{L}])(?:ап|апарт\p{L}*|имот|ap|apt|apart\p{L}*)\s*\.?\s*(?:№|no\.?|nr\.?)?\s*(\d+\s?\p{L}?)(?=[^\p{L}\d]|$)/iu.exec(text)?.[1]?.replace(/\s/g, '').toUpperCase();
	const byNumber = no ? book.units.filter((u) => u.number.toUpperCase() === no) : [];
	if (byNumber.length === 1) return { why: 'number', decision: split(byNumber[0].id) };

	const before = m.payer ? book.movements.filter((o) => o.payer === m.payer && o.id !== m.id).map((o) => o.id) : [];
	const paid = [...new Set(book.payments.filter((p) => p.bank && !p.reversed && before.includes(p.bank)).map((p) => p.unitId))];
	if (paid.length) return { why: 'payer', decision: split(paid.at(-1)!) };

	const said = new Set(words(`${m.name ?? ''} ${text}`));
	const named = book.units.filter((u) => {
		const w = words(u.contact?.name ?? '');
		return w.length > 1 && w.filter((v) => said.has(v)).length > 1;
	});
	if (named.length === 1 || (named.length > 1 && new Set(named.map((u) => u.owner ?? u.id)).size === 1)) return { why: 'name', decision: split(named[0].id) };

	const same = book.units.filter((u) => -(byUnit.get(u.id)?.balance ?? 0) === m.amount);
	if (same.length === 1) return { why: 'sum', decision: split(same[0].id) };
	return { why: 'none' };
}

function suggestOut(book: Book, m: Movement, text: string): Suggestion {
	const bills = unpaidExpenses(book).filter((e) => !e.span && e.amount === -m.amount);
	if (bills.length === 1) return { why: 'bill', decision: { as: 'bill', expenseId: bills[0].id } };
	const all = `${m.name ?? ''} ${text}`;
	if (/тегл|банкомат|atm|withdraw/i.test(all)) return { why: 'cash', decision: { as: 'transfer', holder: cashHolders(book)[0]?.id ?? '' } };
	const before = m.payer ? new Set(book.movements.filter((o) => o.payer === m.payer && o.id !== m.id).map((o) => o.id)) : new Set<string>();
	const last = book.expenses.findLast((e) => e.bank && before.has(e.bank));
	if (last) return { why: 'payee', decision: { as: 'expense', categoryId: last.categoryId } };
	if (/такса|такси|комисион|обслужване|\bfee|charge|taksa/i.test(all)) {
		const cat = book.categories.find((c) => /банк/i.test(c.name));
		if (cat) return { why: 'fee', decision: { as: 'expense', categoryId: cat.id } };
		return { why: 'fee' };
	}
	return { why: 'none' };
}

/** Датата на записа: тази от банката, а ако месецът ѝ е приключен — първият ден на отворения. */
export function bookDate(book: Book, date: string): string {
	return isClosed(book, monthOf(date)) ? `${firstOpenMonth(book)}-01` : date;
}

/** Операциите за едно решение или защо не може. */
export function decide(book: Book, m: Movement, d: Decision): Op[] | string {
	const date = bookDate(book, m.date);
	const late = date !== m.date ? `по банка на ${m.date.split('-').reverse().join('.')}` : '';
	const note = (s?: string) => [s?.trim(), late].filter(Boolean).join(', ') || undefined;
	const amount = Math.abs(m.amount);
	switch (d.as) {
		case 'ignore':
			return d.reason.trim() ? [{ t: 'put', c: 'movements', r: { ...m, ignored: d.reason.trim() } }] : 'Нужна е причина.';
		case 'payment': {
			if (m.amount < 0) return 'Парите са излезли от сметката, а не влезли.';
			const lines = d.lines.filter((l) => l.amount);
			if (!lines.length || lines.some((l) => !l.unitId)) return 'Изберете имот.';
			if (lines.some((l) => l.amount < 0) || lines.reduce((s, l) => s + l.amount, 0) !== amount) return 'Сумите по имоти не правят цялата сума.';
			const receipt = nextReceipt(book);
			return lines.map((l) => ({ t: 'put', c: 'payments', r: { id: newId('p'), unitId: l.unitId, date, amount: l.amount, method: 'bank', holder: m.holder, receipt, forFund: l.forFund || undefined, note: note(), bank: m.id } satisfies Payment }));
		}
		case 'income':
			return [{ t: 'put', c: 'incomes', r: { id: newId('i'), date, kind: d.kind, amount, holder: m.holder, note: note(d.note), bank: m.id } satisfies Income }];
		case 'expense':
			return [{ t: 'put', c: 'expenses', r: { id: newId('x'), month: monthOf(date), categoryId: d.categoryId, amount, scope: { level: 'all' }, paidOn: date, paid: { from: 'cash', holder: m.holder }, note: note(d.note), bank: m.id } satisfies Expense }];
		case 'bill': {
			const e = book.expenses.find((v) => v.id === d.expenseId);
			if (!e) return 'Сметката я няма.';
			return [{ t: 'put', c: 'expenses', r: { ...e, unpaid: undefined, paidOn: date, paid: { from: e.paid.from === 'fund' ? 'fund' : 'cash', holder: m.holder }, bank: m.id } }];
		}
		case 'transfer': {
			if (!d.holder || d.holder === m.holder) return 'Изберете между кого се прехвърлят парите.';
			return [{ t: 'put', c: 'transfers', r: { id: newId('t'), date, from: m.amount > 0 ? d.holder : m.holder, to: m.amount > 0 ? m.holder : d.holder, amount, note: note(), bank: m.id } satisfies Transfer }];
		}
	}
}

export interface Planned {
	op: Op;
	m: Movement;
	/** Какво е решено; без него е само внесеното движение. */
	d?: Decision;
}
export interface Plan {
	items: Planned[];
	/** Нови движения; вече внесени; отпреди началото на воденето. */
	added: number;
	known: number;
	early: number;
	/** Колко са записани сами. */
	exact: number;
}

/** Точните съвпадения, които могат да се запишат без въпрос. Дълговете се менят с всяко записано плащане. */
function record(book: Book, list: Movement[], x: Context, items: Planned[]): { book: Book; exact: number } {
	let exact = 0;
	for (const m of list) {
		// Приключен месец е изключение и го вижда човек.
		if (m.amount < 0 || isClosed(book, monthOf(m.date))) continue;
		const s = suggest(book, m, x);
		if (s.why !== 'exact' || !s.decision) continue;
		const ops = decide(book, m, s.decision);
		if (typeof ops === 'string') continue;
		let next = book;
		let bad = false;
		for (const op of ops) {
			if (check(next, op, x.today)) bad = true;
			else next = apply(next, op);
		}
		if (bad) continue;
		book = next;
		items.push(...ops.map((op) => ({ op, m, d: s.decision })));
		exact++;
	}
	return { book, exact };
}

/** Внасяне на извлечение: познатите движения се прескачат, а точните се записват, ако така е избрано. */
export function planImport(book: Book, list: Movement[], x: Context): Plan {
	const have = new Set(book.movements.map((m) => m.id));
	const start = `${book.settings.startMonth}-01`;
	const fresh = list.filter((m) => !have.has(m.id) && m.date >= start).sort((a, b) => a.date.localeCompare(b.date));
	const items: Planned[] = fresh.map((m) => ({ op: { t: 'put', c: 'movements', r: m }, m }));
	const full = { ...book, movements: [...book.movements, ...fresh] };
	const { exact } = book.settings.pay?.auto ? record(full, fresh, x, items) : { exact: 0 };
	return { items, added: fresh.length, known: list.filter((m) => have.has(m.id)).length, early: list.filter((m) => m.date < start).length, exact };
}

/** „Потвърди точните“: всички чакащи с верен код и точна сума. */
export function planExact(book: Book, x: Context): Planned[] {
	const items: Planned[] = [];
	record(book, waiting(book), x, items);
	return items;
}

/** Колко да напише съседът в превода: дългът на собственика, а ако няма — нищо. */
export function owed(book: Book, byUnit: Map<string, Account>, unitId: string): Cents {
	return ownerAccounts(book, byUnit).find((g) => g.unitIds.includes(unitId))?.owes ?? 0;
}
