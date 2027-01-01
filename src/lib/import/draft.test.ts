import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { accounts, chargesNow, cashOnHand } from '../core/ledger.ts';
import { apply } from '../core/ops.ts';
import type { Book } from '../core/types.ts';
import { doubts, flags } from './doubts.ts';
import { addRow, along, clearColumns, drop, edit, editMany, emptyDraft, field, hasEdits, openFile, rebase, restore, setField, shown, take, toFloors, view, type Draft, type View } from './draft.ts';
import { COLUMNS, importBook, type SheetName } from './importer.ts';
import { context, refOf } from '../ui/review/fields.ts';
import { mergeBook } from './merge.ts';
import { readXlsx, type Cell, type Sheet } from './xlsx.ts';

const TODAY = '2026-12-22';
type Over = Partial<Record<SheetName, Cell[][]>>;
const raw = (over: Over = {}, fields: Record<string, Cell> = {}): Sheet[] => {
	const base: Over = {
		Сграда: Object.entries({ Име: 'Проба', 'Първи месец': '2026-10', 'Пари в касата в началото': 100, ...fields }),
		Входове: [['Блок 1', 'А'], ['Блок 1', 'Б']],
		Обекти: [['Блок 1', 'А', 1, 'Апартамент', 1, 50, null, 2], ['Блок 1', 'А', 2, 'Апартамент', 2, 40, null, 1], ['Блок 1', 'Б', 1, 'Апартамент', 1, 40, null, 1], ['Блок 1', 'А', 'Г1', 'Гараж', 0, null, null, null, null, null, null, 'Не', '2']],
		Хора: [['Блок 1', 'А', 1, 'Измислен Човек', null, '0888 000 001'], ['Блок 1', 'Б', 1, 'Друг Измислен', null, '0888 000 002']],
		'Начални салда': [['Блок 1', 'А', 2, 12.5]],
		Категории: [['Ток', 'По равно на имот', 'Апартамент', 'А/1, А/2'], ['Почистване', 'По равно на имот', 'Апартамент']],
		Освобождавания: [['Блок 1', 'А', 2, 'Почистване, Ток']],
		Разходи: [['2026-10', 'Ток', 10], ['2026-11', 'Ток', 12], ['2026-11', 'Почистване', 20]],
		Плащания: [[{ date: '2026-10-05' }, null, 'А', 1, 30], [{ date: '2026-11-05' }, null, 'А', 2, 15], [{ date: '2026-11-06' }, null, null, 'Б/1', 5]],
		...over
	};
	return Object.entries(COLUMNS).map(([name, cols]) => ({ name, rows: [[...cols], ...(base[name as SheetName] ?? [])] }));
};
const open = (sheets = raw()) => {
	const base = openFile(sheets, TODAY);
	return { base, v: view(base, emptyDraft(), TODAY) };
};
const again = (v: View, draft: Draft) => view(v.base, draft, TODAY);
const row = (v: View, s: SheetName, i: number) => v.rows[s][i];
const errors = (v: View) => v.result.issues.filter((i) => i.level === 'error').map((i) => i.text);
/** Книгата без случайния номер на общия собственик. */
const plain = (b: Book | null) => JSON.parse(JSON.stringify(b, (k, x) => (k === 'owner' ? !!x : x)));
const sums = (b: Book) => [cashOnHand(b), ...[...accounts(b, chargesNow(b)).values()].map((a) => a.balance)];
const made = (r: { items: Array<{ op: Parameters<typeof apply>[1] }> }) => r.items.reduce<Book | null>((b, x) => apply(b, x.op), null)!;

describe('преглед преди внасяне (RG-117)', () => {
	it('без поправки книгата е същата, каквато е от файла', () => {
		for (const sheets of [raw(), raw({ Входове: [], Категории: [], Разходи: [['2026-10', 'Асансьор', 10]] }), readXlsx(new Uint8Array(readFileSync('static/shablon/domovapp-primer-popalnen.xlsx')))]) {
			const { v } = open(sheets);
			const straight = importBook(sheets, TODAY);
			expect(errors(v)).toEqual(straight.issues.filter((i) => i.level === 'error').map((i) => i.text));
			expect(plain(v.result.book)).toMatchObject({ ...plain(straight.book), categories: expect.anything(), expenses: expect.anything(), units: expect.anything() });
			expect(sums(v.result.book!)).toEqual(sums(straight.book!));
			expect(v.result.book!.units.map((u) => u.id)).toEqual(straight.book!.units.map((u) => u.id));
			expect(v.result.book!.expenses.map((e) => e.id)).toEqual(straight.book!.expenses.map((e) => e.id));
		}
	});
	it('всяка клетка се вижда така, както се въвежда', () => {
		expect(shown(12.5, 'Сума (€)')).toBe('12,50');
		expect(shown('20.5', 'Сума (€)')).toBe('20,50');
		expect(shown('1,234', 'Сума (€)')).toBe('1,234');
		expect(shown({ date: '2026-12-05' }, 'Дата')).toBe('2026-12-05');
		expect(shown('декември 2026', 'Месец')).toBe('2026-12');
		expect(shown('скоро', 'Месец')).toBe('скоро');
		expect(shown({ percent: 1.25 }, 'Ид. части (%)')).toBe('1,25');
		expect(shown('ап.', 'Вид')).toBe('Апартамент');
	});
	it('етаж, сума и име се сменят, а сборовете се преизчисляват', () => {
		let { v } = open();
		v = again(v, edit(v, row(v, 'Обекти', 0), 'Етаж', '3'));
		v = again(v, edit(v, row(v, 'Разходи', 0), 'Сума (€)', '30,01'));
		v = again(v, edit(v, row(v, 'Хора', 0), 'Име', 'Поправено Име'));
		const b = v.result.book!;
		expect(b.units[0]).toMatchObject({ floor: 3, contact: { name: 'Поправено Име' } });
		expect(b.expenses[0].amount).toBe(3001);
		expect(b.expenses.reduce((s, e) => s + e.amount, 0)).toBe(6201);
		expect(row(v, 'Разходи', 0).was.get('Сума (€)')).toBe('10,00');
		expect(errors(v)).toEqual([]);
	});
	it('етажите се подреждат наведнъж: сменя се само каквото е преместено (RG-132)', () => {
		let { v } = open();
		const [one, two] = v.result.book!.units;
		v = again(v, toFloors(v, [{ id: one.id, floor: 4 }, { id: 'няма', floor: 9 }]));
		expect(v.result.book!.units.map((u) => u.floor)).toEqual([4, two.floor, 1, 0]);
		expect([...v.touched]).toContain(one.id);
		expect(row(v, 'Обекти', 1).was.size).toBe(0);
		expect(errors(v)).toEqual([]);
	});
	it('кои имоти плащат категория, се избира от всички входове и сгради', () => {
		const two = raw({
			Входове: [['Блок 1', 'А'], ['Блок 2', 'А']],
			Обекти: [['Блок 1', 'А', 1, 'Апартамент', 1], ['Блок 1', 'А', 2, 'Апартамент', 2], ['Блок 2', 'А', 1, 'Апартамент', 1]],
			Хора: [], 'Начални салда': [], Освобождавания: [], Плащания: [], Разходи: [['2026-10', 'Ток', 10]],
			Категории: [['Ток', 'По равно на имот']]
		});
		for (const [sheets, pick] of [[raw(), [0, 2, 3]], [two, [1, 2]]] as const) {
			let { v } = open(sheets);
			const units = v.rows.Обекти;
			const ids = pick.map((i) => units[i].id);
			v = again(v, edit(v, row(v, 'Категории', 0), 'Само за имоти', pick.map((i) => refOf(context(v), units[i])).join(', ')));
			expect(errors(v)).toEqual([]);
			expect(v.result.book!.categories[0].onlyUnits).toEqual(ids);
			v = again(v, edit(v, row(v, 'Категории', 0), 'Само за имоти', ''));
			expect(v.result.book!.categories[0].onlyUnits).toBeUndefined();
		}
	});
	it('връщането на старата стойност не е поправка', () => {
		let { v } = open();
		v = again(v, edit(v, row(v, 'Обекти', 0), 'Етаж', '3'));
		expect(hasEdits(v.draft)).toBe(true);
		v = again(v, edit(v, row(v, 'Обекти', 0), 'Етаж', '1'));
		expect(hasEdits(v.draft)).toBe(false);
		expect(edit(v, row(v, 'Обекти', 0), 'Етаж', '1')).toBe(v.draft);
	});
	it('новият номер на имот стига до хората, плащанията, гаража му и категориите', () => {
		let { v } = open();
		const before = sums(v.result.book!);
		v = again(v, edit(v, row(v, 'Обекти', 1), 'Имот №', '2А'));
		v = again(v, edit(v, row(v, 'Обекти', 2), 'Имот №', '7'));
		expect(errors(v)).toEqual([]);
		expect(sums(v.result.book!)).toEqual(before);
		expect(row(v, 'Обекти', 3).get('Общ собственик с имот')).toBe('2А');
		expect(row(v, 'Категории', 0).get('Само за имоти')).toBe('А/1, А/2А');
		expect(v.unitOf(row(v, 'Плащания', 2))).toBe(row(v, 'Обекти', 2));
	});
	it('ново име на вход, сграда и категория се пренася навсякъде', () => {
		let { v } = open();
		const before = sums(v.result.book!);
		v = again(v, edit(v, row(v, 'Входове', 0), 'Вход', 'Първи'));
		v = again(v, edit(v, row(v, 'Входове', 0), 'Сграда', 'Моят блок'));
		v = again(v, edit(v, row(v, 'Категории', 0), 'Категория', 'Ток стълбище'));
		expect(errors(v)).toEqual([]);
		expect(v.result.book!.buildings.map((b) => b.name)).toEqual(['Моят блок']);
		expect(v.result.book!.entrances.map((e) => e.name)).toEqual(['Първи', 'Б']);
		expect(row(v, 'Освобождавания', 0).get('От какво')).toBe('Почистване, Ток стълбище');
		expect(sums(v.result.book!)).toEqual(before);
	});
	it('махнат имот си отива с хората, салдото и плащанията и се връща с тях', () => {
		let { v } = open();
		const before = sums(v.result.book!);
		const flat = row(v, 'Обекти', 1);
		expect(along(v, flat).map((r) => r.sheet)).toEqual(['Начални салда', 'Освобождавания', 'Плащания']);
		v = again(v, drop(v, [flat]));
		expect(errors(v)).toEqual([]);
		expect(v.result.book!.units.map((u) => u.number)).toEqual(['1', '1', 'Г1']);
		expect(v.result.book!.payments).toHaveLength(2);
		expect(row(v, 'Категории', 0).get('Само за имоти')).toBe('А/1');
		v = again(v, restore(v, row(v, 'Обекти', 1)));
		expect(v.result.book!.payments).toHaveLength(3);
		expect(v.result.book!.units).toHaveLength(4);
		v = open().v;
		expect(sums(v.result.book!)).toEqual(before);
	});
	it('махната категория си отива със сметките', () => {
		let { v } = open();
		v = again(v, drop(v, [row(v, 'Категории', 0)]));
		expect(errors(v)).toEqual([]);
		expect(v.result.book!.expenses.map((e) => e.amount)).toEqual([2000]);
		expect(row(v, 'Освобождавания', 0).get('От какво')).toBe('Почистване');
	});
	it('махането на повторен имот или категория не взима сметките на другия', () => {
		let { v } = open(raw({ Обекти: [['Блок 1', 'А', 1, 'Апартамент', 1], ['Блок 1', 'А', 2, 'Апартамент', 1], ['Блок 1', 'А', 1, 'Апартамент', 4], ['Блок 1', 'Б', 1, 'Апартамент', 1]], Категории: [['Ток', 'По равно на имот'], ['Почистване', 'По равно на имот'], ['Ток', 'По брой живущи']] }));
		expect(errors(v)).toHaveLength(2);
		expect(v.unitOf(row(v, 'Плащания', 0))).toBe(row(v, 'Обекти', 0));
		expect(along(v, row(v, 'Обекти', 2))).toEqual([]);
		v = again(v, drop(v, [row(v, 'Обекти', 2), row(v, 'Категории', 2)]));
		expect(errors(v)).toEqual([]);
		expect([v.result.book!.expenses.length, v.result.book!.payments.length]).toEqual([3, 3]);
	});
	it('добавят се имот, сметка и плащане', () => {
		let { v } = open();
		let a = addRow(v, 'Обекти', { Сграда: 'Блок 1', Вход: 'Б', 'Имот №': '2', Вид: 'Апартамент', Етаж: '2' });
		v = again(v, a.draft);
		a = addRow(v, 'Разходи', { Месец: '2026-10', Категория: 'Ток', 'Сума (€)': '5' });
		v = again(v, a.draft);
		a = addRow(v, 'Плащания', { Дата: '2026-12-01', Вход: 'Б', 'Имот №': '2', 'Сума (€)': '4,50' });
		v = again(v, a.draft);
		expect(errors(v)).toEqual([]);
		expect([v.result.book!.units.length, v.result.book!.expenses.length, v.result.book!.payments.length]).toEqual([5, 4, 4]);
		const mine = v.rows.Плащания.find((r) => r.key === a.key)!;
		expect(mine.added).toBe(true);
		v = again(v, drop(v, [mine]));
		expect(v.result.book!.payments).toHaveLength(3);
	});
	it('цяла колона се изчиства наведнъж', () => {
		let { v } = open();
		v = again(v, clearColumns(v, 'Хора', ['Телефон', 'Имейл']));
		expect(v.result.book!.units.map((u) => u.contact?.phone)).toEqual([undefined, undefined, undefined, undefined]);
		expect(v.result.book!.units[0].contact?.name).toBe('Измислен Човек');
	});
	it('настройките се поправят и дробите на идеалните части не се разбъркват', () => {
		let { v } = open(raw({ Входове: [['Блок 1', 'А']], Обекти: [[null, null, 1, 'Апартамент', 1, 50, 0.6], [null, null, 2, 'Апартамент', 2, 50, 0.4]], Хора: [], 'Начални салда': [], Категории: [['Ток', 'По равно на имот']], Освобождавания: [], Разходи: [], Плащания: [] }));
		expect(row(v, 'Обекти', 0).get('Ид. части (%)')).toBe('60');
		v = again(v, edit(v, row(v, 'Обекти', 0), 'Ид. части (%)', '59,5'));
		expect(v.result.book!.units.map((u) => u.idealPart)).toEqual([59.5, 40]);
		v = again(v, setField(v, 'Пари в касата в началото', '250,10'));
		v = again(v, setField(v, 'Адрес', 'ул. Измислена 1'));
		expect(v.result.book!.settings).toMatchObject({ openingCash: 25010, address: 'ул. Измислена 1' });
		expect(field(v, 'Пари в касата в началото')).toBe('250,10');
	});
	it('„Информация“ не влиза в запазеното: там понякога има пароли', () => {
		const { base, v } = open(raw({ Информация: [['Парола', 'Измислен сайт', 'тайна-123']] }));
		expect(JSON.stringify(base)).not.toContain('тайна-123');
		expect(base.notes.length).toBe(2);
		expect(errors(v)).toEqual([]);
	});
	it('нова основа пази поправките на същите редове, дори да са се преместили', () => {
		const { base: old, v: first } = open();
		let v = first;
		v = again(v, editMany(v, [[row(v, 'Обекти', 0), 'Етаж', '4'], [row(v, 'Хора', 0), 'Име', 'Х'], [row(v, 'Разходи', 1), 'Сума (€)', '13']]));
		v = again(v, drop(v, [row(v, 'Разходи', 2)]));
		const base = openFile(raw({ Хора: [['Блок 1', 'А', 1, 'Нов Списък']], Разходи: [['2026-10', 'Почистване', 1], ['2026-10', 'Ток', 10], ['2026-11', 'Ток', 12], ['2026-11', 'Почистване', 20]] }), TODAY);
		const d = rebase(base, v.draft, old, TODAY);
		expect(Object.keys(d.cells)).toEqual(['Обекти|n2|Етаж', 'Разходи|n4|Сума (€)']);
		expect(view(base, d, TODAY).result.book!.expenses.map((e) => e.amount)).toEqual([100, 1000, 1300]);
	});
});

describe('повторно внасяне след поправки (RG-119)', () => {
	let { v } = open();
	const first = v;
	v = again(v, edit(v, row(v, 'Разходи', 0), 'Сума (€)', '11'));
	v = again(v, edit(v, row(v, 'Обекти', 1), 'Имот №', '2А'));
	v = again(v, edit(v, row(v, 'Плащания', 1), 'Сума (€)', '16'));
	v = again(v, drop(v, [row(v, 'Разходи', 2)]));
	v = again(v, addRow(v, 'Разходи', { Месец: '2026-10', Категория: 'Ток', 'Сума (€)': '10' }).draft);
	const book = made(v.result);
	it('поправеният ред е същият запис, а добавен със старите думи е друг', () => {
		expect(book.expenses.find((e) => e.id === first.result.book!.expenses[0].id)?.amount).toBe(1100);
		expect(new Set(book.expenses.map((e) => e.id)).size).toBe(3);
	});
	it('същият файл пак не повтаря и не връща поправеното', () => {
		const m = mergeBook(book, open().v.result, TODAY);
		expect(m.count).toMatchObject({ added: 0, payments: 0, fixed: 0 });
		// Махнатият ред е във файла, затова пак се предлага: човекът решава.
		expect(m.count.expenses).toBe(1);
		expect(m.book.expenses.find((e) => e.id === first.result.book!.expenses[0].id)?.amount).toBe(1100);
		expect(m.book.units.map((u) => u.number)).toEqual(book.units.map((u) => u.number));
		expect(m.differ).toBe(2);
	});
	it('имот, поправен в прегледа, не се връща към файла; „Вземи от файла“ го прави нарочно', () => {
		let w = open().v;
		w = again(w, edit(w, row(w, 'Обекти', 0), 'Етаж', '5'));
		w = again(w, edit(w, row(w, 'Хора', 0), 'Телефон', ''));
		const b = made(w.result);
		const fresh = open().v;
		const m = mergeBook(b, fresh.result, TODAY);
		const one = row(fresh, 'Обекти', 0);
		expect(m.book.units[0]).toMatchObject({ floor: 5 });
		expect(m.book.units[0].contact?.phone).toBeUndefined();
		expect(m.rows.get(one.id!)).toMatchObject({ state: 'same', changes: [{ what: 'етаж', from: '5', to: '1' }, { what: 'контакт' }] });
		const x = again(fresh, take(fresh, [one]));
		expect(mergeBook(b, x.result, TODAY, x.touched).book.units[0]).toMatchObject({ floor: 1, contact: { phone: '0888 000 001' } });
	});
	it('поправка в прегледа сменя вече внесеното: сметката на място, плащането със сторно', () => {
		let w = open().v;
		w = again(w, edit(w, row(w, 'Разходи', 1), 'Сума (€)', '13'));
		w = again(w, edit(w, row(w, 'Плащания', 0), 'Сума (€)', '31'));
		w = again(w, drop(w, [row(w, 'Разходи', 2)]));
		const m = mergeBook(book, w.result, TODAY, w.touched);
		expect(m.count.fixed).toBe(2);
		const bill = w.result.book!.expenses.find((e) => e.amount === 1300)!;
		expect(m.rows.get(bill.id)).toMatchObject({ state: 'changed', changes: [{ what: 'сума', from: '12,00\u00a0€', to: '13,00\u00a0€' }] });
		expect(m.book.payments.filter((p) => p.reversed)).toHaveLength(1);
		expect(m.book.payments.filter((p) => !p.reversed).map((p) => p.amount).sort()).toEqual([1600, 3100, 500]);
		const twice = mergeBook(m.book, w.result, TODAY, w.touched);
		expect(twice.items).toEqual([]);
	});
});

describe('„Проверете това“ (RG-118)', () => {
	it('намира излишното и сбърканото и води до реда', () => {
		const { v } = open(raw({
			Обекти: [['Блок 1', 'А', 1, 'Апартамент', null, 50, null, 2], ['Блок 1', 'А', 2, 'Апартамент', -1, 40, null, 11], ['Блок 1', 'Б', 'Общо', 'Апартамент', 1]],
			Хора: [['Блок 1', 'А', 1, 'Измислен Човек', null, '088', 'грешен']],
			'Начални салда': [],
			Категории: [['Ток', 'По равно на имот']],
			Освобождавания: [],
			Разходи: [['2026-10', 'Ток', 10], ['2026-11', 'Ток', 12], ['2026-12', 'Ток', 11], ['2026-12', 'Ток', 1200, null, null, 'втора']],
			Плащания: [[{ date: '2027-10-05' }, null, 'А', 1, 30]]
		}));
		const got = flags(v, TODAY).map((f) => `${f.row?.sheet} ${f.row?.n}: ${f.text}`);
		for (const x of ['Обекти 4: „Общо“ прилича', 'Обекти 2: Няма етаж', 'Обекти 3: Етаж -1', 'Обекти 3: 11 живущи', 'Обекти 2: Телефонът „088“', 'Обекти 2: Имейлът', 'Разходи 5: 1200,00\u00a0€', 'Плащания 2: ']) expect(got.some((g) => g.startsWith(x)), x).toBe(true);
	});
	it('всички на етаж 1 се казва веднъж, а гаражът без етаж отива под земята (RG-158, RG-159)', () => {
		const many = Array.from({ length: 9 }, (_, i) => ['Блок 1', 'А', i + 1, 'Апартамент', i % 2 ? 1 : null, 50, null, 2]);
		const { v } = open(raw({ Обекти: [...many, ['Блок 1', 'А', 'Г1', 'Гараж'], ['Блок 1', 'А', 'С1', 'Мазе']], Хора: [], 'Начални салда': [], Освобождавания: [], Плащания: [] }));
		expect(v.result.book!.units.slice(-2).map((u) => u.floor)).toEqual([0, -1]);
		const about = flags(v, TODAY).filter((f) => /етаж/i.test(f.text)).map((f) => f.text);
		expect(about).toEqual(['вх. А: всички 9 имота са на етаж 1. Подредете ги наведнъж от „Етажи“ под сградата.']);
	});
	it('начална каса, която не отговаря на пренесеното (RG-161)', () => {
		const start = (cash: number) => doubts(open(raw({
			Сграда: [['Име', 'Измислен'], ['Първи месец', '2026-01'], ['Пари в касата в началото', cash]],
			'Начални салда': [['Блок 1', 'А', 1, 50, null], ['Блок 1', 'А', 2, null, 20], ['Блок 1', 'Б', 1, null, 10]]
		})).v, TODAY).map((f) => f.text).filter((x) => x.startsWith('Парите в касата в началото'));
		expect(start(-20)).toEqual([]);
		expect(start(426.35)[0]).toContain('426,35\u00a0€, а пренесеното по имотите прави общо −20,00\u00a0€');
	});
	it('каса с минус се казва', () => {
		const { v } = open(raw({ Плащания: [], Разходи: [['2026-10', 'Ток', 130.5]] }));
		expect(doubts(v, TODAY).map((f) => f.text)[0]).toContain('Касата излиза с минус: −30,50\u00a0€');
	});
	it('„Вярно е“ маха съмнението, но не и грешката', () => {
		let { v } = open(raw({ Разходи: [['2026-10', 'Няма такава', 5], ['2026-11', 'Ток', 10], ['2026-11', 'Ток', 10]] }));
		const all = flags(v, TODAY);
		const [bad, twin] = [all.find((f) => f.level === 'error')!, all.find((f) => /прилича на ред/.test(f.text))!];
		expect(bad.row).toBe(row(v, 'Разходи', 0));
		v = again(v, { ...v.draft, right: { [bad.id]: true, [twin.id]: true } });
		const left = flags(v, TODAY);
		expect(left.some((f) => f.id === bad.id)).toBe(true);
		expect(left.some((f) => f.id === twin.id)).toBe(false);
	});
	it('чистият пример няма за какво да се съмняваме', () => {
		const { v } = open(readXlsx(new Uint8Array(readFileSync('static/shablon/domovapp-primer-popalnen.xlsx'))));
		expect(doubts(v, '2027-04-10')).toEqual([]);
	});
});
