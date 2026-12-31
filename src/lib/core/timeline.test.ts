import { describe, expect, it } from 'vitest';
import { accounts, allCharges, annualStatus, cashOnHand, chargesForMonth, fundCharges, fundState, unpaidExpenses } from './ledger.ts';
import { apply, check, replay, type Op } from './ops.ts';
import { newUnit, toEntries } from './setup.ts';
import { changeCategory, changeFund, changeUnit, diff, unitAt, UNIT_STATE } from './timeline.ts';
import type { Book, Expense, Settings } from './types.ts';

function kit(st: Partial<Settings> = {}) {
	let b: Book | null = null;
	const ops: Op[] = [];
	const run = (op: Op, today?: string) => {
		const e = check(b, op, today);
		if (!e) {
			b = apply(b, op);
			ops.push(op);
		}
		return e;
	};
	run({ t: 'init', settings: { name: 'Т', startMonth: '2027-01', openingCash: 10000, fund: { method: 'off', amount: 0 }, minWage: {}, ...st } });
	run({ t: 'put', c: 'buildings', r: { id: 'b', name: 'Б' } });
	run({ t: 'put', c: 'entrances', r: { id: 'e', buildingId: 'b', name: 'А' } });
	run({ t: 'put', c: 'categories', r: { id: 'c', name: 'Почистване', method: 'perResident' } });
	for (const n of ['1', '2', '3']) run({ t: 'put', c: 'units', r: { ...newUnit('e', n, Number(n)), id: `u${n}` } });
	const exp = (id: string, month: string, x: Partial<Expense> = {}, today?: string) => run({ t: 'put', c: 'expenses', r: { id, month, categoryId: 'c', amount: 3000, scope: { level: 'all' }, paid: { from: 'cash' }, ...x } }, today);
	const close = (month: string) => run({ t: 'close', month, at: '2027-12-31T12:00:00', charges: chargesForMonth(b!, month) });
	return { run, exp, close, ops, get b() { return b!; }, set unit(u: ReturnType<typeof newUnit>) { run({ t: 'put', c: 'units', r: u }); } };
}
const shares = (b: Book, m: string) => chargesForMonth(b, m).map((c) => c.amount);

describe('промяна „от кой месец“ (RG-39)', () => {
	it('старите месеци не се променят, дори да не са приключени', () => {
		const k = kit();
		for (const m of ['2027-01', '2027-02', '2027-03']) k.exp('x' + m, m);
		k.unit = changeUnit(k.b.units[0], { residents: 4 }, '2027-03', '2027-01');
		expect(shares(k.b, '2027-01')).toEqual([1000, 1000, 1000]);
		expect(shares(k.b, '2027-02')).toEqual([1000, 1000, 1000]);
		expect(shares(k.b, '2027-03')).toEqual([2000, 500, 500]);
		expect(replay(toEntries(k.ops.map((op) => ({ op, text: '' }))))).toEqual(k.b);
	});
	it('освобождаване от–до: и началото, и краят важат; после се маха само', () => {
		const k = kit();
		for (const m of ['2027-01', '2027-02', '2027-03', '2027-04']) k.exp('x' + m, m);
		let u = changeUnit(k.b.units[0], { exempt: { reason: 'Домоуправител' } }, '2027-02', '2027-01');
		u = changeUnit(u, { exempt: undefined }, '2027-04', '2027-01');
		k.unit = u;
		expect(['2027-01', '2027-02', '2027-03', '2027-04'].map((m) => shares(k.b, m).length)).toEqual([3, 2, 2, 3]);
		const at = (d: string) => accounts(k.b, [], new Date(d)).get('u1')!.status;
		expect([at('2027-01-15'), at('2027-03-15'), at('2027-04-15')]).toEqual(['paid', 'exempt', 'paid']);
	});
	it('празна стойност от миналото не се смесва със сегашната, и след запис във файл', () => {
		const u = changeUnit({ ...newUnit('e', '1', 1), id: 'u' }, { exempt: { reason: 'х' }, excludedFrom: ['c'] }, '2027-03', '2027-01');
		const back = JSON.parse(JSON.stringify(u));
		expect(unitAt(back, '2027-02').exempt).toBeUndefined();
		expect(unitAt(back, '2027-02').excludedFrom).toBeUndefined();
		expect(unitAt(back, '2027-03').exempt).toEqual({ reason: 'х' });
	});
	it('промяна по-рано пази вече въведените по-късни промени на други полета', () => {
		let u = changeUnit({ ...newUnit('e', '1', 1), id: 'u', exempt: { reason: 'х' } }, { exempt: undefined }, '2027-06', '2027-01');
		u = changeUnit(u, { residents: 3 }, '2027-03', '2027-01');
		const at = (m: string) => [unitAt(u, m).residents, !!unitAt(u, m).exempt];
		expect([at('2027-02'), at('2027-03'), at('2027-05'), at('2027-06')]).toEqual([[1, true], [3, true], [3, true], [3, false]]);
	});
	it('от началото — все едно винаги е било така; връщане на старото маха отсечката', () => {
		const base = { ...newUnit('e', '1', 1), id: 'u' };
		const u = changeUnit(base, { residents: 4 }, '2027-03', '2027-01');
		expect(changeUnit(u, { residents: 4 }, '2027-01', '2027-01').past).toBeUndefined();
		expect(changeUnit(u, { residents: 1 }, '2027-03', '2027-01').past).toBeUndefined();
		expect(diff(base, u, UNIT_STATE)).toEqual({ residents: 4 });
	});
	it('промяна само между два месеца: две освобождавания в обратен ред', () => {
		let u = { ...newUnit('e', '1', 1), id: 'u' };
		u = changeUnit(u, { exempt: { reason: 'б' } }, '2027-06', '2027-01', '2027-08');
		u = changeUnit(u, { exempt: { reason: 'а' } }, '2027-01', '2027-01', '2027-03');
		u = changeUnit(u, (v) => ({ excludedFrom: [...(v.excludedFrom ?? []), 'c'] }), '2027-02', '2027-01', '2027-06');
		const at = (m: string) => `${unitAt(u, m).exempt?.reason ?? '-'}${unitAt(u, m).excludedFrom?.length ?? 0}`;
		expect(['01', '02', '03', '04', '06', '07', '08', '09'].map((m) => at(`2027-${m}`))).toEqual(['а0', 'а1', 'а1', '-1', 'б1', 'б0', 'б0', '-0']);
	});
	it('правило на категория и сума на фонда', () => {
		const k = kit({ fund: { method: 'fixed', amount: 500 } });
		k.exp('a', '2027-01');
		k.exp('b', '2027-02');
		k.run({ t: 'put', c: 'categories', r: changeCategory(k.b.categories[0], { exceptFloors: [1] }, '2027-02', '2027-01') });
		k.run({ t: 'settings', settings: { fund: changeFund(k.b.settings.fund, { amount: 800 }, '2027-02', '2027-01') } });
		const n = (m: string) => chargesForMonth(k.b, m).filter((c) => c.source === 'expense').length;
		expect([n('2027-01'), n('2027-02')]).toEqual([3, 2]);
		expect(['2027-01', '2027-02', '2027-05'].map((m) => fundCharges(k.b, m)[0].amount)).toEqual([500, 800, 800]);
		const off = changeFund(k.b.settings.fund, { method: 'off', amount: 0 }, '2027-03', '2027-01');
		k.run({ t: 'settings', settings: { fund: off } });
		expect(fundState(k.b, accounts(k.b, allCharges(k.b, '2027-04'))).charged).toBe(3 * 500 + 3 * 800);
	});
});

describe('дата на разхода и неплатени сметки (RG-40)', () => {
	it('неплатената се дели, но парите още са в касата', () => {
		const k = kit();
		expect(k.exp('x', '2027-01', { unpaid: true })).toBeNull();
		expect([cashOnHand(k.b), shares(k.b, '2027-01').length, unpaidExpenses(k.b).length]).toEqual([10000, 3, 1]);
		expect(k.close('2027-01')).toBeNull();
		const paid = { ...k.b.expenses[0], unpaid: undefined, paidOn: '2027-02-05' };
		expect(k.run({ t: 'put', c: 'expenses', r: { ...paid, amount: 1 } })).toContain('приключен');
		expect(k.run({ t: 'put', c: 'expenses', r: paid })).toBeNull();
		expect([cashOnHand(k.b), unpaidExpenses(k.b).length]).toEqual([7000, 0]);
		expect(k.run({ t: 'put', c: 'expenses', r: { ...paid, paidOn: undefined, unpaid: true } })).toBeNull();
		k.run({ t: 'put', c: 'expenses', r: paid });
		k.close('2027-02');
		expect(k.run({ t: 'put', c: 'expenses', r: { ...paid, paidOn: undefined, unpaid: true } })).toContain('приключен');
	});
	it('датата не може да е в бъдещето, много преди началото или в приключен месец', () => {
		const k = kit();
		expect(k.exp('x', '2027-01', { paidOn: '2027-02-01' }, '2027-01-20')).toContain('бъдещето');
		expect(k.exp('x', '2027-01', { paidOn: '2017-01-30' })).toContain('преди началото');
		k.close('2027-01');
		expect(k.exp('x', '2027-02', { paidOn: '2027-01-30' })).toContain('приключен');
		expect(k.exp('x', '2027-02', { paidOn: '2027-02-03' })).toBeNull();
		expect(k.exp('y', '2027-02', { paidOn: '2027-02-03', unpaid: true })).toContain('или платена');
	});
	it('неплатен ремонт още не е взет от фонда', () => {
		const k = kit({ fund: { method: 'fixed', amount: 500, opening: 5000 } });
		k.exp('x', '2027-01', { paid: { from: 'fund' }, unpaid: true });
		expect(fundState(k.b, accounts(k.b, allCharges(k.b, '2027-01'))).spent).toBe(0);
	});
});

it('годишна вноска „за година“ (RG-42)', () => {
	const k = kit({ startMonth: '2026-11', annual: { occupied: 7000, empty: 3500, dueMonth: 6 } });
	k.run({ t: 'put', c: 'payments', r: { id: 'p', unitId: 'u1', date: '2026-12-28', amount: 7000, method: 'cash', receipt: 1, forYear: 2027 } });
	expect(annualStatus(k.b, k.b.units[0], 2027, '2027-07-01').state).toBe('paid');
	expect(annualStatus(k.b, k.b.units[0], 2026, '2026-12-31').paid).toBe(0);
});
