import { describe, expect, it } from 'vitest';
import { findTable, guessCols, readMovements } from '../import/statement.ts';
import { readFile } from '../import/read.ts';
import { attach, detach } from '../store/people.ts';
import { context, decide, movementState, planExact, planImport, suggest, waiting } from './bank.ts';
import { accounts, cashByHolder, chargesNow } from './ledger.ts';
import { apply, bankUse, check, replay, type Op } from './ops.ts';
import { findCodes, findTypo, isIban, isPrefix, newPrefix, plainCode, transferQr } from './paycode.ts';
import { newUnit, setupOps, toEntries } from './setup.ts';
import type { Book, Holder, Movement } from './types.ts';

const IBAN = 'BG80BNBG96611020345678';
const TODAY = '2027-03-20';
const BANK: Holder = { id: 'bank', name: 'Сметка на входа', bank: { iban: IBAN, title: 'ЕС бл. 7', owner: 'condo' } };

function run(book: Book, ...ops: Op[]): Book {
	for (const op of ops) {
		const err = check(book, op, TODAY);
		if (err) throw new Error(err);
		book = apply(book, op);
	}
	return book;
}
/** Вход с 6 апартамента и гараж; всеки дължи по 10 € от сметка за 60 €. Ап. 1 и гаражът са на един собственик. */
function start(auto = true): Book {
	const ops = setupOps({
		settings: { name: 'бл. 7', startMonth: '2027-01', openingCash: 0, fund: { method: 'off', amount: 0 }, minWage: {} },
		buildings: [{ name: 'Блок', entrances: [{ name: 'А', from: 1, to: 6, floors: 3, firstFloor: 1, extra: { garage: 1 } }] }]
	}).map((x) => x.op);
	let b = ops.reduce<Book | null>((x, op) => apply(x, op), null)!;
	const [u1, garage] = [b.units[0], b.units[6]];
	const cat = b.categories[0];
	b = run(
		b,
		{ t: 'put', c: 'units', r: { ...u1, owner: 'o1', opening: 0 } },
		{ t: 'put', c: 'units', r: { ...garage, owner: 'o1', opening: -500 } },
		{ t: 'put', c: 'categories', r: { ...cat, onlyKinds: ['apartment'] } },
		{ t: 'put', c: 'expenses', r: { id: 'x1', month: '2027-02', categoryId: cat.id, amount: 6000, scope: { level: 'all' }, paid: { from: 'cash' } } },
		{ t: 'settings', settings: { holders: [{ id: 'main', name: 'Домоуправител' }, BANK], pay: { on: true, prefix: 'K7M3', auto } } }
	);
	return b;
}
const id = (b: Book, no: string) => b.units.find((u) => u.number === no)!.id;
const code = (b: Book, no: string) => b.payCodes[id(b, no)];
let n = 0;
const move = (amount: number, text?: string, x: Partial<Movement> = {}): Movement => ({ id: `m${++n}`, holder: 'bank', date: '2027-03-05', amount, text, ...x });
const sug = (b: Book, m: Movement) => suggest(b, m, context(b, TODAY));
const lines = (b: Book, m: Movement) => {
	const d = sug(b, m).decision;
	return d?.as === 'payment' ? d.lines.map((l) => [b.units.find((u) => u.id === l.unitId)!.number, l.amount]) : null;
};

describe('код за плащане (RG-68)', () => {
	it('всеки имот има свой код и той не се сменя', () => {
		const b = start();
		expect(code(b, '1')).toMatch(/^K7M3-01-\d\d$/);
		expect(code(b, 'Г1')).toMatch(/^K7M3-01T-\d\d$/);
		expect(new Set(Object.values(b.payCodes)).size).toBe(7);
		const was = code(b, '3');
		const u = b.units.find((x) => x.number === '3')!;
		const later = run(b, { t: 'put', c: 'units', r: { ...u, number: '33' } }, { t: 'put', c: 'units', r: newUnit(u.entranceId, '3', 5) });
		expect(later.payCodes[u.id]).toBe(was);
		expect(code(later, '3')).not.toBe(was);
		expect(check(later, { t: 'settings', settings: { pay: { on: true, prefix: 'A2A2', auto: true } } })).toContain('не се сменят');
	});
	it('два входа с еднакви номера и „7А“ имат различни кодове', () => {
		let b = setupOps({ settings: { name: 'x', startMonth: '2027-01', openingCash: 0, fund: { method: 'off', amount: 0 }, minWage: {}, pay: { on: true, prefix: 'K7M3', auto: true } }, buildings: [{ name: 'Б', entrances: ['А', 'Б'].map((name) => ({ name, from: 1, to: 3, floors: 1, firstFloor: 1 })) }] }).reduce<Book | null>((x, { op }) => apply(x, op), null)!;
		b = apply(b, { t: 'put', c: 'units', r: newUnit(b.entrances[0].id, '3А', 1) });
		expect(new Set(Object.values(b.payCodes)).size).toBe(7);
	});
	it('чете се на кирилица, с интервали, малки букви и без тирета', () => {
		const b = start();
		const c = code(b, '4');
		for (const t of [c, `вноска ${c.toLowerCase()} март`, c.replace(/-/g, ' '), c.replace(/-/g, ''), c.replace('K', 'К').replace('M', 'М')]) expect(findCodes(b, t).map((x) => x.unitId)).toEqual([id(b, '4')]);
		expect(findCodes(b, `${c}, ${code(b, 'Г1')}`).map((x) => x.unitId)).toEqual([id(b, '4'), id(b, 'Г1')]);
		expect(findCodes(b, 'вноска за март')).toEqual([]);
	});
	it('една сгрешена или разменена цифра не минава за друг имот, а се познава като грешка', () => {
		const b = start();
		const all = Object.entries(b.payCodes);
		for (const [unitId, c] of all) {
			const s = plainCode(c);
			for (let i = 0; i < s.length; i++) {
				for (const x of '0123456789AEKMT') if (x !== s[i]) expect(findCodes(b, s.slice(0, i) + x + s.slice(i + 1)).filter((f) => f.unitId !== unitId)).toEqual([]);
				if (s[i] !== s[i + 1] && i + 1 < s.length) expect(findCodes(b, s.slice(0, i) + s[i + 1] + s[i] + s.slice(i + 2))).toEqual([]);
			}
		}
		const s = code(b, '4');
		expect(findTypo(b, `вноска ${s.replace('K7', 'K8')}`)).toBe(id(b, '4'));
		expect(findTypo(b, 'вноска за асансьора')).toBeNull();
	});
	it('началото на кодовете е само от безопасни знаци', () => {
		for (let i = 0; i < 200; i++) expect(isPrefix(newPrefix())).toBe(true);
	});
	it('IBAN и QR за превод', () => {
		expect(isIban('BG80 BNBG 9661 1020 3456 78')).toBe(true);
		expect(isIban('BG81BNBG96611020345678')).toBe(false);
		expect(isIban('BG80')).toBe(false);
		expect(transferQr({ title: 'ЕС бл. 7', iban: 'BG80 BNBG 9661 1020 3456 78', amount: 1205, text: 'K7M3-07-42' })).toBe(`BCD\n002\n1\nSCT\n\nЕС бл. 7\n${IBAN}\nEUR12.05\n\n\nK7M3-07-42`);
		expect(transferQr({ title: 'x', iban: IBAN, text: 'y' }).split('\n')[7]).toBe('');
	});
});

describe('разпознаване (RG-70)', () => {
	it('верен код и точна сума е сигурно; друга сума чака', () => {
		const b = start();
		expect(sug(b, move(1000, `Вноска ${code(b, '3')}`)).why).toBe('exact');
		const other = move(5000, code(b, '3'));
		expect(sug(b, other).why).toBe('amount');
		expect(lines(b, other)).toEqual([['3', 5000]]);
	});
	it('годишната вноска също е точна сума, но само докато не е внесена', () => {
		let b = start();
		b = run(b, { t: 'settings', settings: { annual: { occupied: 7000, empty: 3500, dueMonth: 6 } } });
		expect(sug(b, move(7000, code(b, '3'))).why).toBe('exact');
		b = run(b, { t: 'put', c: 'payments', r: { id: 'p1', unitId: id(b, '3'), date: '2027-03-01', amount: 5000, method: 'cash', receipt: 1 } });
		expect(sug(b, move(2000, code(b, '3'))).why).toBe('exact');
		expect(sug(b, move(7000, code(b, '3'))).why).toBe('amount');
	});
	it('един код за целия дълг на собственика се разделя между имотите му', () => {
		const b = start();
		const m = move(1500, code(b, '1'));
		expect(sug(b, m).why).toBe('exact');
		expect(lines(b, m)).toEqual([['1', 1000], ['Г1', 500]]);
	});
	it('няколко кода: по написаните суми, по дълговете или чака', () => {
		const b = start();
		const [c2, c3] = [code(b, '2'), code(b, '3')];
		const stated = move(4250, `${c2} 30 ${c3} 12,50`);
		expect(sug(b, stated).why).toBe('exact');
		expect(lines(b, stated)).toEqual([['2', 3000], ['3', 1250]]);
		expect(sug(b, move(2000, `${c2} ${c3}`)).why).toBe('exact');
		const rest = move(2600, `${c2} ${c3}`);
		expect(sug(b, rest).why).toBe('many');
		expect(lines(b, rest)).toEqual([['2', 1600], ['3', 1000]]);
	});
	it('без верен код само предлага: номер, предишен платец, име, сума', () => {
		let b = start();
		expect(sug(b, move(1000, 'вноска ап. 5'))).toMatchObject({ why: 'number' });
		expect(lines(b, move(1000, 'Апартамент №5 март'))).toEqual([['5', 1000]]);
		expect(sug(b, move(1000, code(b, '5').replace('K7', 'K1'))).why).toBe('typo');
		const first = move(2000, code(b, '6'), { payer: 'pX' });
		b = run(b, { t: 'put', c: 'movements', r: first });
		b = run(b, ...(decide(b, first, sug(b, first).decision!) as Op[]));
		expect(sug(b, move(777, 'март', { payer: 'pX' }))).toMatchObject({ why: 'payer' });
		b = { ...b, units: b.units.map((u) => (u.number === '2' ? { ...u, contact: { name: 'Петър Примеров' } } : u)) };
		expect(lines(b, move(900, 'вноска', { name: 'ПРИМЕРОВ ПЕТЪР' }))).toEqual([['2', 900]]);
		expect(sug(b, move(1000, 'вноска')).why).toBe('none');
		expect(sug(b, move(12345, 'нещо')).why).toBe('none');
	});
	it('излезли пари: чакаща сметка, теглене, такса', () => {
		let b = start();
		const cat = b.categories[0].id;
		b = run(b, { t: 'put', c: 'expenses', r: { id: 'x2', month: '2027-03', categoryId: cat, amount: 4211, scope: { level: 'all' }, unpaid: true, paid: { from: 'cash' } } });
		const m = move(-4211, 'Фактура 77');
		expect(sug(b, m)).toEqual({ why: 'bill', decision: { as: 'bill', expenseId: 'x2' } });
		b = run(b, { t: 'put', c: 'movements', r: m });
		b = run(b, ...(decide(b, m, { as: 'bill', expenseId: 'x2' }) as Op[]));
		expect(b.expenses.find((e) => e.id === 'x2')).toMatchObject({ paidOn: '2027-03-05', paid: { from: 'cash', holder: 'bank' }, bank: m.id });
		expect(cashByHolder(b).get('bank')).toBe(-4211);
		expect(sug(b, move(-5000, 'Теглене от банкомат')).decision).toEqual({ as: 'transfer', holder: 'main' });
		expect(sug(b, move(-250, 'Такса обслужване'))).toEqual({ why: 'fee' });
	});
});

describe('внасяне и записване (RG-69, RG-71)', () => {
	it('„влизат сами“: точните се записват, другите чакат; второ внасяне не дублира', () => {
		let b = start(true);
		const list = [move(1000, code(b, '2')), move(1000, code(b, '3')), move(3300, code(b, '4')), move(1000, 'вноска ап. 5'), move(700, 'стар', { date: '2026-12-30' })];
		const p = planImport(b, list, context(b, TODAY));
		expect(p).toMatchObject({ added: 4, known: 0, early: 1, exact: 2 });
		b = run(b, ...p.items.map((i) => i.op));
		expect(b.payments.map((x) => [x.method, x.holder, x.receipt])).toEqual([['bank', 'bank', 1], ['bank', 'bank', 2]]);
		expect(waiting(b)).toHaveLength(2);
		expect(planImport(b, list, context(b, TODAY))).toMatchObject({ added: 0, known: 4, exact: 0 });
	});
	it('две плащания от един имот: второто вече не е точният дълг и чака', () => {
		const b = start(true);
		expect(planImport(b, [move(1000, code(b, '2')), move(1000, code(b, '2'))], context(b, TODAY)).exact).toBe(1);
	});
	it('„всичко чака“: нищо не влиза само, а „Потвърди точните“ записва само точните', () => {
		let b = start(false);
		const p = planImport(b, [move(1000, code(b, '2')), move(999, code(b, '3'))], context(b, TODAY));
		expect(p).toMatchObject({ added: 2, exact: 0 });
		b = run(b, ...p.items.map((i) => i.op));
		expect(b.payments).toHaveLength(0);
		b = run(b, ...planExact(b, context(b, TODAY)).map((i) => i.op));
		expect(b.payments).toHaveLength(1);
		expect(waiting(b)).toHaveLength(1);
	});
	it('едно движение не се записва два пъти; сторното го връща в чакащите', () => {
		let b = start();
		const m = move(1000, code(b, '2'));
		b = run(b, { t: 'put', c: 'movements', r: m });
		const ops = decide(b, m, { as: 'payment', lines: [{ unitId: id(b, '2'), amount: 1000 }] }) as Op[];
		const again = decide(b, m, { as: 'income', kind: 'other' }) as Op[];
		b = run(b, ...ops);
		expect(movementState(b, m)).toBe('done');
		expect(check(b, again[0], TODAY)).toContain('вече е записано');
		expect(check(b, { t: 'del', c: 'movements', id: m.id }, TODAY)).toContain('вече е записано');
		expect(check(b, { t: 'put', c: 'movements', r: { ...m, ignored: 'грешка' } }, TODAY)).toContain('вече е записано');
		b = run(b, { t: 'reverse', id: b.payments[0].id, reason: 'грешен имот', at: 'x' });
		expect(movementState(b, m)).toBe('waiting');
		expect(bankUse(b, m.id)).toBe(0);
		b = run(b, ...again);
		expect(cashByHolder(b).get('bank')).toBe(1000);
	});
	it('не е за входа; сумите по имоти трябва да излизат', () => {
		let b = start();
		const m = move(1000, 'грешка');
		b = run(b, { t: 'put', c: 'movements', r: m });
		expect(decide(b, m, { as: 'payment', lines: [{ unitId: id(b, '2'), amount: 900 }] })).toContain('цялата сума');
		expect(decide(b, m, { as: 'ignore', reason: ' ' })).toBe('Нужна е причина.');
		b = run(b, ...(decide(b, m, { as: 'ignore', reason: 'сбъркан превод' }) as Op[]));
		expect(movementState(b, b.movements[0])).toBe('ignored');
		expect(cashByHolder(b).get('bank')).toBe(0);
	});
	it('приключен месец: не влиза само, а записът е в първия отворен ден', () => {
		let b = start();
		for (const month of ['2027-01', '2027-02']) b = run(b, { t: 'close', month, at: '2027-03-10T10:00:00Z', charges: [] });
		const m = move(1000, code(b, '2'), { date: '2027-02-27' });
		const p = planImport(b, [m], context(b, TODAY));
		expect(p.exact).toBe(0);
		b = run(b, ...p.items.map((i) => i.op));
		b = run(b, ...(decide(b, m, { as: 'payment', lines: [{ unitId: id(b, '2'), amount: 1000 }] }) as Op[]));
		expect(b.payments[0]).toMatchObject({ date: '2027-03-01', note: 'по банка на 27.02.2027' });
	});
	it('без банкова сметка модулът не се включва; сметка с движения не се маха', () => {
		let b = start();
		const none = apply(b, { t: 'settings', settings: { holders: [{ id: 'main', name: 'Д' }], pay: undefined } });
		expect(check(none, { t: 'settings', settings: { pay: { on: true, prefix: 'K7M3', auto: true } } })).toContain('банковата сметка');
		expect(check(b, { t: 'settings', settings: { holders: [{ ...BANK, bank: { ...BANK.bank!, iban: 'BG00' } }] } })).toContain('IBAN');
		b = run(b, { t: 'put', c: 'movements', r: move(1, 'x') });
		expect(check(b, { t: 'settings', settings: { holders: [{ id: 'main', name: 'Д' }] } })).toContain('не може да се махне');
	});
	it('основанието и името стоят извън историята', () => {
		const m = move(1000, 'вноска Иван', { name: 'Иван Примеров' });
		const { items, people } = detach([{ op: { t: 'put', c: 'movements', r: m } as Op, text: 'x' }]);
		expect(JSON.stringify(items)).not.toContain('Иван');
		const b = attach(replay(toEntries([...setupOps({ settings: start().settings, buildings: [], categories: [] }), ...items])), people)!;
		expect(b.movements[0]).toMatchObject({ text: 'вноска Иван', name: 'Иван Примеров' });
	});
	it('плащане от банката влиза в личната сметка като всяко друго', () => {
		let b = start(true);
		b = run(b, ...planImport(b, [move(1000, code(b, '2'))], context(b, TODAY)).items.map((i) => i.op));
		expect(accounts(b, chargesNow(b, new Date(`${TODAY}T12:00:00`))).get(id(b, '2'))!.balance).toBe(0);
	});
});

describe('извлечение (RG-69)', () => {
	const csv = (s: string) => readFile('izvlechenie.csv', new TextEncoder().encode(s));
	const read = (s: string) => {
		const f = findTable(csv(s))!;
		return { f, ...readMovements(f, 'bank', 'K7M3') };
	};
	it('дебит и кредит в две колони, заглавие след шапката, итог накрая', () => {
		const { list, bad } = read('Извлечение по сметка;;;;;\nТитуляр: ЕС бл. 7;;;;;\nДата;Вальор;Основание;Контрагент;Дебит;Кредит\n05.03.2027;05.03.2027;Вноска K7M3-07-42;Иван Примеров;;1 010,50\n06.03.2027;06.03.2027;Такса;;2,40;\nОбщо;;;;2,40;1 010,50\n');
		expect(list.map((m) => [m.date, m.amount, m.text, m.name])).toEqual([['2027-03-05', 101050, 'Вноска K7M3-07-42', 'Иван Примеров'], ['2027-03-06', -240, 'Такса', undefined]]);
		expect(bad.filter((b) => b.why !== 'date')).toEqual([]);
	});
	it('една сума със знак, на английски, с час', () => {
		const { list } = read('Date,Description,Counterparty,Counterparty IBAN,Amount,Currency,Balance\n2027-03-05 14:05:11,"K7M3 07 42, march",IVAN PRIMEROV,BG80BNBG96611020345678,10.00,EUR,210.00\n2027-03-06,Fee,,,-1.20,EUR,208.80\n2027-03-07,x,,,5.00,USD,1\n');
		expect(list.map((m) => m.amount)).toEqual([1000, -120]);
		expect(list[0].payer).toMatch(/^p\w+$/);
		expect(JSON.stringify(list)).not.toContain('BNBG9661');
	});
	it('една сума без знак и колона Дт/Кт', () => {
		const { list } = read('Дата;Сума;Дт/Кт;Пояснения;Още пояснения\n05/03/2027;10,00;Кт;ап. 7;март\n05/03/2027;3,00;Дт;такса;\n');
		expect(list.map((m) => [m.amount, m.text])).toEqual([[1000, 'ап. 7 март'], [-300, 'такса']]);
	});
	it('същото извлечение дава същите движения, а две еднакви плащания са две', () => {
		const s = 'Дата;Основание;Сума\n05.03.2027;вноска;10\n05.03.2027;вноска;10\n';
		const [a, b] = [read(s).list, read(s).list];
		expect(a.map((m) => m.id)).toEqual(b.map((m) => m.id));
		expect(new Set(a.map((m) => m.id)).size).toBe(2);
	});
	it('непозната колона се посочва веднъж и се помни', () => {
		const s = 'Колона 1;Колона 2;Колона 3\n05.03.2027;вноска;10,00\n';
		const f = findTable(csv(s))!;
		expect(guessCols(f.rows[f.head])).toEqual(['skip', 'skip', 'skip']);
		const again = findTable(csv(s), { [f.key]: ['date', 'text', 'amount'] })!;
		expect(again.known).toBe(true);
		expect(readMovements(again, 'bank', 'K7M3').list).toHaveLength(1);
	});
	it('CSV от български Excel (Windows-1251)', () => {
		const enc = (s: string) => new Uint8Array([...s].map((c) => (c >= 'А' && c <= 'я' ? c.charCodeAt(0) - 0x410 + 0xc0 : c.charCodeAt(0))));
		const f = findTable(readFile('a.csv', enc('Дата;Основание;Сума\r\n05.03.2027;вноска;10,00\r\n')))!;
		expect(readMovements(f, 'bank', 'K7M3').list[0]).toMatchObject({ amount: 1000, text: 'вноска' });
	});
});
