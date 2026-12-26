import { describe, expect, it } from 'vitest';
import { allocate } from './allocate.ts';
import {
	accounts,
	allCharges,
	annualStatus,
	annualSummary,
	cashByHolder,
	cashOnHand,
	chargesForMonth,
	checks,
	formerAccounts,
	fundState,
	paidShare,
	summarize,
	weightOf
} from './ledger.ts';
import { formatEur, parseEur } from './money.ts';
import { monthRange } from './months.ts';
import { apply, check, nextReceipt, replay, type Op } from './ops.ts';
import { MIN_WAGE, newUnit, setupOps, toEntries } from './setup.ts';
import type { Book, Expense, OwnerChange, Payment, Transfer } from './types.ts';
import { demoBook } from '../sample/demo.ts';

const sum = (m: Map<unknown, number>) => [...m.values()].reduce((s, v) => s + v, 0);

describe('allocate (RG-01)', () => {
	it('не губи центове при деление на равно', () => {
		const r = allocate(1000, [['a', 1], ['b', 1], ['c', 1]]);
		expect([...r.values()]).toEqual([334, 333, 333]);
	});
	it('сборът е точен и при дробни тегла', () => {
		const w = [4.51, 3.32, 5.17, 2.13, 4.87].map((x, i) => [i, x] as const);
		for (const t of [1, 7, 791, 3500, 81074]) expect(sum(allocate(t, w))).toBe(t);
	});
	it('пропуска тегла 0', () => {
		expect(allocate(500, [['a', 0]]).size).toBe(0);
	});
});

describe('money', () => {
	it('чете и показва суми по български', () => {
		expect(parseEur('12,34')).toBe(1234);
		expect(parseEur('1 234,5 €')).toBe(123450);
		expect(formatEur(-3500)).toBe('−35,00 €');
		expect(formatEur(4120, { sign: true })).toBe('+41,20 €');
	});
});

/** Малък вход: 4 имота, един вход. */
function tiny(fund: Book['settings']['fund'] = { method: 'off', amount: 0 }): Book {
	let b: Book | null = null;
	for (const { op } of setupOps({
		settings: { name: 'Тест', startMonth: '2026-12', openingCash: 10000, fund, minWage: MIN_WAGE },
		buildings: [{ name: 'Б', entrances: [{ name: 'А', from: 1, to: 4, floors: 2, firstFloor: 1 }] }]
	}))
		b = apply(b, op);
	const book = b!;
	const lift = book.categories.find((c) => c.name === 'Ток асансьор')!.id;
	book.units = book.units.map((u) => {
		if (u.number === '1') return { ...u, excludedFrom: [lift] };
		if (u.number === '2') return { ...u, residents: 4, kidsUnder6: 1, pets: 0 };
		if (u.number === '3') return { ...u, occupancy: 'empty', residents: 0 };
		return { ...u, exempt: { reason: 'Домоуправител' } };
	});
	return book;
}
const catId = (b: Book, name: string) => b.categories.find((c) => c.name === name)!.id;
const unitId = (b: Book, n: string) => b.units.find((u) => u.number === n)!.id;
function expense(b: Book, name: string, amount: number, extra: Partial<Expense> = {}): Expense {
	return { id: `x${name}${amount}`, month: '2026-12', categoryId: catId(b, name), amount, scope: { level: 'all' }, paid: { from: 'cash' }, ...extra };
}

describe('настройка (EF-02)', () => {
	it('създава сгради, входове, имоти по етажи и категории', () => {
		const items = setupOps({
			settings: { name: 'X', startMonth: '2027-01', openingCash: 0, fund: { method: 'off', amount: 0 }, minWage: MIN_WAGE },
			buildings: [
				{ name: 'А', entrances: [{ name: '1', from: 1, to: 100, floors: 10, firstFloor: 1 }, { name: '2', from: 101, to: 200, floors: 10, firstFloor: 1 }] }
			]
		});
		const book = replay(toEntries(items))!;
		expect(book.units).toHaveLength(200);
		expect(book.entrances).toHaveLength(2);
		expect(book.units[0].floor).toBe(1);
		expect(book.units[99].floor).toBe(10);
		expect(book.categories.length).toBeGreaterThan(3);
	});
});

describe('разпределение (RG-03…RG-06)', () => {
	it('по живущи: деца под 6 г. не се броят, празен = 1', () => {
		const b = tiny();
		expect(weightOf(b.units[1], 'perResident')).toBe(3);
		expect(weightOf(b.units[2], 'perResident')).toBe(1);
	});
	it('освободеният и изключеният не получават дял; сборът е точен', () => {
		const b = tiny();
		b.expenses = [expense(b, 'Ток асансьор', 1000), expense(b, 'Почистване', 1000)];
		const ch = chargesForMonth(b, '2026-12');
		expect(ch.some((c) => c.unitId === unitId(b, '4'))).toBe(false);
		expect(ch.some((c) => c.unitId === unitId(b, '1') && c.categoryId === catId(b, 'Ток асансьор'))).toBe(false);
		const clean = ch.filter((c) => c.categoryId === catId(b, 'Почистване'));
		expect(Object.fromEntries(clean.map((c) => [b.units.find((u) => u.id === c.unitId)!.number, c.amount]))).toEqual({ '1': 200, '2': 600, '3': 200 });
		expect(checks(b)).toEqual([]);
	});
	it('обхват „вход“ и филтър по вид имот', () => {
		const b = tiny();
		const garage = { ...newUnit(b.entrances[0].id, 'Г1', 0, 'garage') };
		b.units.push(garage);
		b.categories.push({ id: 'cg', name: 'Ток гаражи', method: 'equal', onlyKinds: ['garage'] });
		b.expenses = [{ ...expense(b, 'Други', 500), categoryId: 'cg' }];
		const ch = chargesForMonth(b, '2026-12');
		expect(ch).toHaveLength(1);
		expect(ch[0]).toMatchObject({ unitId: garage.id, amount: 500 });
	});
	it('разход без участници се отбелязва в проверките', () => {
		const b = tiny();
		b.categories.push({ id: 'cz', name: 'Нищо', method: 'equal', onlyUnits: ['няма'] });
		b.expenses = [{ ...expense(b, 'Други', 300), categoryId: 'cz' }];
		expect(checks(b)[0].text).toContain('няма участващи');
	});
});

describe('животни (чл. 51, ал. 7)', () => {
	it('животното се брои за почистването, но не и за „Други“', () => {
		const b = tiny();
		b.units = b.units.map((u) => (u.number === '2' ? { ...u, pets: 2 } : u));
		// „Други“ се дели на човек по решение на събранието, но животните не се броят за него.
		b.categories = b.categories.map((c) => (c.name === 'Други' ? { ...c, method: 'perResident' as const } : c));
		b.expenses = [expense(b, 'Почистване', 7000), expense(b, 'Други', 5000)];
		const by = (name: string) => chargesForMonth(b, '2026-12').filter((c) => c.categoryId === catId(b, name)).map((c) => c.amount);
		// Тежести 1 / 3 + 2 животни / 1 — празният имот тежи 1, освободеният не плаща.
		expect(by('Почистване')).toEqual([1000, 5000, 1000]);
		// Тежести 1 / 3 / 1: същите пари, но без животните.
		expect(by('Други')).toEqual([1000, 3000, 1000]);
		// Изрично включено животно се брои и за него.
		b.categories = b.categories.map((c) => (c.name === 'Други' ? { ...c, pets: true } : c));
		expect(by('Други')).toEqual([714, 3572, 714]);
	});
});

describe('фонд „Ремонт“ (RG-07)', () => {
	it('фиксирана сума на имот, без освободения', () => {
		const b = tiny({ method: 'fixed', amount: 500 });
		const f = chargesForMonth(b, '2026-12').filter((c) => c.source === 'fund');
		expect(f).toHaveLength(3);
		expect(f.every((c) => c.amount === 500)).toBe(true);
	});
	it('законов минимум: 1% от МРЗ', () => {
		const b = tiny({ method: 'legalMin', amount: 0 });
		const f = chargesForMonth(b, '2026-12').filter((c) => c.source === 'fund');
		// 1% от 620,20 € е 6,202 € — закръгля се нагоре, защото законът казва „не по-малко от“.
		expect(f[0].amount).toBe(621);
	});
	it('законовият минимум се дели по идеални части, но никой не плаща по-малко от него (чл. 50, ал. 2, т. 1)', () => {
		const b = tiny({ method: 'legalMin', amount: 0 });
		b.units = b.units.map((u, i) => ({ ...u, idealPart: [50, 30, 20, 10][i] }));
		const f = chargesForMonth(b, '2026-12').filter((c) => c.source === 'fund');
		// Най-малката законна вноска е по 6,21 € на имот, или 18,63 € за тримата; разделени
		// по 50/30/20 дават 9,31 / 5,59 / 3,73 €, а последните две се вдигат до 6,21 €.
		expect(f.map((c) => c.amount)).toEqual([931, 621, 621]);
		expect(f.every((c) => c.amount >= 621)).toBe(true);
		// Освободеният имот (четвъртият) пак не плаща.
		expect(f).toHaveLength(3);
	});
	it('без идеални части законовият минимум остава по равно', () => {
		const b = tiny({ method: 'legalMin', amount: 0 });
		b.units = b.units.map((u, i) => ({ ...u, idealPart: i === 0 ? 50 : undefined }));
		const f = chargesForMonth(b, '2026-12').filter((c) => c.source === 'fund');
		expect(f.map((c) => c.amount)).toEqual([621, 621, 621]);
	});
	it('по идеални части', () => {
		const b = tiny({ method: 'idealParts', amount: 1000 });
		b.units = b.units.map((u, i) => ({ ...u, idealPart: [20, 30, 50, 10][i] }));
		const f = chargesForMonth(b, '2026-12').filter((c) => c.source === 'fund');
		expect(f.map((c) => c.amount)).toEqual([200, 300, 500]);
		// Начислено е, но никой не е платил, затова във фонда няма пари.
		expect(fundState(b)).toMatchObject({ charged: 1000, missing: 1000, inHand: 0 });
	});
});

describe('лична сметка и каса (RG-08…RG-12)', () => {
	it('червено веднага при дълг; освободен без дълг е „Освободен“', () => {
		const b = tiny();
		b.expenses = [expense(b, 'Ток общи части', 900)];
		const a = accounts(b);
		expect(a.get(unitId(b, '1'))).toMatchObject({ charged: 300, balance: -300, status: 'owes' });
		expect(a.get(unitId(b, '4'))?.status).toBe('exempt');
	});
	it('разход, платен от съсед: в негова полза, касата не намалява', () => {
		const b = tiny();
		b.expenses = [expense(b, 'Ток общи части', 900, { paid: { from: 'unit', unitId: unitId(b, '2') } })];
		expect(cashOnHand(b)).toBe(10000);
		expect(accounts(b).get(unitId(b, '2'))?.balance).toBe(900 - 300);
	});
	it('сторнирано плащане не влиза в касата', () => {
		const b = tiny();
		const p: Payment = { id: 'p1', unitId: unitId(b, '1'), date: '2026-12-05', amount: 2000, method: 'cash', receipt: 1 };
		let x = apply(b, { t: 'put', c: 'payments', r: p });
		expect(cashOnHand(x)).toBe(12000);
		x = apply(x, { t: 'reverse', id: 'p1', reason: 'грешен имот', at: '2026-12-06' });
		expect(cashOnHand(x)).toBe(10000);
		expect(nextReceipt(x)).toBe(2);
	});
	it('касата може да е отрицателна', () => {
		const b = tiny();
		b.expenses = [expense(b, 'Други', 15000)];
		expect(cashOnHand(b)).toBe(-5000);
	});
});

describe('приключване (RG-15, RG-16)', () => {
	it('приключеният месец е заключен и дяловете му не се менят', () => {
		const b0 = tiny();
		b0.expenses = [expense(b0, 'Почистване', 1000)];
		const charges = chargesForMonth(b0, '2026-12');
		const closeOp: Op = { t: 'close', month: '2026-12', at: '2027-01-02', charges };
		expect(check(b0, closeOp)).toBeNull();
		let b = apply(b0, closeOp);
		const before = accounts(b, allCharges(b, '2026-12')).get(unitId(b, '2'))!.charged;
		b = apply(b, { t: 'put', c: 'units', r: { ...b.units[1], residents: 1, kidsUnder6: 0 } });
		expect(accounts(b, allCharges(b, '2026-12')).get(unitId(b, '2'))!.charged).toBe(before);
		expect(check(b, { t: 'put', c: 'expenses', r: expense(b, 'Други', 100) })).toContain('приключен');
		expect(check(b, { t: 'del', c: 'expenses', id: b.expenses[0].id, reason: 'x' })).toContain('приключен');
	});
	it('месеците се приключват поред', () => {
		const b = { ...tiny(), settings: { ...tiny().settings, startMonth: '2026-10' } };
		expect(check(b, { t: 'close', month: '2026-12', at: '', charges: [] })).toContain('2026-10');
	});
	it('плащане не се изтрива и не се променя', () => {
		const b = tiny();
		const p: Payment = { id: 'p1', unitId: unitId(b, '1'), date: '2026-12-05', amount: 100, method: 'cash', receipt: 1 };
		const x = apply(b, { t: 'put', c: 'payments', r: p });
		expect(check(x, { t: 'del', c: 'payments', id: 'p1' })).toContain('сторнира');
		expect(check(x, { t: 'put', c: 'payments', r: { ...p, amount: 50 } })).toContain('сторнира');
	});
});

/** Прилага операция само ако е позволена; иначе гърми с текста на грешката. */
function run(b: Book, op: Op): Book {
	const err = check(b, op);
	if (err) throw new Error(err);
	return apply(b, op);
}
const pay = (b: Book, n: string, amount: number, extra: Partial<Payment> = {}): Payment => ({
	id: `p${n}-${amount}-${extra.receipt ?? 1}`,
	unitId: unitId(b, n),
	date: '2026-12-05',
	amount,
	method: 'cash',
	receipt: 1,
	...extra
});
/** Вход с домоуправител и касиер; началните 100 € са у касиера. */
function withCashier(): Book {
	const b = tiny();
	return run(b, { t: 'settings', settings: { holders: [{ id: 'main', name: 'Домоуправител' }, { id: 'k', name: 'Касиер' }], openingHolder: 'k' } });
}

describe('кой държи парите (RG-20)', () => {
	it('парите при всеки се събират в касата', () => {
		let b = withCashier();
		b = run(b, { t: 'put', c: 'payments', r: pay(b, '1', 3000, { holder: 'main' }) });
		b = run(b, { t: 'put', c: 'expenses', r: expense(b, 'Други', 2000, { paid: { from: 'cash', holder: 'k' } }) });
		const t: Transfer = { id: 't1', date: '2026-12-10', from: 'main', to: 'k', amount: 1000 };
		b = run(b, { t: 'put', c: 'transfers', r: t });
		const by = cashByHolder(b);
		expect(by.get('main')).toBe(2000);
		expect(by.get('k')).toBe(10000 - 2000 + 1000);
		expect(sum(by)).toBe(cashOnHand(b));
		expect(cashOnHand(b)).toBe(10000 + 3000 - 2000);
	});
	it('без избран човек парите са у домоуправителя', () => {
		const b = tiny();
		expect([...cashByHolder(b).keys()]).toEqual(['main']);
		expect(cashByHolder(b).get('main')).toBe(10000);
	});
	it('предаването е между двама различни души и не се променя', () => {
		const b = withCashier();
		const t: Transfer = { id: 't1', date: '2026-12-10', from: 'k', to: 'k', amount: 100 };
		expect(check(b, { t: 'put', c: 'transfers', r: t })).toContain('различни');
		expect(check(b, { t: 'put', c: 'transfers', r: { ...t, to: 'x' } })).toContain('Няма такъв');
		const x = run(b, { t: 'put', c: 'transfers', r: { ...t, to: 'main' } });
		expect(check(x, { t: 'put', c: 'transfers', r: { ...t, to: 'main', amount: 50 } })).toContain('не се променя');
		expect(check(x, { t: 'del', c: 'transfers', id: 't1' })).toContain('причина');
		expect(check(x, { t: 'del', c: 'transfers', id: 't1', reason: 'грешка' })).toBeNull();
	});
	it('човек с пари не може да се махне, без пари — може', () => {
		const b = withCashier();
		const onlyMain = { t: 'settings', settings: { holders: [{ id: 'main', name: 'Домоуправител' }] } } as Op;
		expect(check(b, onlyMain)).toContain('Касиер');
		const c = run(tiny(), { t: 'settings', settings: { holders: [{ id: 'main', name: 'Домоуправител' }, { id: 'k', name: 'Касиер' }] } });
		expect(check(c, onlyMain)).toBeNull();
		expect(check(c, { t: 'settings', settings: { holders: [] } })).toContain('поне един');
	});
});

describe('плащане за няколко имота (RG-22)', () => {
	it('една разписка, всеки имот със своята сума', () => {
		let b = tiny();
		b = run(b, { t: 'put', c: 'payments', r: pay(b, '1', 3500, { id: 'a' }) });
		b = run(b, { t: 'put', c: 'payments', r: pay(b, '3', 1500, { id: 'b' }) });
		const acc = accounts(b);
		expect(acc.get(unitId(b, '1'))!.paid).toBe(3500);
		expect(acc.get(unitId(b, '3'))!.paid).toBe(1500);
		expect(nextReceipt(b)).toBe(2);
	});
});

describe('годишна вноска (RG-23)', () => {
	function withAnnual(): Book {
		const b = tiny();
		return run({ ...b, settings: { ...b.settings, startMonth: '2026-01' } }, {
			t: 'settings',
			settings: { annual: { occupied: 7000, empty: 3500, dueMonth: 6 } }
		});
	}
	it('обитаван 70 €, необитаван 35 €, освободеният не дължи', () => {
		const b = withAnnual();
		const st = (n: string) => annualStatus(b, b.units.find((u) => u.number === n)!, 2026, '2026-03-01');
		expect(st('1').expected).toBe(7000);
		expect(st('3').expected).toBe(3500);
		expect(st('4').state).toBe('none');
		expect(st('1').due).toBe('2026-06-30');
	});
	it('„не се знае“ се брои като обитаван', () => {
		const b = withAnnual();
		const u = { ...b.units[0], occupancy: 'unknown' as const };
		expect(annualStatus(b, u, 2026, '2026-03-01').expected).toBe(7000);
	});
	it('до срока „предстои“, след срока „не е внесена“; плащанията през годината я покриват', () => {
		let b = withAnnual();
		const u = () => b.units.find((x) => x.number === '1')!;
		expect(annualStatus(b, u(), 2026, '2026-06-30').state).toBe('pending');
		expect(annualStatus(b, u(), 2026, '2026-07-01').state).toBe('late');
		b = run(b, { t: 'put', c: 'payments', r: pay(b, '1', 4000, { id: 'a', date: '2026-02-01' }) });
		b = run(b, { t: 'put', c: 'payments', r: pay(b, '1', 3000, { id: 'b', date: '2026-05-01', receipt: 2 }) });
		expect(annualStatus(b, u(), 2026, '2026-07-01')).toMatchObject({ paid: 7000, state: 'paid' });
		b = apply(b, { t: 'reverse', id: 'b', reason: 'грешка', at: '2026-05-02' });
		expect(annualStatus(b, u(), 2026, '2026-07-01').state).toBe('late');
		expect(annualStatus(b, u(), 2027, '2027-01-10').paid).toBe(0);
	});
	it('не прави имота червен', () => {
		const b = withAnnual();
		expect(accounts(b).get(unitId(b, '1'))!.status).toBe('paid');
	});
	it('обобщение и начало след срока', () => {
		const b = withAnnual();
		const s = annualSummary(b, 2026, '2026-07-01')!;
		expect(s).toMatchObject({ total: 3, late: 3, paid: 0 });
		const late = { ...b, settings: { ...b.settings, startMonth: '2026-09' } };
		expect(annualSummary(late, 2026, '2026-10-01')).toBeNull();
		expect(annualSummary(tiny(), 2026, '2026-10-01')).toBeNull();
	});
});

describe('платили и дължат (RG-25)', () => {
	it('процент от участващите, без освободените', () => {
		let b = tiny();
		b = run(b, { t: 'put', c: 'expenses', r: expense(b, 'Почистване', 1000) });
		b = run(b, { t: 'put', c: 'payments', r: pay(b, '2', 2000) });
		const s = paidShare(b, accounts(b));
		expect(s).toEqual({ paid: 1, owes: 2, total: 3, paidPct: 33 });
		expect(summarize(b).share.paidPct).toBe(33);
	});
});

describe('съсед плати със свои пари (RG-21)', () => {
	it('връщат му се от касата срещу бележка; старите записи от v0.2 остават в негова полза', () => {
		let b = tiny();
		const n = unitId(b, '2');
		b = run(b, { t: 'put', c: 'expenses', r: expense(b, 'Други', 480, { id: 'r1', doc: '0042', paid: { from: 'cash', refundTo: n } }) });
		const a1 = accounts(b).get(n)!;
		expect(a1.paidExpenses).toBe(0);
		expect(cashOnHand(b)).toBe(10000 - 480);
		b = run(b, { t: 'put', c: 'expenses', r: expense(b, 'Други', 480, { id: 'r2', paid: { from: 'unit', unitId: n } }) });
		expect(accounts(b).get(n)!.paidExpenses).toBe(480);
		expect(cashOnHand(b)).toBe(10000 - 480);
	});
});

describe('смяна на собственика (RG-24)', () => {
	function sold(mode: 'keep' | 'reset'): { b: Book; change: OwnerChange } {
		let b = tiny();
		b = run(b, { t: 'put', c: 'expenses', r: expense(b, 'Почистване', 1000) });
		const n = unitId(b, '2');
		const balance = accounts(b).get(n)!.balance;
		const change: OwnerChange = { id: 'o1', unitId: n, date: '2026-12-20', mode, balance };
		b = run(b, { t: 'put', c: 'ownerChanges', r: change });
		return { b, change };
	}
	it('„остава към имота“: нищо не се мени', () => {
		const { b, change } = sold('keep');
		expect(change.balance).toBeLessThan(0);
		expect(accounts(b).get(change.unitId)!.balance).toBe(change.balance);
		expect(formerAccounts(b)).toEqual([]);
	});
	it('„нулира се“: имотът е на нула, дългът е на бившия собственик', () => {
		const { b, change } = sold('reset');
		const a = accounts(b).get(change.unitId)!;
		expect(a.balance).toBe(0);
		expect(a.status).toBe('paid');
		expect(formerAccounts(b)[0].balance).toBe(change.balance);
	});
	it('уреждането влиза в касата; после смяната не се трие', () => {
		const { b, change } = sold('reset');
		const cash = cashOnHand(b);
		const x = run(b, { t: 'put', c: 'ownerChanges', r: { ...change, settled: { date: '2026-12-28' } } });
		expect(cashOnHand(x)).toBe(cash - change.balance);
		expect(formerAccounts(x)[0].balance).toBe(0);
		expect(check(x, { t: 'del', c: 'ownerChanges', id: 'o1', reason: 'грешка' })).toContain('уредена');
		expect(check(x, { t: 'put', c: 'ownerChanges', r: { ...change, settled: { date: '2026-12-29' } } })).toContain('уредена');
	});
	it('смяната не се променя, само се урежда или изтрива с причина', () => {
		const { b, change } = sold('reset');
		expect(check(b, { t: 'put', c: 'ownerChanges', r: { ...change, balance: 0 } })).toContain('не се променя');
		expect(check(b, { t: 'del', c: 'ownerChanges', id: 'o1' })).toContain('причина');
		expect(check(b, { t: 'del', c: 'units', id: change.unitId, reason: 'x' })).toContain('смяна');
	});
	it('стара смяна в приключен месец се урежда в отворен месец', () => {
		const { b, change } = sold('reset');
		const closed = apply(b, { t: 'close', month: '2026-12', at: '2027-01-01', charges: chargesForMonth(b, '2026-12') });
		expect(check(closed, { t: 'put', c: 'ownerChanges', r: { ...change, settled: { date: '2026-12-30' } } })).toContain('приключен');
		expect(check(closed, { t: 'put', c: 'ownerChanges', r: { ...change, settled: { date: '2027-01-05' } } })).toBeNull();
	});
});

describe('архив (RG-19)', () => {
	it('историята възстановява книгата едно към едно', () => {
		const entries = toEntries(setupOps({
			settings: { name: 'Т', startMonth: '2027-01', openingCash: 0, fund: { method: 'off', amount: 0 }, minWage: MIN_WAGE },
			buildings: [{ name: 'Б', entrances: [{ name: 'А', from: 1, to: 5, floors: 1, firstFloor: 1 }] }]
		}));
		const json = JSON.parse(JSON.stringify(entries));
		expect(replay(json)).toEqual(replay(entries));
	});
});

describe('демо данни', () => {
	it('всичко се връзва', () => {
		const s = summarize(demoBook);
		expect(checks(demoBook)).toEqual([]);
		const spent = demoBook.expenses.filter((e) => e.paid.from !== 'unit').reduce((t, e) => t + e.amount, 0);
		const paid = demoBook.payments.reduce((t, p) => t + p.amount, 0);
		expect(s.cash).toBe(demoBook.settings.openingCash + paid - spent);
		expect(monthRange('2026-10', '2026-12')).toHaveLength(3);
	});
});
