/** Месечен отчет, извлечения, други приходи и чии са парите (RG-49…RG-53). */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { demoBook } from '../sample/demo.ts';
import { importBook } from '../import/importer.ts';
import { readXlsx } from '../import/xlsx.ts';
import { accounts, allCharges, cashOnHand, cashOwners, chargesForMonth, fundState } from './ledger.ts';
import { addMonths } from './months.ts';
import { apply, check, type Op } from './ops.ts';
import { groupOf, guessGroup, monthReport, snapshot, statements } from './report.ts';
import { newUnit } from './setup.ts';
import type { Book, Expense, Income, Payment, Settings } from './types.ts';

const example = importBook(readXlsx(new Uint8Array(readFileSync('static/shablon/domovapp-primer-popalnen.xlsx'))), '2026-12-22').book!;

function kit(st: Partial<Settings> = {}, n = 3) {
	let b: Book | null = null;
	let i = 0;
	const run = (op: Op, today?: string) => {
		const e = check(b, op, today);
		if (!e) b = apply(b, op);
		return e;
	};
	run({ t: 'init', settings: { name: 'Т', startMonth: '2027-01', openingCash: 10_000, fund: { method: 'off', amount: 0 }, minWage: {}, ...st } });
	run({ t: 'put', c: 'buildings', r: { id: 'b', name: 'Б' } });
	run({ t: 'put', c: 'entrances', r: { id: 'e', buildingId: 'b', name: 'А' } });
	for (const [id, name] of [['tok', 'Ток общи части'], ['rem', 'Ремонти'], ['dr', 'Други']]) run({ t: 'put', c: 'categories', r: { id, name, method: 'equal' } });
	for (let u = 1; u <= n; u++) run({ t: 'put', c: 'units', r: { ...newUnit('e', String(u), u), id: `u${u}`, opening: u === 1 ? 500 : 0 } });
	const exp = (month: string, amount: number, x: Partial<Expense> = {}) => run({ t: 'put', c: 'expenses', r: { id: `x${++i}`, month, categoryId: 'tok', amount, scope: { level: 'all' }, paid: { from: 'cash' }, ...x } });
	const pay = (unitId: string, amount: number, date: string, x: Partial<Payment> = {}) => run({ t: 'put', c: 'payments', r: { id: `p${++i}`, unitId, amount, date, method: 'cash', receipt: i, ...x } });
	const inc = (amount: number, date: string, x: Partial<Income> = {}) => run({ t: 'put', c: 'incomes', r: { id: `i${++i}`, kind: 'rent', amount, date, ...x } });
	return { run, exp, pay, inc, get b() { return b!; } };
}

/** Каквото и да има в книгата, тези равенства важат за всеки месец. */
function holds(b: Book, months: string[]) {
	for (const m of months) {
		const r = monthReport(b, m);
		expect(r.cash.start + r.incomeTotal - r.expenseTotal + r.cash.notPaid - r.cash.earlier, m).toBe(r.cash.end);
		expect(r.cash.start, m).toBe(cashOnHand(snapshot(b, addMonths(m, -1))));
		const all = statements(b, m);
		for (const s of all) expect(s.opening - s.charged + s.paid + s.moved, m).toBe(s.closing);
		expect(all.flatMap((s) => s.units)).toHaveLength(b.units.length);
	}
}
const whose = (b: Book, upTo: string) => {
	const a = accounts(b, allCharges(b, upTo));
	const w = cashOwners(b, a, upTo);
	expect(w.ahead - w.owes + w.fund + w.former + w.waiting - w.prepaid + w.common).toBe(cashOnHand(b));
	return w;
};

describe('разход, платен от фонда (RG-49)', () => {
	it('не се дели втори път между имотите', () => {
		const k = kit({ fund: { method: 'fixed', amount: 300 } });
		k.exp('2027-01', 900, { categoryId: 'rem', paid: { from: 'fund' } });
		k.exp('2027-01', 300);
		expect(chargesForMonth(k.b, '2027-01').filter((c) => c.source === 'expense').reduce((s, c) => s + c.amount, 0)).toBe(300);
		const a = accounts(k.b, allCharges(k.b, '2027-01'));
		expect([a.get('u2')!.charged, a.get('u2')!.fund]).toEqual([100, 300]);
		expect(fundState(k.b, a).spent).toBe(900);
	});
	it('след приключване неплатена сметка от касата не става от фонда', () => {
		const k = kit({ fund: { method: 'fixed', amount: 300 } });
		k.exp('2027-01', 900, { categoryId: 'rem', unpaid: true });
		k.run({ t: 'close', month: '2027-01', at: '2027-02-01T12:00:00', charges: chargesForMonth(k.b, '2027-01') });
		const e = k.b.expenses[0];
		const paid = (from: 'cash' | 'fund') => k.run({ t: 'put', c: 'expenses', r: { ...e, unpaid: undefined, paidOn: '2027-02-05', paid: { from } } });
		expect(paid('fund')).toContain('приключен');
		expect(paid('cash')).toBeNull();
	});
});

describe('други приходи (RG-51) и чии са парите (RG-52)', () => {
	it('влизат в касата или във фонда, но не в личните сметки', () => {
		const k = kit({ fund: { method: 'fixed', amount: 300 } });
		expect(k.inc(5000, '2027-01-10')).toBeNull();
		expect(k.inc(2000, '2027-01-11', { kind: 'donation', toFund: true })).toBeNull();
		const a = accounts(k.b, allCharges(k.b, '2027-01'));
		expect(cashOnHand(k.b)).toBe(17_000);
		expect([a.get('u1')!.balance, fundState(k.b, a).other]).toEqual([500 - 300, 2000]);
		expect(whose(k.b, '2027-01')).toEqual({ ahead: 200, owes: 600, fund: 900 + 2000, former: 0, waiting: 0, prepaid: 0, common: 10_000 - 500 + 5000 });
	});
	it('не се променя, трие се с причина, пази заключения месец', () => {
		const k = kit();
		k.inc(5000, '2027-01-10');
		const r = k.b.incomes[0];
		expect(k.run({ t: 'put', c: 'incomes', r: { ...r, amount: 1 } })).toContain('не се променя');
		expect(k.run({ t: 'del', c: 'incomes', id: r.id })).toContain('причина');
		expect(k.inc(5, '2027-01-10', { toFund: true })).toContain('Няма фонд');
		expect(k.run({ t: 'put', c: 'incomes', r: { ...r, id: 'z', date: '2027-02-10' } }, '2027-01-15')).toContain('бъдещето');
		k.run({ t: 'close', month: '2027-01', at: '2027-02-01T12:00:00', charges: [] });
		expect(k.run({ t: 'del', c: 'incomes', id: r.id, reason: 'грешка' })).toContain('приключен');
	});
	it('поетото от касата намалява точно общите пари', () => {
		const k = kit({ shares: { exempt: 'cash', excluded: 'others' } });
		k.run({ t: 'put', c: 'units', r: { ...k.b.units[2], exempt: { reason: 'Домоуправител' } } });
		k.exp('2027-01', 3000);
		expect(whose(k.b, '2027-01').common).toBe(9500 - 1000);
		k.exp('2027-01', 600, { unpaid: true });
		expect(whose(k.b, '2027-01')).toMatchObject({ waiting: 600, common: 9500 - 1200 });
	});
	it('сборът е касата и в демото, и в примера', () => {
		whose(demoBook, '2026-12');
		whose(example, '2026-12');
	});
});

describe('месечен отчет по образеца (RG-50)', () => {
	it('категориите намират реда си по името; изборът има предимство', () => {
		const g = ['Ток общи части', 'Ел. Асансьор', 'Ток асансьор', 'Подръжка на асансьор', 'Поддръжка на асансьора', 'Асансьор тех. преглед + СИМ карта', 'Почистване', 'Препарат за почистване', 'Ремонти', 'Други', 'Вода', '10 бр. крушки', 'Възнаграждение на Домоуправа', 'Банкови такси', 'Дезинсекция', 'Авариен ремонт', 'Ел. Вътрешни Гаражи'].map(guessGroup);
		expect(g).toEqual(['2.3', '2.3', '2.3', '2.2', '2.2', '2.2', '2.1', '2.1', '3.1', '5', '2.4', '2.7', '1.1', '4.4', '2.5', '3.2', '2.3']);
		expect(groupOf({ name: 'Ток', group: '5' })).toBe('5');
	});
	it('приходи, разходи и каса на един месец', () => {
		const k = kit();
		k.pay('u1', 2000, '2027-01-10');
		k.pay('u2', 1000, '2027-02-10');
		k.exp('2027-01', 700, { paidOn: '2027-01-20' });
		k.exp('2027-01', 300, { paidOn: '2027-02-03' });
		k.exp('2027-02', 500, { categoryId: 'dr', paidOn: '2027-01-30' });
		k.inc(400, '2027-01-15', { note: 'Антена' });
		const r = monthReport(k.b, '2027-01');
		expect([r.incomeTotal, r.expenseTotal]).toEqual([2400, 1000]);
		expect(r.income.filter((x) => x.amount).map((x) => [x.no, x.amount, x.lines[0].text])).toEqual([['I', 2000, 'Вноски от имотите'], ['III', 400, 'Антена']]);
		expect(r.expenses.find((x) => x.no === 'II')!.rows.find((x) => x.no === '3')!.amount).toBe(1000);
		expect(r.cash).toEqual({ start: 10_000, end: 10_000 + 2400 - 700 - 500, notPaid: 300, earlier: 500 });
		holds(k.b, ['2027-01', '2027-02']);
	});
	it('отделният фонд е на своя ред, а включеният само се споменава', () => {
		const sep = kit({ fund: { method: 'fixed', amount: 300, collect: 'separate' } });
		sep.pay('u1', 2000, '2027-01-10');
		sep.pay('u1', 300, '2027-01-10', { forFund: true });
		const a = monthReport(sep.b, '2027-01');
		expect([a.income[0].amount, a.income[1].amount, a.setAside, a.fund]).toEqual([2000, 300, 0, { start: 0, end: 300 }]);
		const inc = kit({ fund: { method: 'fixed', amount: 300 } });
		inc.pay('u1', 2000, '2027-01-10');
		const b = monthReport(inc.b, '2027-01');
		expect([b.income[0].amount, b.income[1].amount, b.income[1].note, b.setAside]).toEqual([2000, 0, 'fundIncluded', 900]);
	});
	it('уредена сметка на бивш собственик влиза в прихода или в разхода', () => {
		const k = kit();
		k.exp('2027-01', 3000);
		k.run({ t: 'put', c: 'ownerChanges', r: { id: 'o', unitId: 'u2', date: '2027-01-31', mode: 'reset', balance: -1000 } });
		k.run({ t: 'put', c: 'ownerChanges', r: { ...k.b.ownerChanges[0], settled: { date: '2027-02-10' } } });
		expect(monthReport(k.b, '2027-01').incomeTotal).toBe(0);
		expect(monthReport(k.b, '2027-02').income.at(-1)!.amount).toBe(1000);
		holds(k.b, ['2027-01', '2027-02', '2027-03']);
	});
	it('равенствата важат за демото и за примера', () => {
		holds(demoBook, ['2026-10', '2026-11', '2026-12']);
		holds(example, ['2026-10', '2026-11', '2026-12', '2027-01']);
	});
	it('отчетът за стар месец не се променя от по-късни записи', () => {
		const k = kit();
		k.pay('u1', 2000, '2027-01-10');
		k.exp('2027-01', 700, { unpaid: true });
		const was = monthReport(k.b, '2027-01');
		k.pay('u2', 1000, '2027-02-10');
		k.exp('2027-02', 900);
		k.run({ t: 'put', c: 'expenses', r: { ...k.b.expenses[0], unpaid: undefined, paidOn: '2027-02-12' } });
		expect(monthReport(k.b, '2027-01')).toEqual(was);
	});
});

describe('извлечение за имот (RG-53)', () => {
	it('всички сметки, делът, плащанията и сметката в края', () => {
		const k = kit();
		k.exp('2027-01', 3000);
		k.pay('u1', 2000, '2027-01-10');
		k.pay('u1', 100, '2027-02-10');
		const s = statements(k.b, '2027-01')[0];
		expect(s).toMatchObject({ opening: 500, charged: 1000, paid: 2000, moved: 0, closing: 1500 });
		expect(s.bills.map((b) => [b.name, b.total, b.shares.get('u1')])).toEqual([['Ток общи части', 3000, { amount: 1000, weight: 1, totalWeight: 3 }]]);
		expect(statements(k.b, '2027-02')[0]).toMatchObject({ opening: 1500, closing: 1600 });
	});
	it('имотите на един собственик са на едно извлечение, без чужди данни', () => {
		const s = statements(example, '2026-11');
		const g = s.find((x) => x.units.some((u) => u.number === 'Г1'))!;
		expect(g.units.map((u) => u.number)).toEqual(['5', 'Г1']);
		expect(g.payments.map((p) => p.amount)).toEqual([3500, 1200]);
		expect(g.bills.every((b) => [...b.shares.keys()].every((id) => g.units.some((u) => u.id === id)))).toBe(true);
	});
});
