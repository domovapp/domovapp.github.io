/**
 * Симулация: случайни измислени сгради и случайна работа с тях — сметки, плащания, поправки, приключване,
 * отваряне, продажби, смяна на правила. След това всяка сума се пресмята и отделно, без кода на програмата,
 * а историята минава през запис като текст, както в браузъра и на сървъра.
 */
import { describe, expect, it } from 'vitest';
import { audit } from './audit.ts';
import { dropOps, fixBill, fixOps, spreadBill, unlock } from './fix.ts';
import { accounts, cashByHolder, cashOnHand, cashOwners, chargesForMonth, chargesNow, fundIsSeparate, partsOf, splitForOwner } from './ledger.ts';
import { addMonths, lastDayOf, monthOf, monthRange } from './months.ts';
import { apply, check, isClosed, nextReceipt, portable, replay, type Entry, type Op } from './ops.ts';
import { monthReport } from './report.ts';
import { MIN_WAGE } from './setup.ts';
import { tableYears, unitTable } from './table.ts';
import { categoryAt, changeCategory, changeShares, changeUnit, firstOpenMonth, sharesAt, unitAt } from './timeline.ts';
import { CASH_SHARE, type Book, type Expense, type Month, type Payment, type Unit } from './types.ts';

const TODAY = '2026-12-24';
const NOW = new Date(`${TODAY}T12:00:00`);
const AT = NOW.toISOString();

function dice(seed: number) {
	let s = (seed * 2654435761) >>> 0;
	const next = () => {
		s = (s + 0x6d2b79f5) >>> 0;
		let t = Math.imul(s ^ (s >>> 15), 1 | s);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
	const int = (a: number, b: number) => a + Math.floor(next() * (b - a + 1));
	return { int, yes: (p: number) => next() < p, pick: <T>(l: readonly T[]): T => l[int(0, l.length - 1)] };
}

/** Точният дял на всеки, с дроби: независимо пресмятане на правилата. */
function exact(book: Book, e: Expense) {
	const cat = categoryAt(book.categories.find((c) => c.id === e.categoryId)!, e.month);
	const to = sharesAt(book.settings, e.month);
	const w = new Map<string, { w: number; pays: boolean }>();
	let sum = 0;
	for (const u of book.units.map((x) => unitAt(x, e.month))) {
		const entrance = book.entrances.find((x) => x.id === u.entranceId)!;
		if (!u.participates || (e.scope.level === 'entrance' && entrance.id !== e.scope.id) || (e.scope.level === 'building' && entrance.buildingId !== e.scope.id)) continue;
		if (cat.onlyKinds?.length && !cat.onlyKinds.includes(u.kind)) continue;
		const out = !!u.excludedFrom?.includes(cat.id) || !!cat.exceptFloors?.includes(u.floor);
		if ((out && to.excluded === 'others') || (u.exempt && to.exempt === 'others')) continue;
		const people = u.occupancy === 'occupied' ? Math.max(1, u.residents - u.kidsUnder6 + (cat.noPets ? 0 : u.pets)) : 1;
		const weight = cat.method === 'equal' ? 1 : cat.method === 'idealParts' ? (u.idealPart ?? 0) : people;
		if (!weight) continue;
		sum += weight;
		w.set(u.id, { w: weight, pays: !out && !u.exempt });
	}
	const split = cat.method !== 'none' && e.paid.from !== 'fund' && sum > 0 && [...w.values()].some((x) => x.pays);
	return { w, sum, split };
}

function simulate(seed: number) {
	const { int, yes, pick } = dice(seed);
	let n = 0;
	const id = (p: string) => `${p}${seed}-${++n}`;
	const start = pick(['2025-11', '2026-01', '2026-03', '2026-06']);
	const months = monthRange(start, '2026-12');
	const cashier = yes(0.4);
	const method = pick(['off', 'fixed', 'idealParts', 'legalMin', 'off'] as const);
	let book = null as unknown as Book;
	const history: Entry[] = [];
	const put = (op: Op, by?: 'admin'): string | null => {
		// Както при истински запис: операцията става текст и се чете обратно.
		const safe = JSON.parse(JSON.stringify(portable(op))) as Op;
		const err = check(book, safe, TODAY);
		if (err) return err;
		book = apply(book, safe);
		history.push({ n: history.length + 1, at: AT, text: 'симулация', op: safe, ...(by ? { by } : {}) });
		return null;
	};
	const blocks = Array.from({ length: int(1, 2) }, (_, i) => ({ id: `b${i}`, name: `Блок ${i + 1}` }));
	const entrances = blocks.flatMap((b) => Array.from({ length: int(1, 3) }, (_, i) => ({ id: `${b.id}e${i}`, buildingId: b.id, name: 'АБВ'[i] })));
	put({
		t: 'init',
		settings: {
			name: 'Измислен вход',
			startMonth: start,
			openingCash: int(-5000, 50000),
			fund: method === 'off' ? { method, amount: 0 } : { method, amount: method === 'legalMin' ? 0 : int(100, 6000), collect: pick(['included', 'separate'] as const), floor: (method === 'idealParts' && seed % 2 === 0) || undefined, opening: yes(0.4) ? int(1, 3000) : undefined, onlyKinds: yes(0.5) ? ['apartment'] : undefined },
			minWage: { ...MIN_WAGE },
			holders: cashier ? [{ id: 'main', name: 'Домоуправител' }, { id: 'k', name: 'Касиер' }] : undefined,
			annual: { occupied: 7000, empty: 3500, dueMonth: 6 },
			shares: { exempt: pick(['cash', 'others'] as const), excluded: pick(['cash', 'others'] as const) }
		}
	});
	const openingCash = book.settings.openingCash;
	for (const r of blocks) put({ t: 'put', c: 'buildings', r });
	for (const r of entrances) put({ t: 'put', c: 'entrances', r });
	for (const e of entrances)
		for (let i = 1; i <= int(3, 9); i++) {
			const occupancy = pick(['occupied', 'occupied', 'empty', 'unknown'] as const);
			const residents = occupancy === 'empty' ? 0 : int(0, 5);
			put({ t: 'put', c: 'units', r: { id: id('u'), entranceId: e.id, number: String(i), kind: pick(['apartment', 'apartment', 'apartment', 'shop', 'garage'] as const), floor: int(0, 5), idealPart: yes(0.9) ? int(1, 900) / 100 : undefined, residents, kidsUnder6: int(0, Math.min(2, residents)), pets: int(0, 2), occupancy, participates: yes(0.93), exempt: yes(0.06) ? { reason: 'проба' } : undefined, owner: yes(0.2) ? `w${int(1, 4)}` : undefined, opening: yes(0.4) ? int(-9000, 9000) : 0 } });
		}
	for (let i = 0; i < int(3, 6); i++) put({ t: 'put', c: 'categories', r: { id: `c${i}`, name: ['Ток', 'Асансьор', 'Почистване', 'Ремонт', 'Вода', 'Друго'][i], method: pick(['equal', 'perResident', 'idealParts', 'equal', 'none'] as const), onlyKinds: yes(0.4) ? pick([['apartment' as const], ['garage' as const], ['apartment' as const, 'shop' as const]]) : undefined, exceptFloors: yes(0.3) ? [int(0, 2)] : undefined, noPets: seed % 3 === i % 3 || undefined } });

	const balances = () => JSON.stringify([...accounts(book, chargesNow(book, NOW), NOW).values()].map((a) => a.balance));
	const since = (m: Month) => (m < firstOpenMonth(book) ? firstOpenMonth(book) : m);
	const day = () => `${pick(months)}-${String(int(1, 24)).padStart(2, '0')}`;
	const acts: Array<() => unknown> = [
		() => {
			const month = pick(months);
			const paid = { from: yes(0.15) && book.settings.fund.method !== 'off' ? ('fund' as const) : ('cash' as const), holder: cashier ? pick(['main', 'k', undefined]) : undefined };
			const scope = yes(0.7) ? { level: 'all' as const } : yes(0.5) ? { level: 'entrance' as const, id: pick(entrances).id } : { level: 'building' as const, id: pick(blocks).id };
			put({ t: 'put', c: 'expenses', r: { id: id('x'), month, categoryId: pick(book.categories).id, amount: int(1, 40000), scope, paid, ...(yes(0.2) ? { unpaid: true } : yes(0.5) ? { paidOn: pick([lastDayOf(month), `${month}-10`, '2026-12-20']) } : {}) } });
		},
		// Платена предварително: за следващ месец или за няколко (RG-169).
		() => {
			const from = pick([...months, '2027-01', '2027-02']);
			const parts = spreadBill({ categoryId: pick(book.categories).id, scope: { level: 'all' }, paid: { from: 'cash' }, ...(yes(0.2) ? { unpaid: true } : { paidOn: pick(['2026-12-20', `${pick(months)}-10`]) }) }, int(1, 60000), from, addMonths(from, int(0, 5)));
			if (typeof parts === 'string') return;
			const [was, length] = [book, history.length];
			for (const r of parts)
				if (put({ t: 'put', c: 'expenses', r })) {
					book = was;
					history.length = length;
					return;
				}
		},
		() => put({ t: 'put', c: 'payments', r: { id: id('p'), unitId: pick(book.units).id, date: day(), amount: int(1, 15000), method: pick(['cash', 'bank'] as const), receipt: nextReceipt(book), holder: cashier ? pick(['main', 'k']) : undefined, forFund: yes(0.2) || undefined } }),
		() => {
			const total = int(1, 30000);
			const lines = splitForOwner(book, accounts(book, chargesNow(book, NOW), NOW), pick(book.units).id, total);
			expect(lines.reduce((t, l) => t + l.amount, 0)).toBe(total);
			const receipt = nextReceipt(book);
			for (const l of lines) put({ t: 'put', c: 'payments', r: { id: id('p'), date: '2026-12-20', method: 'cash', receipt, ...l } });
		},
		() => put({ t: 'put', c: 'incomes', r: { id: id('i'), date: day(), kind: pick(['rent', 'ads', 'donation', 'other'] as const), amount: int(1, 9000), toFund: yes(0.3) || undefined } }),
		() => cashier && put({ t: 'put', c: 'transfers', r: { id: id('t'), date: day(), from: 'k', to: 'main', amount: int(1, 9000) } }),
		// Поправка: домоуправителят с причина, Администраторът и в приключен месец.
		() => {
			const c = pick(['expenses', 'payments', 'incomes', 'transfers'] as const);
			const list = (book[c] as Array<Expense | Payment>).filter((x) => !('reversed' in x && x.reversed));
			if (!list.length) return;
			const admin = yes(0.25);
			const old = pick(list);
			const from = 'month' in old ? pick([old.month, ...months]) : '';
			const next = { ...old, amount: int(1, 20000) };
			const ops = yes(0.7) ? (c === 'expenses' ? fixBill(book, next as Expense, from, addMonths(from, int(0, 3)), admin ? '' : 'грешка', admin) : fixOps(book, c, next, admin ? '' : 'грешка', AT, admin)) : dropOps(book, c, old.id, admin ? '' : 'грешка', AT, admin);
			if (typeof ops === 'string') return;
			const [was, length, shut] = [book, history.length, book.closures.map((x) => x.month)];
			for (const { op } of admin ? unlock(book, ops.map((op) => ({ op, text: '' })), AT, TODAY) : ops.map((op) => ({ op })))
				if (put(op, admin ? 'admin' : undefined)) {
					book = was;
					history.length = length;
					return;
				}
			for (const m of shut) expect(isClosed(book, m), `след поправка ${m} пак е приключен`).toBe(true);
		},
		() => {
			const x = book.expenses.find((e) => e.unpaid);
			if (x) put({ t: 'put', c: 'expenses', r: { ...x, unpaid: undefined, paidOn: '2026-12-23' } });
		},
		() => {
			const month = months.find((m) => !isClosed(book, m));
			if (!month || month >= '2026-12') return;
			const before = balances();
			if (!put({ t: 'close', month, at: AT, charges: chargesForMonth(book, month) })) expect(balances(), 'приключването не мести сметки').toBe(before);
		},
		() => {
			const month = book.closures.map((c) => c.month).sort().at(-1);
			if (month) put({ t: 'reopen', month, at: AT, reason: 'проба' });
		},
		() => put({ t: 'put', c: 'units', r: changeUnit(pick(book.units), pick<Partial<Unit>>([{ residents: int(0, 6) }, { occupancy: pick(['occupied', 'empty'] as const) }, { exempt: yes(0.5) ? { reason: 'проба' } : undefined }, { excludedFrom: [pick(book.categories).id] }, { participates: yes(0.7) }]), since(pick(months)), start, yes(0.2) ? '2026-10' : undefined) }),
		() => put({ t: 'put', c: 'categories', r: changeCategory(pick(book.categories), pick([{ method: pick(['equal', 'perResident', 'idealParts'] as const) }, { exceptFloors: [int(0, 3)] }, { onlyKinds: undefined }]), since(pick(months)), start) }),
		() => put({ t: 'settings', settings: { shares: changeShares(book.settings.shares, { exempt: pick(['cash', 'others'] as const) }, since(pick(months)), start) } }),
		() => {
			const [annual, showDebts] = [yes(0.5) ? { occupied: 7000, empty: 3500, dueMonth: 6 } : undefined, yes(0.5) || undefined];
			put({ t: 'settings', settings: { annual, showDebts } });
			expect(book.settings.annual, 'изключената вноска е изключена').toEqual(annual);
			expect(book.settings.showDebts, 'изключеното показване е изключено').toBe(showDebts);
		},
		() => {
			const u = pick(book.units);
			const a = accounts(book, chargesNow(book, NOW), NOW).get(u.id)!;
			put({ t: 'put', c: 'ownerChanges', r: { id: id('o'), unitId: u.id, date: '2026-12-20', mode: pick(['keep', 'reset'] as const), balance: a.balance, fundPart: fundIsSeparate(book) ? a.fundBalance : undefined } });
		},
		() => {
			const o = book.ownerChanges.find((x) => x.mode === 'reset' && !x.settled && x.balance);
			if (o) put({ t: 'put', c: 'ownerChanges', r: { ...o, settled: { date: '2026-12-22' } } });
		}
	];
	const often = [0, 0, 0, 1, 1, 2, 2, 2, 3, 4, 5, 6, 6, 7, 8, 8, 9, 10, 10, 11, 12, 13, 14, 15];

	function verify() {
		const charges = chargesNow(book, NOW);
		const byUnit = accounts(book, charges, NOW);
		let cash = openingCash;
		for (const p of book.payments) if (!p.reversed) cash += p.amount;
		for (const x of book.expenses) if (!x.unpaid) cash -= x.amount;
		for (const i of book.incomes) cash += i.amount;
		for (const o of book.ownerChanges) if (o.mode === 'reset' && o.settled) cash -= o.balance;
		expect(cashOnHand(book), 'касата е сборът на парите').toBe(cash);
		expect([...cashByHolder(book).values()].reduce((a, b) => a + b, 0), 'парите по хора правят касата').toBe(cash);
		const w = cashOwners(book, byUnit, monthOf(NOW));
		expect(w.ahead - w.owes + w.fund + w.former + w.waiting - w.prepaid + w.common, '„Чии са парите“ прави касата').toBe(cash);
		expect(charges.filter((c) => c.month > monthOf(NOW)), 'месец, който не е започнал, не се начислява').toHaveLength(0);
		for (const e of book.expenses) {
			if (e.span) {
				const parts = partsOf(book, e);
				expect(parts.map((x) => x.month), 'по един запис за всеки месец').toEqual(monthRange(e.span.from, e.span.to));
				expect(parts.reduce((t, x) => t + x.amount, 0), 'частите правят цялата сметка').toBe(e.span.total);
			}
			if (e.month > monthOf(NOW)) continue;
			const mine = charges.filter((c) => c.expenseId === e.id);
			const sum = mine.reduce((t, c) => t + c.amount, 0);
			if (isClosed(book, e.month)) {
				if (mine.length) expect(sum, 'в приключен месец дяловете правят сметката').toBe(e.amount);
				continue;
			}
			const x = exact(book, e);
			expect(sum, 'дяловете правят точно сметката').toBe(x.split ? e.amount : 0);
			if (!x.split) continue;
			for (const c of mine) if (c.unitId !== CASH_SHARE) expect(x.w.get(c.unitId)?.pays, 'плаща само който трябва').toBe(true);
			for (const [unit, { w, pays }] of x.w) if (pays) expect(Math.abs((mine.find((c) => c.unitId === unit)?.amount ?? 0) - (e.amount * w) / x.sum), 'делът е до цент от точния').toBeLessThan(1);
		}
		for (const u of book.units) {
			let b = u.opening;
			for (const p of book.payments) if (p.unitId === u.id && !p.reversed) b += p.amount;
			for (const c of charges) if (c.unitId === u.id) b -= c.amount;
			for (const o of book.ownerChanges) if (o.unitId === u.id && o.mode === 'reset') b -= o.balance;
			expect(byUnit.get(u.id)!.balance, 'личната сметка').toBe(b);
		}
		let end: number | null = null;
		for (const m of months) {
			const r = monthReport(book, m);
			expect(r.cash.start + r.incomeTotal - r.expenseTotal + r.cash.notPaid - r.cash.earlier, `отчетът за ${m} се връзва`).toBe(r.cash.end);
			if (end !== null) expect(r.cash.start, `${m} започва оттам, където свършва предишният`).toBe(end);
			end = r.cash.end;
		}
		for (const y of tableYears(book, NOW))
			for (const r of unitTable(book, y, NOW).rows) {
				expect(r.opening - r.charged + r.paid + r.moved, 'годишната таблица се връзва').toBe(r.closing);
				if (y === 2026) expect(r.closing, 'и е колкото личната сметка').toBe(byUnit.get(r.unitId)!.balance);
			}
		expect(replay(JSON.parse(JSON.stringify(history))), 'записаната история дава същата книга').toEqual(JSON.parse(JSON.stringify(book)));
	}
	for (let k = 0; k < 90; k++) {
		acts[pick(often)]();
		if (k % 15 === 14) verify();
	}
	// Каквото програмата сама е записала, проверката на архива не го подозира (RG-148).
	expect(audit(history).filter((x) => !x.includes('поправен от Администратора')), `архивът на сграда ${seed}`).toEqual([]);
	return history.length;
}

describe('симулация на измислени сгради', () => {
	it('всяка сума се връзва след всякаква работа', () => {
		let done = 0;
		for (let seed = 1; seed <= 60; seed++) done += simulate(seed);
		expect(done).toBeGreaterThan(5000);
	}, 60_000);
});

describe('изключена настройка (RG-110)', () => {
	it('остава изключена и след запис', () => {
		const init: Op = { t: 'init', settings: { name: 'Х', address: 'ул. Примерна 1', startMonth: '2026-01', openingCash: 0, fund: { method: 'off', amount: 0 }, minWage: {}, showDebts: true, annual: { occupied: 1, empty: 1, dueMonth: 6 } } };
		const off = JSON.parse(JSON.stringify(portable({ t: 'settings', settings: { showDebts: undefined, annual: undefined, address: undefined, name: 'У' } }))) as Op;
		const s = apply(apply(null, init), off).settings;
		expect([s.showDebts, s.annual, s.address, s.name]).toEqual([undefined, undefined, undefined, 'У']);
		expect(check(apply(null, init), off, '2026-12-24')).toBeNull();
	});
});
