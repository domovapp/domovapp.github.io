import { strToU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import { accounts, allCharges } from '../core/ledger.ts';
import { importBook } from './importer.ts';
import { decode, parseCsv, parseHtml, readFile, readText } from './read.ts';
import { bodyStart, categoriesIn, compareBalances, compareDues, firstMonth, guess, guessExempt, hasBalances, hasExtras, headMonth, lastMonth, parseAmount, parseUnit, translate, type MigrationOptions, type Table } from './tables.ts';
import type { Cell } from './xlsx.ts';

const TODAY = '2026-12-22';
const opt = (o: Partial<MigrationOptions> = {}): MigrationOptions => ({ name: 'Тест', startMonth: '2026-12', cash: 0, fund: { method: 'off', amount: 0, separate: false, opening: 0 }, entrance: 'А', methods: {}, today: TODAY, ...o });
const table = (rows: Cell[][], id = 't') => guess(rows, `${id}.xlsx`, id, 2026);
const run = (tables: Table[], o: Partial<MigrationOptions> = {}) => {
	const t = translate(tables, opt(o));
	return { ...t, r: importBook(t.sheets, TODAY) };
};
const errs = (x: ReturnType<typeof run>) => [...x.notes.filter((n) => n.level === 'error').map((n) => n.text), ...x.r.issues.filter((i) => i.level === 'error').map((i) => i.text)];
const csv = (s: string) => parseCsv(s);

describe('четене на чужди файлове (RG-43)', () => {
	it('CSV: ; или табулация, кавички, нов ред в клетка, запетая като десетичен знак', () => {
		expect(csv('Имот;Име;Сума\r\n1;"Име ""с кавички""; и точка";7,50\n2;"два\nреда";8')).toEqual([['Имот', 'Име', 'Сума'], ['1', 'Име "с кавички"; и точка', '7,50'], ['2', 'два\nреда', '8']]);
		expect(csv('Имот\tСума\n1\t7,50')).toEqual([['Имот', 'Сума'], ['1', '7,50']]);
		expect(csv('sep=,\nИмот,Сума\n1,"7,50"')[1]).toEqual(['1', '7,50']);
	});
	it('Windows-1251 и UTF-16 се познават', () => {
		expect(decode(new Uint8Array([0xc8, 0xec, 0xee, 0xf2]))).toBe('Имот');
		expect(decode(new Uint8Array([0xff, 0xfe, 0x18, 0x04]))).toBe('И');
		expect(readFile('a.csv', strToU8('Имот;Дължи\n1;5'))[0].rows).toHaveLength(2);
	});
	it('„.xls“, който е HTML таблица', () => {
		const html = '<html><style>td{}</style><table><tr><th colspan="2">Справка</th></tr><tr><td>Имот<td>Дължи&nbsp;&euro;</tr><tr><td>Ап.&#32;1</td><td>7,50</td></tr></table>';
		expect(parseHtml(html)[0]).toEqual([['Справка', null], ['Имот', 'Дължи €'], ['Ап. 1', '7,50']]);
		expect(readFile('x.xls', strToU8(html))[0].rows).toHaveLength(3);
	});
	it('стар .xls, PDF, .ods и снимка казват какво да се направи', () => {
		expect(() => readFile('a.xls', new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]))).toThrow('.xlsx');
		expect(() => readFile('a.pdf', strToU8('%PDF-1.7'))).toThrow('PDF');
		expect(() => readFile('a.jpg', new Uint8Array([0xff, 0xd8, 0xff, 0, 0, 1]))).toThrow('не е таблица');
		expect(() => readFile('a.csv', strToU8('  \n'))).toThrow('празен');
	});
});

describe('разпознаване', () => {
	it('номера на имоти, както ги пишат хората', () => {
		const f = (s: Cell) => {
			const u = parseUnit(s);
			return u && [u.entrance, u.number, u.kind].filter(Boolean).join(' ');
		};
		expect(['Ап. 11', 'ап.11', 'Апартамент № 11', '11', '11а', 'Г1', 'Гараж 3', 'Паркомясто 4', 'Магазин 1', 'Мазе № 2', 'Вход А, ап. 7', 'вх.Б ап.7', 'А-7', 'А/7', 'Офис 2'].map(f)).toEqual([
			'11 apartment', '11 apartment', '11 apartment', '11', '11А', 'Г1', 'Г3 garage', 'П4 parking', 'М1 shop', 'С2 storage', 'А 7 apartment', 'Б 7 apartment', 'А 7', 'А 7', 'О2 office'
		]);
		expect([f(7), f('Общо'), f(null), f(2.5)]).toEqual(['7', null, null, null]);
	});
	it('суми във всякакъв запис', () => {
		expect(['7,91\u00a0€', '1 234,50', '1.234,50', '1,234.50', '-5', '−5', '(12,00)', '20 лв.', '-', 7.5].map(parseAmount)).toEqual([7.91, 1234.5, 1234.5, 1234.5, -5, -5, -12, 20, 0, 7.5]);
		expect(['много', '', '1.2.3', null].map(parseAmount)).toEqual([null, null, null, null]);
	});
	it('месеци в заглавията', () => {
		expect(['Май', 'май 2026', 'Яну.', 'Септ 25', '05.2026', '2026-05', { date: '2026-05-01' }].map((c) => headMonth(c as Cell, 2026))).toEqual(['2026-05', '2026-05', '2026-01', '2025-09', '2026-05', '2026-05', '2026-05']);
		expect(['Общо', 'Имот', 'ма', 5, null].map((c) => headMonth(c as Cell, 2026))).toEqual([null, null, null, null, null]);
	});
	it('кое каква таблица е, и под заглавни редове с името на сградата', () => {
		const t = table([['ЕС „Пример“'], [null], ['Обект', 'Собственик', 'Телефон', 'Стари задължения', 'Общо дължимо'], ['Ап. 1', 'Иван Примеров', '0000', 5, 12.5]]);
		expect([t.kind, t.head, t.cols]).toEqual(['units', 2, ['number', 'name', 'phone', '', 'owes']]);
		expect(table([['Дата', 'Имот', 'Платена сума', 'Начин на плащане'], ['5.12.2026', 1, 5, 'в брой']]).kind).toBe('payments');
		expect(table([['Дата', 'Категория', 'Сума', 'Описание', 'Доставчик', 'Фонд'], ['5.12.2026', 'Ток', 5]]).kind).toBe('expenses');
		expect(table([['Разход', 'Януари', 'Февруари', 'Март'], ['Ток', 5, 5, 5], ['Почистване', 5, 5, 5]]).kind).toBe('gridExp');
		expect(table([['Ап.', 'Януари', 'Февруари', 'Март'], [1, 5, 5, 5], [2, 5, 5, 5]]).kind).toBe('gridPay');
		expect(table([['Телефони'], ['Асансьор', '0000']]).kind).toBe('skip');
	});
});

describe('от други приложения', () => {
	it('списък с имоти като в Property-Manager: вход, етаж, обитатели, контакт', () => {
		const x = run([
			table(csv('Име на собствеността;Вход;Етаж;Номер;Идеални части;Квадратура;Брой обитатели;Брой домашни любимци;Лице за контакт;Телефон за контакт;Имейл за контакт\nАпартамент 1;А;1;1;40;60;2;1;Иван Примеров;0000 1;a@example.com\nГараж 1;А;Партер;1;10;18;0;0;Иван Примеров;;\nАпартамент 1;Б;2;1;50;75;3;0;;;'))
		]);
		expect(errs(x)).toEqual([]);
		expect(x.r.book!.units.map((u) => [u.number, u.kind, u.floor, u.residents, u.pets, u.idealPart, u.areaM2, u.contact?.name])).toEqual([
			['1', 'apartment', 1, 2, 1, 40, 60, 'Иван Примеров'],
			['Г1', 'garage', 1, 0, 0, 10, 18, 'Иван Примеров'],
			['1', 'apartment', 2, 3, 0, 50, 75, undefined]
		]);
		expect(x.r.book!.entrances.map((e) => e.name)).toEqual(['А', 'Б']);
	});
	it('втора справка с дълговете допълва същите имоти', () => {
		const x = run([
			table([['Имот', 'Живущи'], [1, 2], [2, 1], ['Гараж 1', 0]], 'imoti'),
			table([['Обект', 'Дължимо'], ['Ап. 1', '12,50\u00a0€'], ['Ап. 2', 0], ['Гараж 1', 3], ['Общо', 15.5]], 'dalg'),
			{ ...table([['Обект', 'Салдо'], ['Ап. 2', 8]], 'saldo'), minus: 'owes' as const }
		]);
		expect(errs(x)).toEqual([]);
		expect(x.r.book!.units.map((u) => [u.number, u.opening])).toEqual([['1', -1250], ['2', 800], ['Г1', -300]]);
	});
	it('матрица с „Нач.“ и „Пл.“ под всеки месец: внася се само платеното', () => {
		const t = table([['Обект', 'Октомври', null, 'Ноември', null, 'Общо', null], [null, 'Нач.', 'Пл.', 'Нач.', 'Пл.', 'Нач.', 'Пл.'], ['Ап. 1', 10, 10, 11, 5, 21, 15], ['Ап. 2', 10, null, 11, 21, 21, 21], ['Общо', 20, 10, 22, 26, 42, 36]]);
		expect([t.kind, bodyStart(t), t.cols]).toEqual(['gridPay', 2, ['number', '', 'm:2026-10', '', 'm:2026-11', '', '']]);
		expect(firstMonth([t])).toBe('2026-10');
		const x = run([t], { startMonth: '2026-10' });
		expect(errs(x)).toEqual([]);
		expect(x.r.book!.payments.map((p) => [p.date, p.amount])).toEqual([['2026-10-31', 1000], ['2026-11-30', 500], ['2026-11-30', 2100]]);
		expect(x.notes.map((n) => n.text).join()).toMatch(/взети от плащанията.*няма сметки/s);
	});
	it('сметки и плащания: категориите се създават, фондът, доставчикът и начинът се пазят', () => {
		const e = table([['Дата', 'Категория', 'Сума', 'Описание', 'Доставчик', 'Фонд'], ['05.11.2026', 'Почистване', '40,00', 'ноември', 'Примерна фирма', 'ЕС'], ['12.11.2026', 'Ремонт на покрив', 200, null, null, 'ФРО']], 'razhodi');
		const p = table([['Дата', 'Обект', 'Сума', 'Начин', 'Документ'], ['6.11.2026', 'Ап. 1', 20, 'Банков превод'], ['6.11.2026', 'Ап. 2', 20, 'Каса']], 'plashtania');
		expect(categoriesIn([e, p])).toEqual(['Почистване', 'Ремонт на покрив']);
		const x = run([e, p], { startMonth: '2026-11', cash: 50000, fund: { method: 'fixed', amount: 300, separate: false, opening: 30000 }, methods: { Почистване: 'equal' } });
		expect(errs(x)).toEqual([]);
		const b = x.r.book!;
		expect(b.categories.map((c) => c.method)).toEqual(['equal', 'idealParts']);
		expect(b.expenses.map((y) => [y.month, y.paidOn, y.amount, y.paid.from, y.note])).toEqual([['2026-11', '2026-11-05', 4000, 'cash', 'ноември, Примерна фирма'], ['2026-11', '2026-11-12', 20000, 'fund', undefined]]);
		expect(b.payments.map((y) => y.method)).toEqual(['bank', 'cash']);
		expect(accounts(b, allCharges(b, '2026-11')).get(b.units[0].id)!.charged).toBe(2000);
	});
	it('сметки по месеци от своя таблица', () => {
		const t = table([['Разходи', 'ноември 2026', 'декември 2026', 'Общо'], ['Ток', '7,50', '8,10', '15,60'], ['Почистване', 40, 40, 80], ['Общо', 47.5, 48.1, 95.6]]);
		const x = run([table([['Ап.', 'Живущи'], [1, 1], [2, 3]], 'u'), t], { startMonth: '2026-11' });
		expect(errs(x)).toEqual([]);
		expect(x.r.book!.expenses.map((e) => [e.month, e.amount])).toEqual([['2026-11', 750], ['2026-12', 810], ['2026-11', 4000], ['2026-12', 4000]]);
	});
	it('гаражите не плащат почистването, освен ако е избрано; „Ток гаражи“ е само за тях', () => {
		const t = () => [table([['Имот', 'Живущи'], ['Ап. 1', 2], ['Ап. 2', 1], ['Гараж 1', 0]], 'u'), table([['Дата', 'Категория', 'Сума'], ['5.12.2026', 'Почистване', 30], ['5.12.2026', 'Ток гаражи', 3], ['5.12.2026', 'Ремонт', 9]], 'e')];
		const who = (o: Partial<MigrationOptions>) => {
			const b = run(t(), { fund: { method: 'fixed', amount: 300, separate: false, opening: 0 }, ...o }).r.book!;
			return b.categories.map((c) => b.units.filter((u) => !c.onlyKinds || c.onlyKinds.includes(u.kind)).map((u) => u.number).join()).concat(String(b.settings.fund.onlyKinds?.includes('garage') ?? 'всички'));
		};
		expect(hasExtras(t())).toBe(true);
		expect(who({})).toEqual(['1,2', 'Г1', '1,2,Г1', 'false']);
		expect(who({ extrasFund: true, payers: { Почистване: 'all', 'Ток гаражи': 'living' } })).toEqual(['1,2,Г1', '1,2', '1,2,Г1', 'всички']);
	});
	it('левовете се познават и се превръщат', () => {
		const t = table([['Имот', 'Дължи (лв.)'], [1, 19.56], [2, '100,00 лв.']]);
		expect(t.bgn).toBe(true);
		expect(run([t]).r.book!.units.map((u) => u.opening)).toEqual([-1000, -5113]);
	});
	it('поставена таблица', () => {
		const [s] = readText('Апартамент\tИме\tДължи\n1\tИван Примеров\t5,00\n2\tМария Образцова\t');
		const x = run([table(s.rows)]);
		expect(x.r.book!.units.map((u) => [u.number, u.opening, u.contact!.name])).toEqual([['1', -500, 'Иван Примеров'], ['2', 0, 'Мария Образцова']]);
	});
});

describe('домашна таблица', () => {
	it('мазе, гараж и паркомясто на реда на апартамента стават имоти на същия собственик', () => {
		const t = table([['Ап. №', 'Ап. кв.м', 'Мазе №', 'М кв.м', 'Гараж №', 'Г кв.м', 'Парко м. №', 'Собственици', 'Тел.'], [1, 60.5, null, null, 7, 18.2, 1, 'Иван Примеров', '0000 1'], [null, null, null, null, 14, 17, null, null, null], [null, null, null, null, null, null, null, 'Анна Примерова', null], [2, 70, '2, 3', 4, null, null, '-', 'Мария Образцова', null], [5, 50, 'да', null, null, null, null, null, null], [6, 50, 5, null, null, null, null, null, null]]);
		expect(t.cols).toEqual(['number', 'area', 'storage', 'storageArea', 'garage', 'garageArea', 'parking', 'name', 'phone']);
		const x = run([t]);
		expect(errs(x)).toEqual([]);
		const b = x.r.book!;
		const group = (n: string) => b.units.filter((u) => u.owner && u.owner === b.units.find((y) => y.number === n)!.owner).map((u) => u.number).sort().join();
		expect([group('1'), group('2'), group('5'), group('6')]).toEqual(['1,Г14,Г7,П1', '2,С2,С3', '5,С5', '']);
		expect(x.notes.map((n) => n.text).join()).toContain('С5 вече е при имот 5');
		expect(b.units.find((u) => u.number === 'Г7')!.areaM2).toBe(18.2);
		expect(x.notes.map((n) => n.text).join()).toMatch(/Г14 → 1.*Още 1 човек/s);
	});
	it('без етажи: пита по колко има на етаж, а гаражът и мазето са долу', () => {
		const x = run([table([['Ап. №', 'Гараж №', 'Мазе №'], ...Array.from({ length: 7 }, (_, i) => [i + 1, i ? null : 1, i ? null : 1])])], { perFloor: 3 });
		expect(x.r.book!.units.map((u) => `${u.number}:${u.floor}`).sort()).toEqual(['1:1', '2:1', '3:1', '4:2', '5:2', '6:2', '7:3', 'Г1:0', 'С1:-1']);
	});
	it('няколко таблици в един лист: повторените заглавия, сборовете и празните редове се пропускат', () => {
		const t = table([['Общи РАЗХОДИ', null, 'Януари', 'Февруари'], ['Ел. асансьор', null, 5, 6], ['Без суми', null, null, null], [null, null, 5, 6], ['Други РАЗХОДИ 2026', null, 'Януари', 'Февруари'], ['Крушки', null, null, 3], ['Всички разходи', null, 5, 9], ...Array.from({ length: 500 }, () => [null])]);
		expect([t.kind, t.rows.length]).toEqual(['gridExp', 7]);
		expect(categoriesIn([t])).toEqual(['Ел. асансьор', 'Крушки']);
		const x = run([table([['Ап.', 'Живущи'], [1, 1]], 'u'), t], { startMonth: '2026-01' });
		expect(errs(x)).toEqual([]);
		expect(x.r.book!.expenses.map((e) => e.amount)).toEqual([500, 600, 300]);
	});
	it('начисленото не се внася като платено, а служи за сверка', () => {
		const due = (a: number, b: number) => guess([['Ап. №', 'Обитаван/необитаван', 'Януари', 'Февруари'], [1, 'Обитаван', a, 3], [2, 'необитаван', b, 3], [3, 'Обитаван', 2, 3]], 'Сметки на апартамент', 'd', 2026);
		const exp = table([['Разход', 'Януари', 'Февруари'], ['Ток', 6, 9]], 'e');
		expect(due(2, 2).kind).toBe('gridDue');
		expect(table([['Ап.', 'Януари', 'Февруари'], [1, 1.5225, 1.4935], [2, 1.5225, 1.4935]]).kind).toBe('gridDue');
		const x = run([exp, due(2, 2)], { startMonth: '2026-01' });
		expect(errs(x)).toEqual([]);
		expect(x.r.book!.payments).toEqual([]);
		expect(x.r.book!.units.map((u) => u.occupancy)).toEqual(['occupied', 'empty', 'occupied']);
		expect(compareDues(x.r.book!, x.dues)).toEqual({ level: 'info', text: 'Сверка: дяловете съвпадат с вашата таблица за всички 3 имота и 2 месеца.' });
		const y = run([exp, due(3, 1)], { startMonth: '2026-01' });
		expect(compareDues(y.r.book!, y.dues)!.text).toMatch(/при 2 от 3 имота.*ап. 1: при вас 6,00\u00a0€, тук 5,00\u00a0€.*правилото за някоя сметка е друго/s);
		const z = run([exp, due(9, 9)], { startMonth: '2026-01' });
		expect(compareDues(z.r.book!, z.dues)!.text).toMatch(/сбор се различава за януари 2026.*липсва сметка/s);
	});
});

describe('не се внася грешно мълчаливо', () => {
	it('повторен номер без вход е грешка; втори човек в имота — бележка', () => {
		expect(errs(run([table([['Имот', 'Етаж'], [1, 1], [2, 1], [1, 2]])]))[0]).toContain('се повтаря');
		const x = run([table([['Имот', 'Име'], [1, 'Иван Примеров'], [1, 'Мария Образцова']])]);
		expect(errs(x)).toEqual([]);
		expect(x.notes[0].text).toContain('Още 1 човек');
	});
	it('плащане за номер, който го има в два входа, иска входа', () => {
		const u = table([['Вход', 'Имот', 'Живущи'], ['А', 1, 1], ['Б', 1, 1]], 'u');
		expect(errs(run([u, table([['Дата', 'Имот', 'Сума'], ['5.12.2026', 1, 5]], 'p')]))[0]).toContain('няколко входа');
		expect(errs(run([u, table([['Дата', 'Имот', 'Сума'], ['5.12.2026', 'вх. Б, ап. 1', 5]], 'p')]))).toEqual([]);
	});
	it('непознат имот в плащанията, салда с история и минуси се казват', () => {
		const x = run([table([['Имот', 'Дължи'], [1, 5]], 'u'), table([['Дата', 'Имот', 'Сума'], ['5.12.2026', 9, 5], ['6.12.2026', 1, -5]], 'p')]);
		const all = x.notes.map((n) => n.text).join('\n');
		for (const t of ['го няма|ги няма в списъка: 9', '1 плащане с минус', 'броят два пъти']) expect(all).toMatch(new RegExp(t));
	});
	it('грешката сочи реда в чуждия файл', () => {
		const t = table([['Справка'], ['Дата', 'Имот', 'Сума'], ['5.12.2026', 1, 5], ['някога', 1, 5], ['6.12.2026', 1, 'пет']], 'p');
		const x = run([t]);
		expect(x.notes.find((n) => n.level === 'error')).toEqual({ level: 'error', origin: { source: 'p.xlsx', row: 5 }, text: '„Сума“: „пет“ не е сума.' });
		const i = x.r.issues.find((y) => y.level === 'error')!;
		expect([x.origin(i.sheet, i.row), i.text]).toEqual([{ source: 'p.xlsx', row: 4 }, expect.stringContaining('някога')]);
	});
	it('една и съща „разписка“ за различни дни не спира внасянето', () => {
		const x = run([table([['Дата', 'Имот', 'Сума', 'Разписка №'], ['5.12.2026', 1, 5, 1], ['6.12.2026', 2, 5, 1]], 'p')]);
		expect(errs(x)).toEqual([]);
		expect(x.r.book!.payments.map((p) => p.receipt)).toEqual([1, 2]);
	});
});

describe('остатъци от таблица по месеци (RG-46)', () => {
	// Имот 1 дължи от преди, 4 е освободен, 5 е запазен ред. „Предишни години“ е в лева.
	const own = () =>
		guess(
			[
				['Ап. №', 'Обитаван/необитаван', 'Ноември', 'Декември', '2026г.', 'Предишни Години', 'Платено 2026', 'Каса на Ап.', 'Оставащи'],
				[1, 'Обитаван', 1, 2, 3, -19.5583, 5, -5, -8],
				[2, 'Обитаван', 1, 2, 3, 19.5583, null, 10, 7],
				[3, 'необитаван', 1, 2, 3, 0, 3, 3, 0],
				[4, 'Обитаван', null, null, 0, 3.91166, null, 2, 2],
				[5, '-', '-', '-', '-', '-', '-', '-', '-'],
				[null, null, null, 'общ разход:', 9, null, 8, 10, 1]
			],
			'Сметки на апартамент 2026',
			'd',
			2026
		);
	const list = () => table([['Ап. №', 'Етаж', 'Площ'], [1, 1, 50], [2, 1, 50], [3, 2, 50], [4, 2, 50], [5, null, null]], 'u');
	const bills = () => table([['Разход', 'Ноември', 'Декември'], ['Ток', 4, 8]], 'e');
	const free = { units: '4', reason: 'Домоуправител' };

	it('познава колоните, левовете и освободения имот', () => {
		const t = own();
		expect([t.kind, t.bgn, t.bgnOpening]).toEqual(['gridDue', false, true]);
		expect(['opening', 'paid', 'balance'].map((f) => t.cols.indexOf(f))).toEqual([5, 6, 8]);
		expect([hasBalances([t]), hasBalances([bills()]), guessExempt([t]), lastMonth([t])]).toEqual([true, false, ['4'], '2026-12']);
	});
	it('само остатъците: нито сметки, нито плащания, салдата са крайните', () => {
		const x = run([list(), own(), bills()], { balancesOnly: true, startMonth: '2027-01', exempt: free, shares: { exempt: 'cash', excluded: 'others' }, floors: { Ток: '1' }, methods: { Ток: 'equal' } });
		expect(errs(x)).toEqual([]);
		const b = x.r.book!;
		expect(b.units.map((u) => [u.number, u.opening])).toEqual([['1', -800], ['2', 700], ['3', 0], ['4', 200]]);
		expect([b.expenses.length, b.payments.length, x.dues.length, x.balances.length]).toEqual([0, 0, 0, 0]);
		expect([b.units[3].exempt, b.settings.shares, b.settings.startMonth]).toEqual([{ reason: 'Домоуправител' }, { exempt: 'cash', excluded: 'others' }, '2027-01']);
		// Правилата остават за новите сметки.
		expect(b.categories.map((c) => [c.name, c.method, c.exceptFloors])).toEqual([['Ток', 'equal', [1]]]);
		expect(x.notes.map((n) => n.text).join()).toContain('Имот 5 е само номер с тирета');
	});
	it('с историята: остатък отпреди + платено − дялове = вашият остатък', () => {
		const x = run([list(), own(), bills()], { startMonth: '2026-11', exempt: free, shares: { exempt: 'cash', excluded: 'others' }, methods: { Ток: 'equal' } });
		expect(errs(x)).toEqual([]);
		const b = x.r.book!;
		expect(b.units.map((u) => u.opening)).toEqual([-1000, 1000, 0, 200]);
		expect(b.payments.map((p) => [p.amount, p.date])).toEqual([[500, TODAY], [300, TODAY]]);
		expect(compareBalances(b, x.balances, '2026-12')).toMatchObject({ level: 'info', text: expect.stringContaining('за всички 4 имота') });
		expect(compareDues(b, x.dues)!.level).toBe('info');
		expect(x.notes.some((n) => n.text.includes('броят два пъти'))).toBe(false);
	});
	it('ако делът на неплащащите е сметнат другояче, го подсказва', () => {
		const x = run([list(), own(), bills()], { startMonth: '2026-11', exempt: free, methods: { Ток: 'equal' } });
		expect(compareDues(x.r.book!, x.dues)!.text).toMatch(/при 3 от 3 имота.*делът на освободените остава за касата, всичко съвпада/s);
		expect(compareBalances(x.r.book!, x.balances, '2026-12')!.level).toBe('warn');
	});
	it('остатък в две таблици и непознат освободен имот са грешка', () => {
		const u = table([['Ап. №', 'Етаж', 'Дължи'], [1, 1, 8], [2, 1, null], [3, 2, null], [4, 2, null]], 'u');
		expect(errs(run([u, own()], { balancesOnly: true, startMonth: '2027-01' }))[0]).toContain('остатък в две таблици');
		expect(errs(run([list(), own()], { balancesOnly: true, startMonth: '2027-01', exempt: { units: '4, 77', reason: 'х' } }))[0]).toContain('77 го няма');
	});
	it('„Платено“ до месеците с платеното не се брои втори път', () => {
		const t = guess([['Ап.', 'Ноември', 'Декември', 'Платено', 'Остатък'], [1, 5, 5, 10, 3], [2, 5, null, 5, -2]], 'Плащания', 'p', 2026);
		expect([t.kind, t.cols]).toEqual(['gridPay', ['number', 'm:2026-11', 'm:2026-12', '', 'balance']]);
		expect(run([t], { startMonth: '2026-11' }).r.book!.payments.map((p) => p.amount)).toEqual([500, 500, 500]);
	});
});
