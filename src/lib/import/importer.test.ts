import { readFileSync } from 'node:fs';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { accounts, allCharges, cashByHolder, cashOnHand, chargesForMonth, fundState } from '../core/ledger.ts';
import { replay } from '../core/ops.ts';
import { unitAt } from '../core/timeline.ts';
import { DEFAULT_CATEGORIES, toEntries } from '../core/setup.ts';
import { COLUMNS, FIELDS, importBook, type ImportResult } from './importer.ts';
import { CASH_SHARE } from '../core/types.ts';
import { readXlsx, type Cell, type Sheet } from './xlsx.ts';

const file = (n: string) => readXlsx(new Uint8Array(readFileSync(`static/shablon/${n}`)));
const TODAY = '2026-12-22';

/** Малък валиден файл; листовете се подменят според теста. Ред 1 са заглавията, данните са от ред 2. */
function book(over: Partial<Record<keyof typeof COLUMNS, Cell[][]>> = {}, fields: Record<string, Cell> = {}): ImportResult {
	const base: Partial<Record<keyof typeof COLUMNS, Cell[][]>> = {
		Сграда: Object.entries({ Име: 'Тест', 'Първи месец': '2026-10', 'Пари в касата в началото': 100, ...fields }),
		Входове: [['Блок', 'А']],
		Обекти: [1, 2, 3].map((n) => ['Блок', 'А', n, 'Апартамент', 1, 50, null, 2]),
		...over
	};
	const sheets: Sheet[] = Object.entries(COLUMNS).map(([name, cols]) => ({ name, rows: [[...cols], ...(base[name as keyof typeof COLUMNS] ?? [])] }));
	return importBook(sheets, TODAY);
}
const texts = (r: ImportResult, level = 'error') => r.issues.filter((i) => i.level === level).map((i) => i.text);
const bal = (r: ImportResult, n: string) => accounts(r.book!, allCharges(r.book!, '2026-12')).get(r.book!.units.find((u) => u.number === n)!.id)!.balance;

describe('шаблонът (RG-26)', () => {
	it('има точно листовете, колоните и полетата, които импортът чете', () => {
		const sheets = file('domovapp-shablon.xlsx');
		const strip = (c: Cell) => String(c).replace(/ \*$/, '');
		for (const [name, cols] of Object.entries(COLUMNS)) {
			const s = sheets.find((x) => x.name === name)!;
			expect(s.rows[1].filter((c) => c !== null).map(strip), name).toEqual([...cols]);
		}
		expect(sheets.find((s) => s.name === 'Сграда')!.rows.slice(2).map((r) => strip(r[0]))).toEqual([...FIELDS]);
		expect(sheets.flatMap((s) => s.rows.flat()).filter((c) => c === 'Валута')).toEqual([]);
	});
	it('празният шаблон казва какво липсва, а не гърми', () => {
		const r = importBook(file('domovapp-shablon.xlsx'), TODAY);
		expect(r.ok).toBe(false);
		expect(texts(r)).toHaveLength(3);
		expect(r.issues.some((i) => /не е от шаблона|Не намирам/.test(i.text))).toBe(false);
	});
	it('всяка стойност от „Списъци“ се разбира', () => {
		const lists = file('domovapp-shablon.xlsx').find((s) => s.name === 'Списъци')!;
		const col = (t: string) => lists.rows.slice(1).map((r) => r[lists.rows[0].indexOf(t)]).filter((c) => c !== null && c !== undefined);
		const kinds = col('Вид имот');
		expect(texts(book({ Обекти: kinds.map((k, i) => ['Блок', 'А', i + 1, k, 1]) }))).toEqual([]);
		expect(texts(book({ Обекти: col('Статус').map((s, i) => ['Блок', 'А', i + 1, null, 1, null, null, null, null, null, s, 'Да']) }))).toEqual([]);
		expect(texts(book({ Категории: col('Как се дели').map((m, i) => [`К${i}`, m]) }))).toEqual([]);
		for (const f of col('Фонд „Ремонт“')) expect(texts(book({}, { 'Фонд „Ремонт“': f, 'Сума за фонда на месец': 3 }))).toEqual([]);
		for (const m of col('Месец')) expect(texts(book({}, { 'Срок за годишната вноска': m }))).toEqual([]);
		for (const m of col('Фондът се събира')) for (const p of col('За какво')) {
			const r = book({ Плащания: [[{ date: '2026-10-01' }, null, null, 1, 5, p]] }, { 'Фонд „Ремонт“': 'Фиксирана сума на имот', 'Сума за фонда на месец': 3, 'Фондът се събира': m });
			expect(r.ok, `${m} / ${p}`).toBe(m === 'Отделно' || p === 'Поддръжка');
		}
		for (const m of col('При продажба')) expect(texts(book({}, { 'При продажба на имот сметката': m }))).toEqual([]);
		const who = col('При кого');
		expect(texts(book({ Плащания: who.flatMap((h, i) => col('Начин').map((m, j) => [{ date: `2026-10-0${i * 2 + j + 1}` }, null, null, 1, 5, null, null, m, h])) }, { 'Има касиер': 'Да' }))).toEqual([]);
		expect(texts(book({ Разходи: col('Кой плати').map((p) => ['2026-10', 'Други', 5, null, null, null, null, p, p === 'Съсед' ? 1 : null]) }))).toEqual([]);
	});
	it('фонд по идеални части с долна граница (RG-149)', () => {
		const fund = (f: string) => book({}, { 'Фонд „Ремонт“': f, 'Сума за фонда на месец': 3 }).book!.settings.fund;
		expect(fund('По идеални части, не под минимума')).toMatchObject({ method: 'idealParts', amount: 300, floor: true });
		expect(fund('Обща сума по идеални части').floor).toBeUndefined();
	});
	it('категориите в празния шаблон са обичайните на Domovapp', () => {
		const rows = file('domovapp-shablon.xlsx').find((s) => s.name === 'Категории')!.rows.slice(2);
		expect(rows.map((r) => r[0])).toEqual(DEFAULT_CATEGORIES.map((c) => c.name));
	});
});

describe('попълненият пример', () => {
	const r = importBook(file('domovapp-primer-popalnen.xlsx'), TODAY);
	const b = r.book!;
	const unit = (e: string, n: string) => b.units.find((u) => u.number === n && b.entrances.find((x) => x.id === u.entranceId)!.name === e)!;
	it('се внася без грешки и предупреждения', () => {
		expect(r.issues.filter((i) => i.level !== 'info')).toEqual([]);
		expect(r.ok).toBe(true);
		expect([b.buildings.length, b.entrances.length, b.units.length, b.expenses.length, b.payments.length]).toEqual([1, 2, 14, 16, 11]);
	});
	it('дневникът дава същата книга', () => {
		expect(replay(toEntries(r.items))).toEqual(b);
	});
	it('касата и фондът се връзват до цент', () => {
		const exp = 3 * 960 + 685 + 740 + 791 + 3 * 3500 + 3 * 4000 + 321 + 480 + 6000;
		expect(cashOnHand(b)).toBe(21460 + 39700 + 7000 - exp);
		expect([...cashByHolder(b).values()].reduce((s, v) => s + v, 0)).toBe(cashOnHand(b));
		const f = fundState(b, accounts(b, allCharges(b, '2026-12')));
		expect(b.expenses.filter((e) => e.unpaid).map((e) => e.amount)).toEqual([340]);
		expect(b.payments.at(-1)!.forYear).toBe(2027);
		// 12 апартамента без освободения; гаражите не плащат фонда.
		expect([f.charged, f.spent, f.opening]).toEqual([11 * 300 * 3, 6000, 6000]);
		expect(f.inHand).toBe(6000 + f.charged - f.missing - 6000);
	});
	it('освобождавания, видове и входове стигат до сметките', () => {
		const nov = chargesForMonth(b, '2026-11');
		const by = (cat: string) => nov.filter((c) => c.categoryId === b.categories.find((x) => x.name === cat)!.id);
		expect(by('Ток гаражи').map((c) => c.unitId).sort()).toEqual([unit('А', 'Г1').id, unit('А', 'Г2').id].sort());
		expect(by('Поддръжка на асансьора')).toHaveLength(6);
		// Първият етаж не плаща тока на асансьора: 12 апартамента − 4 на етаж 1 − освободеният.
		expect(by('Ток асансьор').filter((c) => c.unitId)).toHaveLength(7);
		// В примера делът на освободения остава за касата, а на първия етаж се поема от останалите.
		expect(by('Ток асансьор').find((c) => c.unitId === CASH_SHARE)).toMatchObject({ weight: 1, totalWeight: 8 });
		expect(unit('А', 'Г1').owner).toBe(unit('А', '5').owner);
		expect(unit('А', 'Г1').owner).toBeTruthy();
		expect(nov.some((c) => c.unitId === unit('Б', '6').id)).toBe(false);
		// Ап. 5 във вход Б е освободен от почистване само за ноември.
		const clean = (m: string) => chargesForMonth(b, m).some((c) => c.unitId === unit('Б', '5').id && c.categoryId === b.categories.find((x) => x.name === 'Почистване')!.id);
		expect(['2026-10', '2026-11', '2026-12'].map(clean)).toEqual([true, false, true]);
		expect(unit('А', '3').opening).toBe(-2000);
		expect(unit('Б', '4').opening).toBe(800);
		expect(unit('А', '1').contact?.name).toBe('Иван Примеров');
		expect(b.units.every((u) => u.contact?.name && /^0000 /.test(u.contact.phone!))).toBe(true);
		expect(b.expenses.find((e) => e.doc === '0042')!.paid).toEqual({ from: 'cash', holder: 'main', refundTo: unit('А', '2').id });
	});
});

describe('проверки при импорт (RG-27…RG-31)', () => {
	it('чете кой поема дела на тези, които не плащат; без отговор — останалите (RG-45)', () => {
		expect(book().book!.settings.shares).toEqual({ exempt: 'others', excluded: 'others' });
		const r = book({}, { 'Делът на освободен имот': 'От касата', 'Делът на етаж, който не плаща категория': 'от останалите' });
		expect(r.book!.settings.shares).toEqual({ exempt: 'cash', excluded: 'others' });
		expect(texts(book({}, { 'Делът на освободен имот': 'може би' }))[0]).toContain('не разбирам');
	});
	it('казва листа и реда на грешката', () => {
		const r = book({ Плащания: [[{ date: '2026-10-05' }, null, null, 1, 10], [{ date: '2026-10-05' }, null, null, 99, 10]] });
		expect(r.ok).toBe(false);
		expect(r.issues[0]).toMatchObject({ level: 'error', sheet: 'Плащания', row: 3 });
	});
	it('чете суми като текст, отказва левове и думи, закръглява с предупреждение', () => {
		const pay = (v: Cell) => book({ Плащания: [[{ date: '2026-10-05' }, null, null, 1, v]] });
		expect(pay('1 234,50 €').book!.payments[0].amount).toBe(123450);
		expect(pay(8.115).book!.payments[0].amount).toBe(812);
		expect(texts(pay(8.115), 'warn')).toHaveLength(1);
		expect(texts(pay(0.1 + 0.2), 'warn')).toEqual([]);
		expect(texts(pay('20 лв.'))[0]).toContain('в лева');
		for (const v of ['много', 0, -5, { error: '#REF!' }, true, null] as Cell[]) expect(pay(v).ok, JSON.stringify(v)).toBe(false);
	});
	it('чете дати и месеци в обичайните записи', () => {
		for (const d of [{ date: '2026-11-05' }, '5.11.2026 г.', '2026-11-05', '05/11/2026'] as Cell[])
			expect(book({ Плащания: [[d, null, null, 1, 10]] }).book!.payments[0].date).toBe('2026-11-05');
		expect(book({ Плащания: [['31.11.2026', null, null, 1, 10]] }).ok).toBe(false);
		for (const m of ['2026-11', '11.2026', 'ноември 2026', { date: '2026-11-01' }] as Cell[]) expect(book({ Разходи: [[m, 'Други', 10]] }).book!.expenses[0].month).toBe('2026-11');
		for (const m of ['2026-13', 'есента 2026', 11] as Cell[]) expect(book({ Разходи: [[m, 'Други', 10]] }).ok).toBe(false);
	});
	it('запис преди първия месец минава през check() и е грешка', () => {
		const r = book({ Разходи: [['2026-09', 'Други', 10]] });
		expect(r.issues[0]).toMatchObject({ level: 'error', sheet: 'Разходи', row: 2 });
		expect(r.issues[0].text).toContain('преди началото');
	});
	it('латинско A и кирилско А са един вход', () => {
		expect(book({ Обекти: [['Блок', 'A', '7A', 'Апартамент', 1]], Плащания: [[{ date: '2026-10-05' }, null, 'А', '7а', 10]] }).ok).toBe(true);
	});
	it('повторен номер иска вход; „Б/1“ също стига', () => {
		const two = { Входове: [['Блок', 'А'], ['Блок', 'Б']], Обекти: [['Блок', 'А', 1, null, 1], ['Блок', 'Б', 1, null, 1]] } as Partial<Record<keyof typeof COLUMNS, Cell[][]>>;
		expect(texts(book({ ...two, Плащания: [[{ date: '2026-10-05' }, null, null, 1, 10]] }))[0]).toContain('няколко входа');
		expect(book({ ...two, Плащания: [[{ date: '2026-10-05' }, null, null, 'Б/1', 10]] }).ok).toBe(true);
		expect(book({ Обекти: [['Блок', 'А', 1, null, 1], ['Блок', 'А', 1, 'Гараж', 0]] }).ok).toBe(false);
	});
	it('идеални части като дроби стават проценти; грешен сбор е предупреждение', () => {
		const u = (...p: Cell[]) => book({ Обекти: p.map((x, i) => ['Блок', 'А', i + 1, null, 1, null, x, 1]) });
		expect(u(0.25, 0.35, 0.4).book!.units.map((x) => x.idealPart)).toEqual([25, 35, 40]);
		expect(u({ percent: 25 }, { percent: 75 }).book!.units.map((x) => x.idealPart)).toEqual([25, 75]);
		expect(texts(u(3.313, 0.5, 0.49), 'warn')[0]).toContain('100%');
	});
	it('„не се знае“ и празно са 1 обитател', () => {
		const r = book({ Обекти: [['Блок', 'А', 1, null, 1, null, null, '?'], ['Блок', 'А', 2, null, 1], ['Блок', 'А', 3, null, 1, null, null, 0]] });
		expect(r.book!.units.map((u) => [u.occupancy, u.residents])).toEqual([['unknown', 1], ['unknown', 1], ['empty', 0]]);
	});
	it('дълг и надплатено са с положителни числа', () => {
		const r = book({ 'Начални салда': [[null, null, 1, 12.5], [null, null, 2, null, 8]] });
		expect([bal(r, '1'), bal(r, '2')]).toEqual([-1250, 800]);
		expect(book({ 'Начални салда': [[null, null, 1, -12.5]] }).ok).toBe(false);
		expect(book({ 'Начални салда': [[null, null, 1, 5, 5]] }).ok).toBe(false);
	});
	it('освобождаване само за част от месеците важи само за тях (RG-39)', () => {
		const ex = (from: Cell, to: Cell) => book({ Освобождавания: [[null, null, 1, 'Всичко', 'Домоуправител', from, to]] });
		expect(ex(null, null).book!.units[0].exempt).toEqual({ reason: 'Домоуправител' });
		expect(ex('2026-01', null).ok).toBe(true);
		const on = (from: Cell, to: Cell) => ['2026-10', '2026-11', '2026-12'].map((m) => !!unitAt(ex(from, to).book!.units[0], m).exempt);
		expect(on('2026-11', null)).toEqual([false, true, true]);
		expect(on(null, '2026-11')).toEqual([true, true, false]);
		expect(on('2026-11', '2026-11')).toEqual([false, true, false]);
		expect(texts(ex(null, '2027-12'), 'warn')).toEqual([]);
		expect(ex('2025-01', '2025-12').book!.units[0].exempt).toBeUndefined();
		expect(book({ Освобождавания: [[null, null, 1, 'Всичко']] }).ok).toBe(false);
	});
	it('разписки: един номер за няколко имота, празните се номерират по дата', () => {
		const r = book({ Плащания: [[{ date: '2026-12-01' }, null, null, 1, 10], [{ date: '2026-10-01' }, null, null, 2, 10, null, null, null, null, 5], [{ date: '2026-10-01' }, null, null, 3, 10, null, null, null, null, 5], [{ date: '2026-11-01' }, null, null, 2, 10]] });
		expect(r.book!.payments.map((p) => [p.date, p.receipt])).toEqual([['2026-10-01', 5], ['2026-10-01', 5], ['2026-11-01', 6], ['2026-12-01', 7]]);
		expect(book({ Плащания: [[{ date: '2026-10-01' }, null, null, 1, 10, null, null, null, null, 5], [{ date: '2026-10-02' }, null, null, 2, 10, null, null, null, null, 5]] }).ok).toBe(false);
	});
	it('предупреждава за два еднакви реда и за парола', () => {
		const row: Cell[] = [{ date: '2026-10-01' }, null, null, 1, 10];
		expect(texts(book({ Плащания: [row, row] }), 'warn')[0]).toContain('ред 2');
		expect(texts(book({ Информация: [['Портал', 'парола: x', null, null]] }), 'warn')).toHaveLength(1);
	});
	it('категории със скоби са различни; касиер без „Има касиер“ е грешка', () => {
		expect(book({ Категории: [['Ремонт (покрив)', 'По равно'], ['Ремонт (фасада)', 'По равно']] }).ok).toBe(true);
		expect(book({ Плащания: [[{ date: '2026-10-01' }, null, null, 1, 10, null, null, 'В брой', 'Касиер']] }).ok).toBe(false);
	});
	it('чужда колона с данни е предупреждение, липсващ лист „Обекти“ — грешка', () => {
		expect(texts(importBook([{ name: 'Обекти', rows: [['Имот №', 'Вход', 'Цвят'], ['1', 'А', 'син']] }], TODAY), 'warn').join()).toContain('Цвят');
		expect(importBook([], TODAY).ok).toBe(false);
	});
	it('две сгради: по 100% идеални части всяка; „Б2/А/1“ сочи точния имот', () => {
		const two = (...p: number[][]) => ({ Входове: [['Б1', 'А'], ['Б2', 'А']], Обекти: p.flatMap((x, b) => x.map((v, i) => [`Б${b + 1}`, 'А', i + 1, null, 1, null, v, 1] as Cell[])) });
		expect(texts(book(two([50, 50], [40, 60])), 'warn')).toEqual([]);
		expect(book(two([0.5, 0.5], [0.4, 0.6])).book!.units.map((u) => u.idealPart)).toEqual([50, 50, 40, 60]);
		expect(texts(book(two([50, 50], [40, 50])), 'warn')[0]).toContain('Б2');
		const r = book({ ...two([50, 50], [40, 60]), Категории: [['X', 'По равно', null, 'Б2/А/1']] });
		expect(r.book!.categories[0].onlyUnits).toEqual([r.book!.units[2].id]);
	});
	it('общ собственик: гараж и мазе към апартамента; непознат номер е грешка', () => {
		const u = (n: Cell, kind: string, own: Cell = null): Cell[] => ['Блок', 'А', n, kind, 1, null, null, 1, null, null, null, 'Да', own];
		const r = book({ Обекти: [u(1, 'Апартамент'), u(2, 'Апартамент'), u('Г1', 'Гараж', 1), u('С1', 'Мазе', 'Г1')] });
		const o = r.book!.units.map((x) => x.owner);
		expect([o[0] === o[2], o[2] === o[3], o[1]]).toEqual([true, true, undefined]);
		expect(o[0]).toBeTruthy();
		expect(book({ Обекти: [u(1, 'Апартамент', 9)] }).ok).toBe(false);
	});
	it('дата на разход, неплатена сметка и вноска за друга година (RG-40, RG-42)', () => {
		const x = (...c: Cell[]) => book({ Разходи: [['2026-10', 'Други', 5, null, null, null, ...c]] });
		expect(x('05.11.2026').book!.expenses[0].paidOn).toBe('2026-11-05');
		expect(x(null, 'Още не е платена').book!.expenses[0].unpaid).toBe(true);
		expect(x('05.11.2026', 'Неплатена').ok).toBe(false);
		expect(x('скоро').ok).toBe(false);
		const p = (y: Cell) => book({ Плащания: [[{ date: '2026-12-05' }, null, null, 1, 5, null, y]] }).book!.payments[0].forYear;
		expect([p(2027), p(2026), p(null)]).toEqual([2027, undefined, undefined]);
	});
	it('етажи без категория, видове и бъдещи дати', () => {
		const r = book({ Категории: [['Ток асансьор', 'По равно', 'Апартамент, Офис', null, '0, 1', '№ 2']] });
		expect(r.book!.categories[0]).toMatchObject({ onlyKinds: ['apartment', 'office'], exceptFloors: [0, 1], decision: '№ 2' });
		expect(book({ Категории: [['X', 'По равно', null, null, 'първи']] }).ok).toBe(false);
		expect(texts(book({ Плащания: [[{ date: '2027-01-05' }, null, null, 1, 10]] }))[0]).toContain('бъдещето');
		expect(texts(book({ Разходи: [['2027-01', 'Други', 10]] }))[0]).toContain('не е започнал');
	});
	it('200 имота с плащания за година се внасят бързо', () => {
		const n = Array.from({ length: 200 }, (_, i) => i + 1);
		const t = Date.now();
		const r = book({ Обекти: n.map((x) => ['Блок', 'А', x, null, 1, null, null, 2]), Плащания: ['10', '11', '12'].flatMap((m) => n.flatMap((x) => [1, 2, 3, 4].map((d) => [{ date: `2026-${m}-0${d}` }, null, null, x, d] as Cell[]))) });
		expect(r.book!.payments).toHaveLength(2400);
		expect(Date.now() - t).toBeLessThan(3000);
	});
});

describe('четецът на .xlsx', () => {
	const make = (sheet: string, extra: Record<string, string> = {}) =>
		readXlsx(
			zipSync(
				Object.fromEntries(
					Object.entries({
						'xl/workbook.xml': '<workbook><sheets><sheet name="A &amp; Б" sheetId="1" r:id="rId1"/></sheets></workbook>',
						'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="/xl/worksheets/sheet1.xml"/></Relationships>',
						'xl/sharedStrings.xml': '<sst><si><t>едно</t></si><si><r><t xml:space="preserve">две </t></r><r><t>части</t></r></si><si/></sst>',
						'xl/styles.xml': '<styleSheet><numFmts><numFmt numFmtId="170" formatCode="dd\\.mm\\.yyyy"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="170"><alignment/></xf><xf numFmtId="10"/></cellXfs></styleSheet>',
						'xl/worksheets/sheet1.xml': `<worksheet><sheetData>${sheet}</sheetData></worksheet>`,
						...extra
					}).map(([k, v]) => [k, strToU8(v)])
				)
			)
		)[0];
	it('текст, числа, дати, проценти, грешки и празни клетки', () => {
		const s = make(
			'<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c><c r="D1" s="1"/><c r="E1"><v>4.5</v></c></row><row r="3"><c r="A3" s="1"><v>46378</v></c><c r="B3" s="2"><v>0.0451</v></c><c r="C3" t="e"><v>#REF!</v></c><c r="D3" t="str"><f>A1&amp;"x"</f><v>&lt;x&gt;</v></c><c r="E3" t="inlineStr"><is><t>вътре</t></is></c><c r="F3"><f>1+1</f></c></row>'
		);
		expect(s.name).toBe('A & Б');
		expect(s.rows[0]).toEqual(['едно', null, 'две части', null, 4.5]);
		expect(s.rows[1]).toEqual([]);
		expect(s.rows[2]).toEqual([{ date: '2026-12-22' }, { percent: 4.51 }, { error: '#REF!' }, '<x>', 'вътре', null]);
	});
	it('друг файл дава ясна грешка', () => {
		expect(() => readXlsx(strToU8('a;b;c'))).toThrow('.xlsx');
		expect(() => readXlsx(zipSync({ 'a.xml': strToU8('<a/>') }))).toThrow('.xlsx');
	});
});
