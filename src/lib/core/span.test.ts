/** Сметка, платена предварително, и сметка за няколко месеца (RG-169). */
import { describe, expect, it } from 'vitest';
import { dropOps, fixBill, spreadBill, unlock } from './fix.ts';
import { accounts, billTotal, cashOnHand, cashOwners, chargesAhead, chargesForMonth, chargesNow, partsOf, wholeBills } from './ledger.ts';
import { apply, beforeStart, check, type Op } from './ops.ts';
import { billName, monthReport } from './report.ts';
import { newUnit } from './setup.ts';
import type { Book, Expense } from './types.ts';

const noon = (d: string) => new Date(`${d}T12:00:00`);
const BILL = { categoryId: 'tok', scope: { level: 'all' as const }, paid: { from: 'cash' as const } };

/** Четири имота, 100 € в касата, начало януари 2027. */
function kit() {
	let b: Book | null = null;
	const run = (op: Op, today?: string) => {
		const e = check(b, op, today);
		if (!e) b = apply(b, op);
		return e;
	};
	run({ t: 'init', settings: { name: 'Т', startMonth: '2027-01', openingCash: 10_000, fund: { method: 'off', amount: 0 }, minWage: {} } });
	run({ t: 'put', c: 'buildings', r: { id: 'b', name: 'Б' } });
	run({ t: 'put', c: 'entrances', r: { id: 'e', buildingId: 'b', name: 'А' } });
	run({ t: 'put', c: 'categories', r: { id: 'tok', name: 'Поддръжка на асансьора', method: 'equal' } });
	for (let u = 1; u <= 4; u++) run({ t: 'put', c: 'units', r: { ...newUnit('e', String(u), u), id: `u${u}`, opening: 2500 } });
	const add = (total: number, from: string, to: string, x: Partial<Expense>, today: string) => {
		const parts = spreadBill({ ...BILL, ...x }, total, from, to);
		if (typeof parts === 'string') return parts;
		for (const r of parts) {
			const e = run({ t: 'put', c: 'expenses', r }, today);
			if (e) return e;
		}
		return null;
	};
	const all = (ops: Op[] | string, today: string) => (typeof ops === 'string' ? ops : ops.map((op) => run(op, today)).find(Boolean) ?? null);
	const balance = (today: string) => accounts(b!, chargesNow(b!, noon(today)), noon(today)).get('u1')!.balance;
	const whose = (today: string) => cashOwners(b!, accounts(b!, chargesNow(b!, noon(today)), noon(today)), today.slice(0, 7));
	return { run, add, all, balance, whose, get b() { return b!; } };
}

describe('платена предварително', () => {
	it('парите излизат от касата веднага, а дяловете идват в месеца, за който е', () => {
		const k = kit();
		expect(k.add(4000, '2027-02', '2027-02', { paidOn: '2027-01-10' }, '2027-01-10')).toBeNull();
		expect([cashOnHand(k.b), k.balance('2027-01-10')]).toEqual([6000, 2500]);
		expect(k.whose('2027-01-10')).toMatchObject({ ahead: 10_000, prepaid: 4000, common: 0 });
		expect(chargesAhead(k.b, noon('2027-01-10')).filter((c) => c.unitId === 'u1').map((c) => [c.month, c.amount]), 'предстои').toEqual([['2027-02', 1000]]);
		expect(chargesAhead(k.b, noon('2027-02-01'))).toEqual([]);
		expect(k.balance('2027-02-01')).toBe(1500);
		expect(k.whose('2027-02-01')).toMatchObject({ ahead: 6000, prepaid: 0, common: 0 });
	});
	it('може и преди началото: на 31 декември за януари', () => {
		const k = kit();
		expect(k.add(4000, '2027-01', '2027-01', { paidOn: '2026-12-31' }, '2026-12-31')).toBeNull();
		expect([cashOnHand(k.b), k.balance('2026-12-31'), k.balance('2027-01-01')]).toEqual([6000, 2500, 1500]);
		const r = monthReport(k.b, '2027-01');
		expect([r.cash.start, r.expenseTotal, r.cash.notPaid, r.cash.end]).toEqual([6000, 4000, 4000, 6000]);
	});
	it('за бъдещ месец се казва кога е платена, а далечен месец е грешка', () => {
		const k = kit();
		expect(k.add(4000, '2027-02', '2027-02', {}, '2027-01-10')).toContain('още не е започнал');
		expect(k.add(4000, '2036-02', '2036-02', { paidOn: '2027-01-10' }, '2027-01-10')).toContain('твърде напред');
		expect(k.add(4000, '2027-02', '2027-02', { paidOn: '2027-01-11' }, '2027-01-10')).toContain('бъдещето');
	});
	it('още неплатена за следващ месец чака, без да мести касата и общите пари', () => {
		const k = kit();
		expect(k.add(4000, '2027-02', '2027-02', { unpaid: true }, '2027-01-10')).toBeNull();
		expect(k.whose('2027-01-10')).toMatchObject({ waiting: 0, prepaid: 0, common: 0 });
		expect(k.whose('2027-02-10')).toMatchObject({ ahead: 6000, waiting: 4000, common: 0 });
	});
});

describe('за няколко месеца', () => {
	it('дели се по равно, до цент, и всеки месец носи своята част', () => {
		const k = kit();
		expect(k.add(10_000, '2027-01', '2027-03', { paidOn: '2027-01-05' }, '2027-01-05')).toBeNull();
		expect(k.b.expenses.map((e) => [e.month, e.amount])).toEqual([['2027-01', 3334], ['2027-02', 3333], ['2027-03', 3333]]);
		expect([cashOnHand(k.b), wholeBills(k.b.expenses).length, billTotal(k.b.expenses[1])]).toEqual([0, 1, 10_000]);
		expect(k.whose('2027-01-05')).toMatchObject({ prepaid: 6666, common: 0 });
		expect(chargesForMonth(k.b, '2027-02').reduce((t, c) => t + c.amount, 0)).toBe(3333);
		expect(billName(k.b, k.b.expenses[0]).replace(/\s/g, ' ')).toBe('Поддръжка на асансьора — част от 100,00 € за януари–март 2027 г.');
		const [jan, feb] = ['2027-01', '2027-02'].map((m) => monthReport(k.b, m));
		expect([jan.expenseTotal, jan.cash.earlier, jan.cash.end]).toEqual([3334, 6666, 0]);
		expect([feb.expenseTotal, feb.cash.notPaid, feb.cash.end]).toEqual([3333, 3333, 0]);
	});
	it('поправя се цялата: сума, месеци, по-малко и повече', () => {
		const k = kit();
		k.add(9000, '2027-01', '2027-03', { paidOn: '2027-01-05' }, '2027-01-05');
		const id = k.b.expenses[0].id;
		const fix = (amount: number, from: string, to: string) => k.all(fixBill(k.b, { ...k.b.expenses.find((e) => e.id === id)!, amount }, from, to, 'грешка'), '2027-01-06');
		const now = () => partsOf(k.b, k.b.expenses.find((e) => e.id === id)!).map((e) => [e.month, e.amount]);
		expect(fix(9000, '2027-01', '2027-03')).toBe('Няма промяна.');
		expect(fix(8000, '2027-02', '2027-03')).toBeNull();
		expect(now()).toEqual([['2027-02', 4000], ['2027-03', 4000]]);
		expect(fix(8000, '2027-01', '2027-04')).toBeNull();
		expect(now()).toEqual([['2027-01', 2000], ['2027-02', 2000], ['2027-03', 2000], ['2027-04', 2000]]);
		expect(fix(5000, '2027-01', '2027-01')).toBeNull();
		expect([now(), k.b.expenses.length, k.b.expenses[0].span, cashOnHand(k.b)]).toEqual([[['2027-01', 5000]], 1, undefined, 5000]);
	});
	it('маха се цялата', () => {
		const k = kit();
		k.add(9000, '2027-01', '2027-03', { paidOn: '2027-01-05' }, '2027-01-05');
		expect(k.all(dropOps(k.b, 'expenses', k.b.expenses[1].id, 'два пъти', ''), '2027-01-06')).toBeNull();
		expect([k.b.expenses.length, cashOnHand(k.b)]).toEqual([0, 10_000]);
	});
	it('приключен месец я пази, а Администраторът я поправя и там', () => {
		const k = kit();
		k.add(9000, '2027-01', '2027-03', { paidOn: '2027-01-05' }, '2027-01-05');
		k.run({ t: 'close', month: '2027-01', at: '2027-01-31T12:00:00', charges: chargesForMonth(k.b, '2027-01') });
		const ops = () => fixBill(k.b, { ...k.b.expenses[0], amount: 6000 }, '2027-01', '2027-03', 'грешка', true) as Op[];
		expect(k.all(ops(), '2027-02-02')).toContain('приключен');
		expect(k.all(unlock(k.b, ops().map((op) => ({ op, text: '' })), '2027-02-02T12:00:00', '2027-02-02').map((x) => x.op), '2027-02-02')).toBeNull();
		expect([k.b.closures[0].charges.reduce((t, c) => t + c.amount, 0), cashOnHand(k.b)]).toEqual([2000, 4000]);
	});
	it('грешни месеци и сума', () => {
		expect(spreadBill(BILL, 1000, '2027-03', '2027-01')).toContain('преди първия');
		expect(spreadBill(BILL, 1000, '2027-01', '2029-01')).toContain('най-много');
		expect(spreadBill(BILL, 2, '2027-01', '2027-03')).toContain('твърде малка');
		expect(spreadBill(BILL, 1000, '', '2027-03')).toContain('Изберете');
	});
});

describe('пари малко преди началото (RG-172)', () => {
	const pay = (date: string, id = 'p1'): Op => ({ t: 'put', c: 'payments', r: { id, unitId: 'u1', date, amount: 7000, method: 'cash', receipt: 1, forYear: 2027 } });
	it('плащане на 31 декември влиза в книга от януари', () => {
		const k = kit();
		expect(k.run(pay('2026-12-31'), '2026-12-31')).toBeNull();
		expect([cashOnHand(k.b), k.balance('2026-12-31')]).toEqual([17_000, 9500]);
		const r = monthReport(k.b, '2027-01');
		expect([r.cash.start, r.incomeTotal, r.cash.end]).toEqual([17_000, 0, 17_000]);
	});
	it('много по-ранно не влиза: то вече е в началните суми', () => {
		const k = kit();
		expect(k.run(pay('2026-09-30'), '2026-12-31')).toContain('преди началото');
		expect(k.run({ t: 'put', c: 'expenses', r: { ...BILL, id: 'x', month: '2027-01', amount: 100, paidOn: '2026-09-30' } }, '2026-12-31')).toContain('преди началото');
	});
	it('заключва се с първия месец, а Администраторът го поправя', () => {
		const k = kit();
		k.run(pay('2026-12-31'), '2026-12-31');
		k.add(4000, '2027-02', '2027-02', { paidOn: '2026-12-31' }, '2026-12-31');
		k.run({ t: 'close', month: '2027-01', at: '2027-01-31T12:00:00', charges: [] });
		const back: Op = { t: 'reverse', id: 'p1', reason: 'грешка', at: '2027-02-02T12:00:00' };
		expect(k.run(back)).toContain('приключен');
		expect(k.run(pay('2026-12-30', 'p2'))).toContain('приключен');
		expect(k.run({ t: 'put', c: 'expenses', r: { ...k.b.expenses[0], amount: 10 } })).toContain('приключен');
		expect(k.all(unlock(k.b, [{ op: back, text: '' }], '2027-02-02T12:00:00', '2027-02-02').map((x) => x.op), '2027-02-02')).toBeNull();
		expect([cashOnHand(k.b), k.b.closures.length]).toEqual([6000, 1]);
	});
	it('от файл не влиза: там би се броило два пъти', () => {
		const k = kit();
		expect(beforeStart(k.b, pay('2026-12-31'))).toContain('преди началото');
		expect(beforeStart(k.b, pay('2027-01-01'))).toBeNull();
	});
});
