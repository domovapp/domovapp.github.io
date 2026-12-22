/** Таблица за годината, поправки в нея и технически лог (RG-54…RG-56). */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { importBook } from '../import/importer.ts';
import { readXlsx } from '../import/xlsx.ts';
import { demoBook } from '../sample/demo.ts';
import { dropOps, fixOps, NO_REASON, unlock } from './fix.ts';
import { explain } from './log.ts';
import { accounts, allCharges, cashOnHand, cashShare, chargesNow } from './ledger.ts';
import { apply, check, type Op } from './ops.ts';
import { monthReport, statements } from './report.ts';
import { newUnit } from './setup.ts';
import { summaryTable, tableMonths, tableYears, unitTable } from './table.ts';
import type { Book, Expense, Payment } from './types.ts';

const example = importBook(readXlsx(new Uint8Array(readFileSync('static/shablon/domovapp-primer-popalnen.xlsx'))), '2026-12-22').book!;
const sum = (l: number[]) => l.reduce((a, b) => a + b, 0);

function run(book: Book, ops: Op[], today?: string): Book {
	for (const op of ops) {
		expect(check(book, op, today)).toBeNull();
		book = apply(book, op);
	}
	return book;
}

/** Две години, приход, неплатена сметка, платена по-късно, продажба и освободен имот от касата. */
function two(): Book {
	let b = apply(null, { t: 'init', settings: { name: 'Т', startMonth: '2026-11', openingCash: 10_000, fund: { method: 'fixed', amount: 100 }, minWage: {}, shares: { exempt: 'cash', excluded: 'cash' } } });
	const e = (id: string, month: string, amount: number, x: Partial<Expense> = {}): Op => ({ t: 'put', c: 'expenses', r: { id, month, categoryId: 'tok', amount, scope: { level: 'all' }, paid: { from: 'cash' }, ...x } });
	const p = (id: string, unitId: string, amount: number, date: string): Op => ({ t: 'put', c: 'payments', r: { id, unitId, amount, date, method: 'cash', receipt: Number(id.slice(1)) } });
	b = run(b, [
		{ t: 'put', c: 'buildings', r: { id: 'b', name: 'Б' } },
		{ t: 'put', c: 'entrances', r: { id: 'e', buildingId: 'b', name: 'А' } },
		{ t: 'put', c: 'categories', r: { id: 'tok', name: 'Ток', method: 'equal' } },
		{ t: 'put', c: 'categories', r: { id: 'rem', name: 'Ремонти', method: 'equal' } },
		{ t: 'put', c: 'units', r: { ...newUnit('e', '1', 1), id: 'u1', opening: 500 } },
		{ t: 'put', c: 'units', r: { ...newUnit('e', '2', 1), id: 'u2', opening: -200 } },
		{ t: 'put', c: 'units', r: { ...newUnit('e', '3', 1), id: 'u3', opening: 0, exempt: { reason: 'Домоуправител' } } },
		e('x1', '2026-11', 1000),
		e('x2', '2026-12', 901, { paidOn: '2027-01-04' }),
		e('x3', '2027-01', 300),
		e('x4', '2027-02', 600, { unpaid: true }),
		e('x5', '2027-02', 150, { categoryId: 'rem', paid: { from: 'fund' } }),
		p('p1', 'u1', 2000, '2026-12-28'),
		p('p2', 'u2', 1500, '2027-01-10'),
		{ t: 'put', c: 'incomes', r: { id: 'i1', kind: 'rent', amount: 700, date: '2027-02-01' } },
		{ t: 'put', c: 'ownerChanges', r: { id: 'o1', unitId: 'u1', date: '2027-02-10', mode: 'reset', balance: 900, settled: { date: '2027-02-11' } } }
	]);
	return b;
}
const feb = new Date('2027-02-20T12:00:00');

describe('приходи и разходи за годината (RG-54)', () => {
	const cases: Array<[string, Book, Date]> = [['две години', two(), feb], ['демо', demoBook, new Date('2026-12-28T12:00:00')], ['примерът', example, new Date('2027-01-05T12:00:00')]];
	it.each(cases)('%s: касата се връзва за всеки месец и за годината', (_, b, today) => {
		let last: number | null = null;
		for (const year of [...tableYears(b, today)].reverse()) {
			const t = summaryTable(b, year, today);
			for (const at of [...t.months.keys(), -1]) {
				const v = (r: { values: number[]; total: number }) => (at < 0 ? r.total : r.values[at]);
				expect(v(t.start) + v(t.incomeTotal) - v(t.expenseTotal) + v(t.notPaid) - v(t.earlier)).toBe(v(t.end));
				expect(sum(t.income.map(v))).toBe(v(t.incomeTotal));
				expect(sum(t.expenses.map(v))).toBe(v(t.expenseTotal));
			}
			if (last !== null) expect(t.start.total).toBe(last);
			last = t.end.total;
			t.months.forEach((m, i) => expect(monthReport(b, m).cash.end).toBe(t.end.values[i]));
		}
		expect(last).toBe(cashOnHand(b));
	});
	it('показва само месеците на воденето и само редовете със суми', () => {
		const b = two();
		expect(tableYears(b, feb)).toEqual([2027, 2026]);
		expect(tableMonths(b, 2026, feb)).toEqual(['2026-11', '2026-12']);
		const t = summaryTable(b, 2027, feb);
		expect(t.months).toEqual(['2027-01', '2027-02']);
		expect(t.income.map((r) => r.label)).toEqual(['Вноски от имотите', 'Наем от общи части']);
		expect(t.expenses.map((r) => [r.label, r.total])).toEqual([['Ток', 900], ['Ремонти', 150], ['Върнати на бивши собственици', 900]]);
		expect([t.notPaid.total, t.earlier.total]).toEqual([600, 901]);
	});
	it('преди началото няма месеци', () => expect(tableMonths({ ...two(), settings: { ...two().settings, startMonth: '2027-03' }, expenses: [], payments: [], incomes: [], ownerChanges: [] }, 2027, feb)).toEqual(['2027-03']));
});

describe('имотите за годината (RG-54)', () => {
	const cases: Array<[string, Book, Date]> = [['две години', two(), feb], ['демо', demoBook, new Date('2026-12-28T12:00:00')], ['примерът', example, new Date('2027-01-05T12:00:00')]];
	it.each(cases)('%s: редът се връзва, годините се продължават и краят е личната сметка', (_, b, today) => {
		const now = accounts(b, chargesNow(b, today), today);
		const years = tableYears(b, today);
		let prev: Map<string, number> | null = null;
		for (const y of [...years].reverse()) {
			const t = unitTable(b, y, today);
			for (const r of t.rows) {
				expect(sum(r.values)).toBe(r.charged);
				expect(r.opening - r.charged + r.paid + r.moved).toBe(r.closing);
				expect(r.opening).toBe(prev ? prev.get(r.unitId) : b.units.find((u) => u.id === r.unitId)!.opening);
			}
			prev = new Map(t.rows.map((r) => [r.unitId, r.closing]));
		}
		for (const [id, v] of prev!) expect(v).toBe(now.get(id)!.balance);
		for (const r of unitTable(b, years[0], today).rows) expect(r.status).toBe(now.get(r.unitId)!.status);
	});
	it('краят на минала година е като в извлечението за декември', () => {
		const b = two();
		const t = unitTable(b, 2026, feb);
		const dec = new Map(statements(b, '2026-12').map((s) => [s.units[0].id, s.closing]));
		for (const r of t.rows) expect(r.closing).toBe(dec.get(r.unitId));
	});
	it('дяловете и поетото от касата дават сметките, делени между имотите', () => {
		const b = two();
		const t = unitTable(b, 2026, feb);
		expect(sum(t.cash)).toBe(cashShare(allCharges(b, '2026-12')));
		expect(sum(t.rows.map((r) => r.charged)) + sum(t.cash)).toBe(1000 + 901 + 4 * 100);
	});
});

describe('поправки в таблицата (RG-55)', () => {
	const at = '2027-02-20T12:00:00';
	const ops = (r: Op[] | string) => (typeof r === 'string' ? expect.fail(r) : r) as Op[];
	it('без причина и без промяна не става', () => {
		const b = two();
		const x = b.expenses[0];
		expect(fixOps(b, 'expenses', { ...x, amount: 5 }, ' ', at)).toBe('Нужна е причина.');
		expect(fixOps(b, 'expenses', { ...x, note: undefined }, 'проба', at)).toBe('Няма промяна.');
		expect(dropOps(b, 'expenses', x.id, '', at)).toBe('Нужна е причина.');
		expect(dropOps(b, 'expenses', 'няма', 'проба', at)).toBe('Записът не съществува.');
	});
	it('Администраторът може и без причина, но следата остава', () => {
		const b = two();
		const p = b.payments[1];
		const n = run(b, ops(fixOps(b, 'payments', { ...p, amount: 1400 }, '', at, true)), '2027-02-20');
		expect(n.payments.find((x) => x.id === p.id)!.reversed?.reason).toBe(NO_REASON);
		run(b, ops(dropOps(b, 'incomes', 'i1', '', at, true)));
	});
	it('сметка: сумата се сменя и дяловете също', () => {
		const b = two();
		const n = run(b, ops(fixOps(b, 'expenses', { ...b.expenses.find((x) => x.id === 'x3')!, amount: 600 }, 'грешна сума', at)), '2027-02-20');
		expect(n.expenses).toHaveLength(b.expenses.length);
		expect(unitTable(n, 2027, feb).rows[0].values[0]).toBe(200 + 100);
	});
	it('плащане: старото е сторнирано, новото е с нова разписка, касата се променя с разликата', () => {
		const b = two();
		const p = b.payments[1];
		const n = run(b, ops(fixOps(b, 'payments', { ...p, amount: 1400, unitId: 'u1' }, 'друг имот', at)), '2027-02-20');
		expect(n.payments.find((x) => x.id === p.id)!.reversed?.reason).toBe('друг имот');
		const fresh = n.payments.at(-1) as Payment;
		expect([fresh.receipt, fresh.unitId, fresh.amount, fresh.reversed, fresh.date]).toEqual([3, 'u1', 1400, undefined, p.date]);
		expect(cashOnHand(n)).toBe(cashOnHand(b) - 100);
	});
	it('приход: старият се изтрива с причина, новият го замества', () => {
		const b = two();
		const n = run(b, ops(fixOps(b, 'incomes', { ...b.incomes[0], amount: 800 }, 'грешна сума', at)), '2027-02-20');
		expect(n.incomes.map((i) => i.amount)).toEqual([800]);
		expect(run(b, ops(dropOps(b, 'incomes', 'i1', 'двойно', at))).incomes).toEqual([]);
	});
	it('приключен месец не се пипа, преди да се отвори', () => {
		let b = two();
		b = run(b, [{ t: 'close', month: '2026-11', at: '2027-02-20T12:00:00', charges: allCharges(b, '2026-11') }]);
		const [op] = ops(fixOps(b, 'expenses', { ...b.expenses[0], amount: 5 }, 'проба', at));
		expect(check(b, op)).toContain('приключен');
	});
});

describe('Администраторът и приключените месеци (RG-55)', () => {
	const at = '2027-02-20T12:00:00';
	/** Ноември и декември са приключени; дял на u1 за ноември е замразен с различна сума. */
	function shut(): Book {
		let b = two();
		for (const month of ['2026-11', '2026-12']) {
			const charges = allCharges(b, month).filter((c) => c.month === month).map((c) => (month === '2026-12' && c.unitId === 'u1' && c.source === 'expense' ? { ...c, amount: c.amount + 7 } : c));
			b = run(b, [{ t: 'close', month, at: '2027-01-15T12:00:00', charges }]);
		}
		return b;
	}
	const go = (b: Book, ops: Op[] | string) => unlock(b, (ops as Op[]).map((op) => ({ op, text: '' })), at, '2027-02-20').map((x) => x.op);

	it('сметка в приключен месец: сменят се само нейните дялове', () => {
		const b = shut();
		const ops = go(b, fixOps(b, 'expenses', { ...b.expenses[0], amount: 1300 }, '', at, true));
		expect(ops.map((o) => o.t)).toEqual(['reopen', 'reopen', 'put', 'close', 'close']);
		const n = run(b, ops, '2027-02-20');
		expect(n.closures.map((c) => [c.month, c.at])).toEqual(b.closures.map((c) => [c.month, c.at]));
		expect(n.closures[1].charges).toEqual(b.closures[1].charges);
		const share = (x: Book) => x.closures[0].charges.filter((c) => c.source === 'expense').reduce((s, c) => s + c.amount, 0);
		expect([share(b), share(n)]).toEqual([1000, 1300]);
		expect(unitTable(n, 2026, feb).rows[0].charged - unitTable(b, 2026, feb).rows[0].charged).toBe(100);
	});
	it('отваря само колкото трябва', () => {
		const b = shut();
		const ops = go(b, fixOps(b, 'payments', { ...b.payments[0], amount: 2100 }, '', at, true));
		expect(ops.map((o) => o.t)).toEqual(['reopen', 'reverse', 'put', 'close']);
		expect(run(b, ops, '2027-02-20').closures.map((c) => c.charges)).toEqual(b.closures.map((c) => c.charges));
	});
	it('пренесеното от началото също се поправя', () => {
		const b = shut();
		const n = run(b, go(b, [{ t: 'put', c: 'units', r: { ...b.units[1], opening: -300 } }]), '2027-02-20');
		expect(n.units[1].opening).toBe(-300);
		expect(n.closures).toHaveLength(2);
	});
	it('без пречка или с друга грешка нищо не се отваря', () => {
		const b = shut();
		const jan = b.expenses.find((x) => x.id === 'x3')!;
		expect(go(b, [{ t: 'put', c: 'expenses', r: { ...jan, amount: 5 } }])).toHaveLength(1);
		const bad = go(b, [{ t: 'put', c: 'expenses', r: { ...b.expenses[0], amount: 0 } }]);
		expect(bad).toHaveLength(1);
		expect(check(b, bad[0])).toBeTruthy();
	});
});

describe('технически лог (RG-56)', () => {
	it('всяка промяна казва старата и новата стойност', () => {
		const steps: Op[] = [
			{ t: 'init', settings: { name: 'Т', startMonth: '2027-01', openingCash: 0, fund: { method: 'off', amount: 0 }, minWage: {} } },
			{ t: 'put', c: 'categories', r: { id: 'tok', name: 'Ток', method: 'equal' } },
			{ t: 'put', c: 'expenses', r: { id: 'x', month: '2027-01', categoryId: 'tok', amount: 300, scope: { level: 'all' }, paid: { from: 'cash' } } },
			{ t: 'put', c: 'expenses', r: { id: 'x', month: '2027-01', categoryId: 'tok', amount: 600, scope: { level: 'all' }, paid: { from: 'cash' } } },
			{ t: 'settings', settings: { openingCash: 50 } },
			{ t: 'del', c: 'expenses', id: 'x', reason: 'проба' },
			{ t: 'close', month: '2027-01', at: '2027-02-01T00:00:00', charges: [] }
		];
		const log = explain(steps.map((op, i) => ({ n: i + 1, at: `2027-01-0${i + 1}T10:00:00Z`, text: `т${i}`, op, ...(i === 3 ? { by: 'admin' as const } : {}) })));
		expect(log).toHaveLength(steps.length);
		expect(log[3]).toMatchObject({ n: 4, by: 'admin', what: 'put expenses x', changes: ['amount: 300 → 600'] });
		expect(log[4].changes).toEqual(['openingCash: 0 → 50']);
		expect(log[5].what).toBe('del expenses x');
		expect(log[5].changes).toContain('amount: 600 → —');
		expect(log[6]).toMatchObject({ what: 'close 2027-01', changes: ['charges: 0'] });
	});
});
