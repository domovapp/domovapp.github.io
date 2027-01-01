/** Кой поема дела на тези, които не плащат (RG-45). */
import { describe, expect, it } from 'vitest';
import { allocate, turnOf } from './allocate.ts';
import { accounts, allCharges, cashOnHand, cashShare, chargesForMonth, checks, fundCharges } from './ledger.ts';
import { audit, badClosing } from './audit.ts';
import { cents } from './money.ts';
import { apply, check, replay, type Op } from './ops.ts';
import { lawful, newUnit, petsPay, toEntries } from './setup.ts';
import { changeShares, sharesAt } from './timeline.ts';
import { CASH_SHARE, type Book, type Category, type SharesSettings, type Settings, type Unit } from './types.ts';

const FREE = { exempt: { reason: 'Домоуправител' } };
const both: SharesSettings = { exempt: 'cash', excluded: 'cash' };

/** 29 апартамента: 1–3 са на първия етаж, 29 е освободен. */
function kit(shares?: SharesSettings, st: Partial<Settings> = {}, unit: (n: number) => Partial<Unit> = () => ({})) {
	let b: Book | null = null;
	const ops: Op[] = [];
	const run = (op: Op) => {
		const e = check(b, op);
		if (!e) {
			b = apply(b, op);
			ops.push(op);
		}
		return e;
	};
	run({ t: 'init', settings: { name: 'Т', startMonth: '2027-01', openingCash: 100_000, fund: { method: 'off', amount: 0 }, minWage: {}, shares, ...st } });
	run({ t: 'put', c: 'buildings', r: { id: 'b', name: 'Б' } });
	run({ t: 'put', c: 'entrances', r: { id: 'e', buildingId: 'b', name: 'А' } });
	const cat = (r: Category) => run({ t: 'put', c: 'categories', r });
	cat({ id: 'eq', name: 'Ток общи части', method: 'equal' });
	cat({ id: 'lift', name: 'Ток асансьор', method: 'equal', exceptFloors: [1] });
	cat({ id: 'people', name: 'Почистване', method: 'perResident' });
	cat({ id: 'parts', name: 'Ремонти', method: 'idealParts' });
	for (let n = 1; n <= 29; n++) run({ t: 'put', c: 'units', r: { ...newUnit('e', String(n), Math.ceil(n / 3)), id: `u${n}`, ...(n === 29 ? FREE : {}), ...unit(n) } });
	let i = 0;
	const exp = (categoryId: string, amount: number, month = '2027-01') => run({ t: 'put', c: 'expenses', r: { id: `x${++i}`, month, categoryId, amount, scope: { level: 'all' }, paid: { from: 'cash' } } });
	return { run, exp, ops, get b() { return b!; } };
}
const of = (b: Book, m = '2027-01') => new Map(chargesForMonth(b, m).map((c) => [c.unitId, c.amount]));

describe('делът на освободения имот (RG-45)', () => {
	it('без избор остава старото правило: поемат го останалите', () => {
		const k = kit();
		k.exp('eq', 2900);
		expect(chargesForMonth(k.b, '2027-01')).toHaveLength(28);
		expect(cashShare(chargesForMonth(k.b, '2027-01'))).toBe(0);
		expect(chargesForMonth(k.b, '2027-01').reduce((s, c) => s + c.amount, 0)).toBe(2900);
	});
	it('от касата: дели се на 29, всеки плаща само своя дял, а разликата остава за касата', () => {
		const k = kit(both);
		k.exp('eq', 2900);
		const s = of(k.b);
		expect([s.get('u1'), s.get('u28'), s.get('u29'), s.get(CASH_SHARE)]).toEqual([100, 100, undefined, 100]);
		const c = chargesForMonth(k.b, '2027-01')[0];
		expect([c.weight, c.totalWeight, c.base]).toEqual([1, 29, 2900]);
		expect(checks(k.b)).toEqual([]);
		// Касата плаща целия разход; личните сметки покриват 28 от 29 дяла.
		expect(cashOnHand(k.b)).toBe(100_000 - 2900);
		expect([...accounts(k.b, allCharges(k.b, '2027-01')).values()].reduce((t, a) => t + a.balance, 0)).toBe(-2800);
	});
	it('сборът е винаги точно разходът, и при неделима сума', () => {
		for (const sh of [undefined, both, { exempt: 'cash', excluded: 'others' }, { exempt: 'others', excluded: 'cash' }] as Array<SharesSettings | undefined>)
			for (const cat of ['eq', 'lift', 'people', 'parts'])
				for (const amount of [1, 7, 1138, 5227, 100_001]) {
					const k = kit(sh, {}, (n) => ({ residents: (n % 4) + 1, idealPart: 1 + n / 7 }));
					k.exp(cat, amount);
					expect(chargesForMonth(k.b, '2027-01').reduce((s, c) => s + c.amount, 0)).toBe(amount);
					expect(checks(k.b)).toEqual([]);
				}
	});
	it('по хора и по идеални части тежи колкото би платил', () => {
		const k = kit(both, {}, (n) => ({ residents: n === 29 ? 4 : 1, idealPart: n === 29 ? 72 : 1 }));
		k.exp('people', 3200);
		expect([of(k.b).get('u1'), of(k.b).get(CASH_SHARE)]).toEqual([100, 400]);
		k.exp('parts', 10_000, '2027-02');
		expect([of(k.b, '2027-02').get('u1'), of(k.b, '2027-02').get(CASH_SHARE)]).toEqual([100, 7200]);
	});
	it('фондът не иска от другите повече: делът на освободения просто не се събира', () => {
		const parts = (n: number) => ({ idealPart: n === 29 ? 72 : 1 });
		const fund = { fund: { method: 'idealParts' as const, amount: 10_000 } };
		const cash = fundCharges(kit(both, fund, parts).b, '2027-01');
		expect([cash.length, cash[0].amount, cash.some((c) => c.unitId === CASH_SHARE)]).toEqual([28, 100, false]);
		expect(fundCharges(kit(undefined, fund, parts).b, '2027-01').reduce((s, c) => s + c.amount, 0)).toBe(10_000);
	});
	it('всички са освободени: разходът е само за касата и се казва', () => {
		const k = kit(both, {}, () => FREE);
		k.exp('eq', 2900);
		expect(chargesForMonth(k.b, '2027-01')).toEqual([]);
		expect(checks(k.b)[0].text).toContain('няма участващи');
	});
});

describe('етаж, който не плаща категория (RG-45)', () => {
	it('двете правила са отделни', () => {
		const run = (s: SharesSettings) => {
			const k = kit(s);
			k.exp('lift', 2900);
			const x = chargesForMonth(k.b, '2027-01');
			return [x.filter((c) => c.unitId).length, x[0].totalWeight, x.find((c) => c.unitId === CASH_SHARE)?.weight];
		};
		expect(run({ exempt: 'others', excluded: 'others' })).toEqual([25, 25, undefined]);
		expect(run({ exempt: 'cash', excluded: 'others' })).toEqual([25, 26, 1]);
		expect(run({ exempt: 'others', excluded: 'cash' })).toEqual([25, 28, 3]);
		expect(run(both)).toEqual([25, 29, 4]);
	});
	it('категория само за гаражи не оставя дял на апартаментите за касата', () => {
		const k = kit(both, {}, (n) => (n > 26 ? { kind: 'garage', exempt: undefined } : {}));
		k.run({ t: 'put', c: 'categories', r: { id: 'g', name: 'Ток гаражи', method: 'equal', onlyKinds: ['garage'] } });
		k.exp('g', 300);
		expect([...of(k.b).entries()]).toEqual([['u27', 100], ['u28', 100], ['u29', 100]]);
	});
});

describe('смяна и архив', () => {
	it('важи от избран месец, а старите месеци не се променят', () => {
		const k = kit();
		k.exp('eq', 2900);
		k.exp('eq', 2900, '2027-02');
		const shares = changeShares(k.b.settings.shares, both, '2027-02', '2027-01');
		expect(k.run({ t: 'settings', settings: { shares } })).toBeNull();
		expect(['2027-01', '2027-02'].map((m) => sharesAt(k.b.settings, m).exempt)).toEqual(['others', 'cash']);
		expect(['2027-01', '2027-02'].map((m) => cashShare(chargesForMonth(k.b, m)))).toEqual([0, 100]);
		expect(replay(toEntries(k.ops.map((op) => ({ op, text: '' }))))).toEqual(k.b);
	});
	it('приключеният месец пази и дела на касата', () => {
		const k = kit(both);
		k.exp('eq', 2900);
		expect(k.run({ t: 'close', month: '2027-01', at: '2027-02-01T12:00:00', charges: chargesForMonth(k.b, '2027-01') })).toBeNull();
		k.run({ t: 'settings', settings: { shares: changeShares(k.b.settings.shares, { exempt: 'others' }, '2027-01', '2027-01') } });
		expect(cashShare(chargesForMonth(k.b, '2027-01'))).toBe(100);
		expect(checks(k.b)).toEqual([]);
	});
});

describe('излишният цент (RG-47)', () => {
	it('не се пада все на първите имоти', () => {
		const units = Array.from({ length: 28 }, (_, i) => [i + 1, 1] as const);
		const sum = new Map<number, number>();
		for (let i = 0; i < 280; i++) for (const [u, c] of allocate(5227, units, turnOf(`x_${i * 7919}`))) sum.set(u, (sum.get(u) ?? 0) + c);
		const v = [...sum.values()];
		expect(v.reduce((s, x) => s + x, 0)).toBe(5227 * 280);
		// Преди всичките 280 излишни цента отиваха при първите 19 имота.
		expect(Math.max(...v) - Math.min(...v)).toBeLessThan(80);
	});
	it('за една и съща сметка дяловете са винаги едни и същи', () => {
		const w = [['а', 1], ['б', 1], ['в', 1]] as const;
		expect([...allocate(100, w, 1)]).toEqual([['а', 33], ['б', 34], ['в', 33]]);
		expect([...allocate(100, w, 4)]).toEqual([...allocate(100, w, 1)]);
		expect([...allocate(100, w)]).toEqual([['а', 34], ['б', 33], ['в', 33]]);
		expect(turnOf('x_1')).toBe(turnOf('x_1'));
	});
	it('по-големият остатък има предимство пред реда', () => {
		for (const turn of [0, 1, 2]) expect([...allocate(100, [['а', 1], ['б', 2], ['в', 3]], turn).values()]).toEqual([17, 33, 50]);
	});
});

describe('фондът по идеални части, но не под минимума (чл. 50, ал. 2, т. 1; RG-149)', () => {
	const wage = { minWage: { '2027': 62_000 } };
	const part = (n: number) => ({ idealPart: n === 1 ? 50 : n === 2 ? undefined : 2 });
	const fund = (floor?: true) => fundCharges(kit(undefined, { ...wage, fund: { method: 'idealParts', amount: 20_000, floor } }, part).b, '2027-01');
	it('който е под 6,20\u00a0€, плаща 6,20\u00a0€; който е над, плаща по дела си', () => {
		const by = new Map(fund(true).map((c) => [c.unitId, c]));
		// 26 имота по 2 и един с 50: общо 102 части.
		expect(by.get('u1')).toMatchObject({ amount: 9804, weight: 50 });
		expect(by.get('u1')!.floor).toBeUndefined();
		expect(by.get('u3')).toMatchObject({ amount: 620, floor: true, weight: 2 });
		expect(by.get('u2')).toMatchObject({ amount: 620, floor: true });
		expect(by.has('u29')).toBe(false);
	});
	it('без избора всичко е, както досега', () => {
		const list = fund();
		expect(list.reduce((s, c) => s + c.amount, 0)).toBe(20_000);
		expect(list.some((c) => c.unitId === 'u2')).toBe(false);
	});
});

describe('животните се броят само където законът казва (чл. 51, ал. 7; RG-151)', () => {
	it('при отметнато „без животните“ тежестта е само от хората', () => {
		const k = kit(undefined, {}, (n) => (n === 1 ? { residents: 2, pets: 2 } : {}));
		k.exp('people', 3100);
		expect(of(k.b).get('u1')).toBe(400);
		k.run({ t: 'put', c: 'categories', r: { id: 'people', name: 'Почистване', method: 'perResident', noPets: true } });
		// 27 имота по един човек и един с двама: 29 части.
		expect(chargesForMonth(k.b, '2027-01').find((c) => c.unitId === 'u1')).toMatchObject({ weight: 2, totalWeight: 29 });
	});
	it('„по закона“ сам познава за какво плащат', () => {
		expect(['Ток общи части', 'Почистване', 'Поддръжка на асансьора', 'Вода', 'Отопление'].every(petsPay)).toBe(true);
		expect(['Други', 'Портиер', 'Управление', 'Застраховка', 'Ремонт на входната врата'].some(petsPay)).toBe(false);
		expect(lawful({ name: 'Портиер', method: 'equal' })).toMatchObject({ method: 'perResident', noPets: true });
		expect(lawful({ name: 'Почистване', method: 'equal' }).noPets).toBeUndefined();
		expect(lawful({ name: 'Други', method: 'idealParts' }).noPets).toBeUndefined();
	});
});

describe('бележките в „Проверки“ (RG-160)', () => {
	it('една и съща за цяла година е един ред', () => {
		const k = kit();
		k.run({ t: 'put', c: 'categories', r: { id: 'gar', name: 'Ток гаражи', method: 'equal', onlyKinds: ['garage'] } });
		for (let m = 1; m <= 12; m++) k.run({ t: 'put', c: 'expenses', r: { id: `g${m}`, month: `2027-${String(m).padStart(2, '0')}`, categoryId: 'gar', amount: 100, scope: { level: 'all' }, paid: { from: 'cash' } } });
		const list = checks(k.b).map((x) => x.text);
		expect(list).toHaveLength(1);
		expect(list[0]).toContain('„Ток гаражи“ (януари–декември 2027 г.) няма участващи имоти');
	});
	it('платеното от фонд „Ремонт“ не се дели и не е грешка, и когато месецът е приключен', () => {
		const k = kit();
		k.run({ t: 'put', c: 'expenses', r: { id: 'f1', month: '2027-01', categoryId: 'eq', amount: 5000, scope: { level: 'all' }, paid: { from: 'fund' } } });
		expect(checks(k.b)).toEqual([]);
		k.run({ t: 'close', month: '2027-01', at: '2027-02-01T10:00:00.000Z', charges: chargesForMonth(k.b, '2027-01') });
		expect(checks(k.b)).toEqual([]);
	});
});

describe('проверка на архив (RG-148)', () => {
	const closed = (change: (amount: number, unit: string) => number) => {
		const k = kit();
		k.exp('eq', 2800);
		const charges = chargesForMonth(k.b, '2027-01').map((c) => ({ ...c, amount: change(c.amount, c.unitId) }));
		k.run({ t: 'close', month: '2027-01', at: '2027-02-01T10:00:00.000Z', charges });
		return { k, entries: toEntries(k.ops.map((op) => ({ op, text: '' }))) };
	};
	it('истинската история е чиста', () => expect(audit(closed((a) => a).entries)).toEqual([]));
	it('преместени пари между имоти се виждат, макар сборът да се връзва', () => {
		const { k, entries } = closed((a, u) => (u === 'u1' ? 1000 : u === 'u2' ? -800 : a));
		expect(checks(k.b)).toEqual([]);
		expect(audit(entries)).toEqual(['януари 2027 г.: Ап. 1: 10,00\u00a0€ вместо 1,00\u00a0€; Ап. 2: −8,00\u00a0€ вместо 1,00\u00a0€']);
	});
	it('самопроверката хваща дялове, които не правят сметката', () => {
		expect(checks(closed((a, u) => (u === 'u1' ? 500 : a)).k.b).map((i) => i.text)).toEqual(['„Ток общи части“ (януари 2027 г.): дяловете не се връзват със сумата.']);
	});
	it('презаписано плащане и запис в приключен месец се виждат', () => {
		const { entries } = closed((a) => a);
		const pay = (amount: number): Op => ({ t: 'put', c: 'payments', r: { id: 'p1', unitId: 'u1', date: '2027-02-03', amount, method: 'cash', receipt: 1 } });
		const late: Op = { t: 'put', c: 'expenses', r: { id: 'x9', month: '2027-01', categoryId: 'eq', amount: 100, scope: { level: 'all' }, paid: { from: 'cash' } } };
		const odd = audit([...entries, ...toEntries([{ op: pay(5000), text: '' }, { op: pay(100), text: '' }, { op: late, text: '' }], entries.length + 1)]);
		expect(odd).toHaveLength(2);
		expect(odd.join()).toContain('Плащане не се променя');
		expect(odd.join()).toContain('е приключен');
	});
	it('дробни центове и непознати имоти не се приемат изобщо', () => {
		const { k } = closed((a) => a);
		const c = k.b.closures[0].charges;
		const op = (charges: unknown): Op => ({ t: 'close', month: '2027-01', at: '', charges } as Op);
		expect(badClosing(k.b, op(c))).toBe(false);
		for (const bad of [{ amount: 1.5 }, { amount: '100' }, { unitId: 'няма' }, { month: '2027-02' }, { weight: null }]) expect(badClosing(k.b, op([{ ...c[0], ...bad }, ...c.slice(1)])), JSON.stringify(bad)).toBe(true);
		expect(badClosing(k.b, op([null]))).toBe(true);
	});
});

describe('от извлечение: дробно число става точни центове', () => {
	it('закръглява, а не реже', () => {
		expect([1.15, 8.2, 4.35, 19.99, 0.29, -57.6, 1234.56].map(cents)).toEqual([115, 820, 435, 1999, 29, -5760, 123456]);
	});
});
