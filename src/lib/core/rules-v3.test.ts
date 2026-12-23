/** Правилата от v0.3.1: RG-33…RG-37 и поправките след проверката от 22.12.2026. */
import { describe, expect, it } from 'vitest';
import { accounts, allCharges, annualStatus, cashOnHand, chargesForMonth, chargesNow, checks, fundCharges, fundState, ownerAccounts, splitForOwner, summarize } from './ledger.ts';
import { apply, check, replay, type Op } from './ops.ts';
import { lawful, newUnit, setupOps, toEntries } from './setup.ts';
import type { Book, Category, Expense, Payment, Settings, Unit } from './types.ts';

const TODAY = '2027-03-15';

class Kit {
	b!: Book;
	ops: Op[] = [];
	constructor(units: Array<Partial<Unit>>, st: Partial<Settings> = {}, cats: Array<Partial<Category>> = []) {
		this.ok({ t: 'init', settings: { name: 'Т', startMonth: '2027-01', openingCash: 0, fund: { method: 'off', amount: 0 }, minWage: {}, ...st } });
		this.ok({ t: 'put', c: 'buildings', r: { id: 'b', name: 'Блок' } });
		this.ok({ t: 'put', c: 'entrances', r: { id: 'e', buildingId: 'b', name: 'А' } });
		this.ok({ t: 'put', c: 'categories', r: { id: 'eq', name: 'Равно', method: 'equal' } });
		for (const c of cats) this.ok({ t: 'put', c: 'categories', r: { id: 'c', name: 'К', method: 'equal', ...c } });
		units.forEach((u, i) => this.ok({ t: 'put', c: 'units', r: { ...newUnit('e', String(i + 1), 1), id: `u${i + 1}`, ...u } }));
	}
	try(op: Op, today?: string) {
		const e = check(this.b ?? null, op, today);
		if (!e) {
			this.b = apply(this.b ?? null, op);
			this.ops.push(op);
		}
		return e;
	}
	ok(op: Op) {
		expect(this.try(op)).toBeNull();
	}
	exp(month: string, amount: number, categoryId = 'eq', x: Partial<Expense> = {}) {
		this.ok({ t: 'put', c: 'expenses', r: { id: `x${this.ops.length}`, month, categoryId, amount, scope: { level: 'all' }, paid: { from: 'cash' }, ...x } });
	}
	pay(unitId: string, amount: number, x: Partial<Payment> = {}) {
		this.ok({ t: 'put', c: 'payments', r: { id: `p${this.ops.length}`, unitId, amount, date: '2027-01-10', method: 'cash', receipt: this.ops.length, ...x } });
	}
	close(month: string, at = '2027-12-31T12:00:00') {
		return this.try({ t: 'close', month, at, charges: chargesForMonth(this.b, month) });
	}
	acc(upTo = '2027-01') {
		return accounts(this.b, allCharges(this.b, upTo));
	}
}

describe('общ собственик (RG-33)', () => {
	const k = new Kit([{}, { number: 'Г1', kind: 'garage', owner: 'o' }, { owner: 'o' }, { exempt: { reason: 'Домоуправител' }, owner: 'z' }, { owner: 'z' }]);
	k.exp('2027-01', 4000);
	k.pay('u3', 1500);
	it('парите на апартамента покриват гаража, а дяловете остават по имоти', () => {
		const a = k.acc();
		expect([a.get('u2')!.balance, a.get('u3')!.balance]).toEqual([-1000, 500]);
		expect(ownerAccounts(k.b, a).find((g) => g.unitIds.includes('u2'))).toMatchObject({ unitIds: ['u2', 'u3'], balance: -500, owes: 500 });
		expect([a.get('u2')!.status, a.get('u3')!.status]).toEqual(['owes', 'owes']);
		k.pay('u3', 500);
		const b = k.acc();
		expect([b.get('u2')!.status, b.get('u3')!.status, b.get('u1')!.status]).toEqual(['paid', 'paid', 'owes']);
		expect(b.get('u2')!.charged).toBe(1000);
	});
	it('освободеният имот остава освободен, ако дължи другият', () => {
		expect([k.acc().get('u4')!.status, k.acc().get('u5')!.status]).toEqual(['exempt', 'owes']);
	});
	it('сборът на дълга се брои веднъж на собственик', () => {
		const list = ownerAccounts(k.b, k.acc());
		expect(list.reduce((s, g) => s + g.owes, 0)).toBe(1000 + 1000);
	});
	it('една сума се разделя: първо дълговете, остатъкът към избрания имот', () => {
		const n = new Kit([{ owner: 'o' }, { owner: 'o' }, {}]);
		n.exp('2027-01', 3000);
		expect(splitForOwner(n.b, n.acc(), 'u1', 2500)).toEqual([{ unitId: 'u1', amount: 1500, forFund: undefined }, { unitId: 'u2', amount: 1000, forFund: undefined }]);
		expect(splitForOwner(n.b, n.acc(), 'u2', 400)).toEqual([{ unitId: 'u2', amount: 400, forFund: undefined }]);
	});
});

describe('правила на категориите (RG-34)', () => {
	it('първият етаж не плаща тока на асансьора, но плаща поддръжката', () => {
		const k = new Kit([{ floor: 1 }, { floor: 2 }, { floor: 3 }], {}, [{ id: 'lift', name: 'Ток асансьор', exceptFloors: [1] }]);
		k.exp('2027-01', 900, 'lift');
		k.exp('2027-01', 3000);
		const by = (c: string) => chargesForMonth(k.b, '2027-01').filter((x) => x.categoryId === c).map((x) => [x.unitId, x.amount]);
		expect(by('lift')).toEqual([['u2', 450], ['u3', 450]]);
		expect(by('eq')).toHaveLength(3);
	});
	it('„по закона“ е на човек, ремонтите по идеални части, без изключени етажи', () => {
		expect(lawful({ name: 'Ток', method: 'equal', exceptFloors: [1], onlyKinds: ['apartment'] })).toMatchObject({ method: 'perResident', exceptFloors: undefined, onlyKinds: ['apartment'] });
		expect(lawful({ name: 'Ремонти', method: 'idealParts' }).method).toBe('idealParts');
	});
	it('съветникът създава гаражи и мазета и ползва избраните категории', () => {
		const ops = setupOps({ settings: { name: 'Т', startMonth: '2027-01', openingCash: 0, fund: { method: 'off', amount: 0 }, minWage: {} }, buildings: [{ name: 'Б', entrances: [{ name: 'А', from: 1, to: 2, floors: 2, firstFloor: 1, extra: { garage: 2, storage: 1 } }] }], categories: [{ name: 'Само това', method: 'perResident' }] });
		const b = replay(toEntries(ops))!;
		expect(b.units.map((u) => [u.number, u.kind, u.floor])).toEqual([['1', 'apartment', 1], ['2', 'apartment', 2], ['Г1', 'garage', 0], ['Г2', 'garage', 0], ['С1', 'storage', -1]]);
		expect(b.categories.map((c) => c.name)).toEqual(['Само това']);
	});
	it('липсващи идеални части се казват, вместо другите да платят мълчаливо', () => {
		const k = new Kit([{ idealPart: 40 }, { idealPart: 40 }, {}], {}, [{ id: 'r', name: 'Ремонти', method: 'idealParts' }]);
		k.exp('2027-01', 30000, 'r');
		expect(checks(k.b).map((i) => i.text).join()).toContain('без идеални части са ап. 3');
	});
});

describe('фонд „Ремонт“: включен или отделен (RG-35)', () => {
	it('включен: недостигът е за сметка на фонда, а не „начислено = събрано“', () => {
		const k = new Kit([{}, {}, {}], { openingCash: 5000, fund: { method: 'fixed', amount: 600, opening: 2000 } });
		k.exp('2027-01', 3000);
		k.pay('u1', 1600);
		k.pay('u2', 1200);
		const f = fundState(k.b, k.acc());
		expect(f).toMatchObject({ opening: 2000, charged: 1800, missing: 400 + 600, collected: 800, inHand: 2800 });
		k.exp('2027-01', 500, 'eq', { paid: { from: 'fund' } });
		expect(fundState(k.b, k.acc()).spent).toBe(500);
	});
	it('отделен: има своя сметка; пари за поддръжка не покриват фонда', () => {
		const k = new Kit([{}, {}], { fund: { method: 'fixed', amount: 600, collect: 'separate' }, annual: { occupied: 7000, empty: 3500, dueMonth: 6 } });
		k.exp('2027-01', 2000);
		k.pay('u1', 7000);
		k.pay('u2', 1000);
		k.pay('u2', 600, { forFund: true });
		const a = k.acc();
		expect([a.get('u1')!.balance, a.get('u1')!.fundBalance, a.get('u1')!.status]).toEqual([5400, -600, 'owes']);
		expect(a.get('u2')!.status).toBe('paid');
		expect(fundState(k.b, a)).toMatchObject({ charged: 1200, collected: 600, missing: 600, inHand: 600 });
		expect(annualStatus(k.b, k.b.units[1], 2027, TODAY).paid).toBe(1000);
		expect(splitForOwner(k.b, a, 'u1', 1000)).toEqual([{ unitId: 'u1', amount: 600, forFund: true }, { unitId: 'u1', amount: 400, forFund: undefined }]);
	});
	it('отделен: продажба с нулиране чисти и двете сметки', () => {
		const k = new Kit([{}], { onSale: 'reset', fund: { method: 'fixed', amount: 600, collect: 'separate' } });
		k.exp('2027-01', 1000);
		k.pay('u1', 3000);
		k.ok({ t: 'put', c: 'ownerChanges', r: { id: 'o', unitId: 'u1', date: '2027-01-31', mode: 'reset', balance: 1400, fundPart: -600 } });
		const a = k.acc().get('u1')!;
		expect([a.balance, a.fundBalance, a.status]).toEqual([0, 0, 'paid']);
		expect(fundState(k.b, k.acc())).toMatchObject({ collected: 0, missing: 600 });
	});
	it('плащане за фонда не се приема, ако не е отделен', () => {
		const k = new Kit([{}], { fund: { method: 'fixed', amount: 600 } });
		expect(k.try({ t: 'put', c: 'payments', r: { id: 'p', unitId: 'u1', amount: 1, date: '2027-01-01', method: 'cash', receipt: 1, forFund: true } })).toContain('отделно');
	});
	it('минимумът за 2027 е 6,60 € и без въведена МРЗ; гаражите може да не плащат', () => {
		const k = new Kit([{}, { kind: 'garage' }], { fund: { method: 'legalMin', amount: 0, onlyKinds: ['apartment'] }, annual: { occupied: 7000, empty: 3500, dueMonth: 6, onlyKinds: ['apartment'] } });
		expect(fundCharges(k.b, '2027-01').map((c) => [c.unitId, c.amount])).toEqual([['u1', 660]]);
		expect(annualStatus(k.b, k.b.units[1], 2027, TODAY).state).toBe('none');
	});
});

describe('бъдещи дати (RG-36)', () => {
	it('фондът не се начислява за месец, който не е започнал', () => {
		const k = new Kit([{}], { fund: { method: 'fixed', amount: 600 } });
		expect(accounts(k.b, chargesNow(k.b, new Date('2026-12-22T12:00:00'))).get('u1')!.status).toBe('paid');
		expect(chargesNow(k.b, new Date('2027-02-01T12:00:00'))).toHaveLength(2);
		k.exp('2027-12', 300);
		expect(chargesNow(k.b, new Date('2027-01-10T12:00:00')).filter((c) => c.source === 'fund')).toHaveLength(1);
	});
	it('бъдещ месец и бъдеща дата не се приемат при въвеждане', () => {
		const k = new Kit([{}]);
		expect(k.try({ t: 'put', c: 'expenses', r: { id: 'x', month: '2027-04', categoryId: 'eq', amount: 1, scope: { level: 'all' }, paid: { from: 'cash' } } }, TODAY)).toContain('не е започнал');
		expect(k.try({ t: 'put', c: 'payments', r: { id: 'p', unitId: 'u1', amount: 1, date: '2027-03-16', method: 'cash', receipt: 1 } }, TODAY)).toContain('бъдещето');
		expect(k.try({ t: 'put', c: 'payments', r: { id: 'p', unitId: 'u1', amount: 1, date: TODAY, method: 'cash', receipt: 1 } }, TODAY)).toBeNull();
	});
	it('приключва се от последния ден на месеца нататък', () => {
		const k = new Kit([{}]);
		expect(k.close('2027-01', '2027-01-30T12:00:00')).toContain('не е свършил');
		expect(k.close('2027-01', '2027-01-31T12:00:00')).toBeNull();
	});
});

describe('отваряне на приключен месец (RG-37)', () => {
	const k = new Kit([{}, {}], { openingCash: 100 });
	k.exp('2027-01', 1000);
	k.pay('u1', 5000);
	const wrong = k.b.payments[0].id;
	k.close('2027-01');
	k.close('2027-02');
	it('само последният, с причина; после грешката се поправя', () => {
		const reopen = (month: string, reason = 'грешен имот') => k.try({ t: 'reopen', month, reason, at: '' });
		expect(k.try({ t: 'reverse', id: wrong, reason: 'х', at: '' })).toContain('приключен');
		expect(reopen('2027-01')).toContain('последният');
		expect(reopen('2027-02', ' ')).toBe('Нужна е причина.');
		expect([reopen('2027-02'), reopen('2027-01'), reopen('2027-01')]).toEqual([null, null, 'Месецът не е приключен.']);
		expect(k.try({ t: 'reverse', id: wrong, reason: 'грешен имот', at: '' })).toBeNull();
		expect([k.close('2027-01'), k.b.closures.length]).toEqual([null, 1]);
		expect(replay(toEntries(k.ops.map((op) => ({ op, text: '' }))))).toEqual(k.b);
	});
	it('началните суми са заключени, докато има приключен месец', () => {
		const u = k.b.units[0];
		expect(k.try({ t: 'put', c: 'units', r: { ...u, opening: 1 } })).toContain('заключени');
		expect(k.try({ t: 'put', c: 'units', r: { ...u, residents: 3 } })).toBeNull();
		expect(k.try({ t: 'settings', settings: { openingCash: 1 } })).toContain('заключени');
		expect(k.try({ t: 'settings', settings: { openingCash: 100, openingHolder: 'main', name: 'Нов' } })).toBeNull();
		expect(cashOnHand(k.b)).toBe(100 - 1000);
	});
});

it('обобщението работи за стара книга без новите полета', () => {
	const k = new Kit([{}, {}], { fund: { method: 'fixed', amount: 300 } });
	expect(summarize(k.b).fund.opening).toBe(0);
});
