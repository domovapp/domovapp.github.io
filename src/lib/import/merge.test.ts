import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { accounts, allCharges, cashOnHand } from '../core/ledger.ts';
import { fixOps } from '../core/fix.ts';
import { apply, check, replay } from '../core/ops.ts';
import { MIN_WAGE, setupOps, toEntries } from '../core/setup.ts';
import type { Book, Expense, Payment } from '../core/types.ts';
import { COLUMNS, importBook, type ImportResult } from './importer.ts';
import { isFresh, mergeBook } from './merge.ts';
import { readXlsx, type Cell } from './xlsx.ts';

const TODAY = '2026-12-22';
type Over = Partial<Record<keyof typeof COLUMNS, Cell[][]>>;
const file = (over: Over = {}, fields: Record<string, Cell> = {}): ImportResult => {
	const base: Over = {
		Сграда: Object.entries({ Име: 'От файла', 'Първи месец': '2026-10', 'Пари в касата в началото': 100, 'Делът на освободен имот': 'От касата', ...fields }),
		Входове: [['Блок 1', 'А']],
		Обекти: [[null, null, 1, 'Апартамент', 1, 51.5, 60, 3], [null, null, 2, 'Апартамент', 2, 40, 40], [null, null, 'Г1', 'Гараж', 0, null, null, null, null, null, null, 'Не', 2]],
		Хора: [[null, null, 1, 'Измислен Човек', null, '0888 000 001', null, 'Да']],
		'Начални салда': [[null, null, 1, 12.5, null], [null, null, 2, null, 7]],
		Категории: [['Ток', 'По равно на имот', 'Апартамент'], ['Почистване', 'По равно на имот', 'Апартамент']],
		Освобождавания: [[null, null, 2, 'Почистване', null, null, null]],
		Разходи: [['2026-10', 'Ток', 10.01], ['2026-11', 'Ток', 12.01], ['2026-11', 'Почистване', 20]],
		Плащания: [[{ date: '2026-10-05' }, null, null, 1, 30], [{ date: '2026-11-05' }, null, null, 2, 15]],
		...over
	};
	return importBook(Object.entries(COLUMNS).map(([name, cols]) => ({ name, rows: [[...cols], ...(base[name as keyof typeof COLUMNS] ?? [])] })), TODAY);
};
/** Сградата, както я прави „Нова етажна собственост“. */
const made = (to = 2): Book =>
	replay(toEntries(setupOps({ settings: { name: 'На ръка', theme: 'blue', startMonth: '2026-12', openingCash: 0, fund: { method: 'off', amount: 0 }, minWage: { ...MIN_WAGE } }, buildings: [{ name: 'Моят блок', entrances: [{ name: 'Б', from: 1, to, floors: 1, firstFloor: 1 }] }] })))!;
const say = (m: { issues: Array<{ level: string; text: string }> }, level: string) => m.issues.filter((i) => i.level === level).map((i) => i.text);
const unit = (b: Book, n: string) => b.units.find((u) => u.number === n)!;
const balances = (b: Book) => b.units.map((u) => accounts(b, allCharges(b, '2026-12')).get(u.id)!.balance);

describe('внасяне в създадена сграда (RG-104)', () => {
	const old = made();
	const m = mergeBook(old, file(), TODAY);
	it('не прави втора сграда: имотите остават същите, а новите се добавят', () => {
		expect(say(m, 'error')).toEqual([]);
		expect(m.ok).toBe(true);
		expect(m.book.buildings).toEqual(old.buildings);
		expect(m.book.entrances).toEqual(old.entrances);
		expect(m.book.units.map((u) => u.number)).toEqual(['1', '2', 'Г1']);
		expect(unit(m.book, '1').id).toBe(unit(old, '1').id);
		expect(m.count).toEqual({ added: 1, changed: 2, expenses: 3, payments: 2, known: 0, fixed: 0 });
	});
	it('името и цветът са от сградата, а началото и парите от файла', () => {
		expect(m.book.settings).toMatchObject({ name: 'На ръка', theme: 'blue', startMonth: '2026-10', openingCash: 10000, shares: { exempt: 'cash', excluded: 'others' } });
	});
	it('взема всичко за имота: етаж, площ, живущи, контакт, салдо, собственик, освобождаване', () => {
		expect(unit(m.book, '1')).toMatchObject({ floor: 1, areaM2: 51.5, idealPart: 60, residents: 3, opening: -1250, contact: { name: 'Измислен Човек', phone: '0888 000 001' } });
		const [two, garage] = [unit(m.book, '2'), unit(m.book, 'Г1')];
		expect(two).toMatchObject({ floor: 2, opening: 700, owner: garage.owner, excludedFrom: [m.book.categories.find((c) => c.name === 'Почистване')!.id] });
		expect(garage.participates).toBe(false);
	});
	it('обичайните категории, които файлът няма, отпадат', () => expect(m.book.categories.map((c) => c.name).sort()).toEqual(['Почистване', 'Ток']));
	it('сметките са същите, каквито биха били в нова сграда', () => {
		const alone = file().book!;
		expect(balances(m.book)).toEqual(balances(alone));
		expect(cashOnHand(m.book)).toBe(cashOnHand(alone));
	});
	it('празна клетка не изтрива въведеното', () => {
		const b = apply(old, { t: 'put', c: 'units', r: { ...unit(old, '2'), id: 'u2', number: '9', residents: 4, areaM2: 77, contact: { name: 'Друг', email: 'a@example.com' } } });
		const r = mergeBook(b, file({ Обекти: [[null, null, 9, null, 3]], Хора: [[null, null, 9, null, null, '0888 000 009']], 'Начални салда': [], Освобождавания: [], Плащания: [] }), TODAY);
		expect(say(r, 'error')).toEqual([]);
		expect(unit(r.book, '9')).toMatchObject({ floor: 3, residents: 4, areaM2: 77, contact: { name: 'Друг', email: 'a@example.com', phone: '0888 000 009' } });
		expect(say(r, 'warn').some((x) => x.includes('Ап. 1, Ап. 2'))).toBe(true);
	});
	it('работи и с попълнения пример в сграда с два входа', () => {
		const sample = importBook(readXlsx(new Uint8Array(readFileSync('static/shablon/domovapp-primer-popalnen.xlsx'))), TODAY);
		const again = mergeBook(sample.book!, sample, TODAY);
		expect(again.items).toEqual([]);
		expect(say(again, 'error')).toEqual([]);
	});
});

describe('повторно внасяне (RG-104, RG-105)', () => {
	const one = mergeBook(made(), file(), TODAY).book;
	it('същият файл не прави нищо', () => {
		const r = mergeBook(one, file(), TODAY);
		expect(isFresh(one)).toBe(false);
		expect(r.items).toEqual([]);
		expect(r.count.known).toBe(5);
	});
	it('поправеното в програмата не се връща и не се повтаря', () => {
		const x = one.expenses[0] as Expense;
		const p = one.payments[0] as Payment;
		let b = one;
		for (const op of [...(fixOps(b, 'expenses', { ...x, amount: 1100 }, 'грешна сума', '2026-12-22T10:00:00Z') as []), ...(fixOps(b, 'payments', { ...p, date: '2026-10-09' }, 'грешна дата', '2026-12-22T10:00:00Z') as [])]) {
			expect(check(b, op, TODAY)).toBeNull();
			b = apply(b, op);
		}
		const r = mergeBook(b, file(), TODAY);
		expect(r.items).toEqual([]);
		expect(r.book.expenses[0].amount).toBe(1100);
	});
	it('нов ред във файла влиза, а друга сума за същата сметка се казва', () => {
		const r = mergeBook(one, file({ Разходи: [['2026-10', 'Ток', 10.01], ['2026-11', 'Ток', 13.01], ['2026-11', 'Почистване', 20], ['2026-12', 'Ток', 5]] }), TODAY);
		expect(r.count).toMatchObject({ expenses: 2, payments: 0 });
		expect(say(r, 'warn').filter((x) => x.includes('Ще станат две сметки'))).toHaveLength(1);
	});
	it('два еднакви реда са две сметки, и не стават четири', () => {
		const twice = file({ Разходи: [['2026-10', 'Ток', 10], ['2026-10', 'Ток', 10]] });
		const b = mergeBook(made(), twice, TODAY).book;
		expect(b.expenses).toHaveLength(2);
		expect(mergeBook(b, twice, TODAY).items).toEqual([]);
	});
	it('зает номер на разписка се сменя', () => {
		const r = mergeBook(one, file({ Плащания: [[{ date: '2026-12-01' }, null, null, 1, 5, null, null, null, null, 1]] }), TODAY);
		expect(r.book.payments.map((p) => p.receipt)).toEqual([1, 2, 3]);
		expect(say(r, 'warn').some((x) => x.includes('Разписка № 1 вече я има'))).toBe(true);
	});
	it('в сграда със сметки правилата остават, а началото може само да се премести назад', () => {
		const same = mergeBook(one, file({ Категории: [['Ток', 'По идеални части'], ['Почистване', 'По равно на имот', 'Апартамент']] }, { 'Пари в касата в началото': 50 }), TODAY);
		expect(same.items).toEqual([]);
		expect(say(same, 'warn').join()).toMatch(/Начинът на делене[^]*Парите в касата|Парите в касата[^]*Начинът на делене/);
		const back = mergeBook(one, file({}, { 'Първи месец': '2026-09', 'Пари в касата в началото': 50 }), TODAY);
		expect(back.book.settings).toMatchObject({ startMonth: '2026-09', openingCash: 5000 });
	});
	it('приключен месец не се променя: грешка, без запис', () => {
		const closed = apply(one, { t: 'close', month: '2026-10', at: '2026-11-01T00:00:00Z', charges: [] });
		const r = mergeBook(closed, file({ Разходи: [['2026-10', 'Почистване', 3]], 'Начални салда': [[null, null, 1, 1, null]] }), TODAY);
		expect(r.ok).toBe(false);
		expect(say(r, 'error')[0]).toContain('приключен');
		expect(unit(r.book, '1').opening).toBe(-1250);
	});
	it('файл само за един вход не разпределя сметките между всички', () => {
		const b = apply(one, { t: 'put', c: 'entrances', r: { id: 'e2', buildingId: one.buildings[0].id, name: 'В' } });
		const r = mergeBook(b, file({ Входове: [['Моят блок', 'Б']], Разходи: [['2026-12', 'Ток', 9]] }), TODAY);
		expect(r.book.expenses.at(-1)!.scope).toEqual({ level: 'entrance', id: one.entrances[0].id });
	});
});

it('две внасяния на един файл дават еднакви сметки до цент (RG-105)', () => {
	const many = () => file({ Обекти: Array.from({ length: 29 }, (_, i) => [null, null, i + 1, 'Апартамент', 1]), Хора: [], 'Начални салда': [], Освобождавания: [], Плащания: [], Разходи: Array.from({ length: 36 }, (_, i) => [`2026-1${i % 3}`, 'Ток', 13.37 + i]) });
	expect(balances(many().book!)).toEqual(balances(many().book!));
	expect(new Set(many().book!.expenses.map((x) => x.id)).size).toBe(36);
});
