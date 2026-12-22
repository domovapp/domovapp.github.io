/** Внасяне с помощта на AI и .ods (RG-57, RG-58). */
import { readFileSync } from 'node:fs';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { addContacts, aiPrompt, checkAnswer, issuesForAi, readAnswer, readTemplate, readTemplateText } from './ai.ts';
import { COLUMNS, FIELDS, importBook } from './importer.ts';
import { readFile, readText } from './read.ts';
import template from './template.json';
import { readXlsx, type Cell, type Sheet } from './xlsx.ts';

const TODAY = '2027-01-05';
const ANSWER = `Ето данните ви, подредени по черновата:

\`\`\`
### Сграда
Поле;Стойност
Име;бл. 7, вх. А
Първи месец;2027-01
Пари в касата в началото;120,50
### Обекти
Вход;Имот №;Вид;Етаж;Живущи
А;1;Апартамент;1;2
А;2;Апартамент;1;3
А;Г1;Гараж;0;0
### Хора
Вход;Имот №;Име;Телефон;Имейл;Основен контакт
А;1;"Пример; Първи";0000 000 001;;Да
А;2;Втори от AI;0000 000 009;;Да
### Начални салда
Имот №;Дължи (€);Платено напред (€)
1;;15,20
2;7,50;
### Край
\`\`\`

Въпроси:
- Кой е собственикът на гараж Г1; апартамент 1 ли?`;
const errors = (s: Sheet[]) => importBook(s, TODAY).issues.filter((i) => i.level === 'error');

describe('текстът за AI', () => {
	const text = aiPrompt();
	it('описва всички листове, колони и допустими стойности от шаблона', () => {
		for (const s of template.sheets) expect(s.columns.map((c) => c.name), s.name).toEqual([...COLUMNS[s.name as keyof typeof COLUMNS]]);
		expect(template.fields.map((f) => f.name)).toEqual(FIELDS.slice(1));
		const lists = readXlsx(new Uint8Array(readFileSync('static/shablon/domovapp-shablon.xlsx'))).find((s) => s.name === 'Списъци')!;
		for (const v of lists.rows.slice(1).flat().filter(Boolean)) expect(text).toContain(String(v));
	});
	it('шаблонът съдържа същите правила', () => {
		const sheet = readXlsx(new Uint8Array(readFileSync('static/shablon/domovapp-shablon.xlsx')))[0].rows.flat().join('\n');
		expect(sheet).toContain('моята таблица може да е подредена съвсем различно');
	});
	it('примерът в правилата се чете от самото приложение', () => {
		const demo = text.slice(text.indexOf('Пример:') + 8);
		expect(errors(readAnswer(demo))).toEqual([]);
	});
});

describe('отговорът на AI', () => {
	it('текст с изречения отпред и отзад става книга', () => {
		const r = importBook(readAnswer(ANSWER), TODAY);
		expect(r.issues.filter((i) => i.level === 'error')).toEqual([]);
		expect(r.book!.units.map((u) => [u.number, u.opening, u.contact?.name])).toEqual([['1', 1520, 'Пример; Първи'], ['2', -750, 'Втори от AI'], ['Г1', 0, undefined]]);
		expect(r.book!.settings.openingCash).toBe(12050);
	});
	it('таблици в Markdown и заглавия, писани другояче', () => {
		const md = '**Лист „Сграда“**\n\n| Поле | Стойност |\n|---|:---:|\n| Име | бл. 1 |\n| Първи месец | 2027-01 |\n\n## 2. Обекти\n| Имот № | Етаж | Живущи |\n| --- | --- | --- |\n| 1 | 1 | 2 |\n| 2 | 1 | 1 |\n\n### Бележки\n| Имот № | Етаж |\n|---|---|\n| 9 | 9 |';
		const s = readAnswer(md);
		expect(s.map((x) => [x.name, x.rows.length])).toEqual([['Сграда', 3], ['Обекти', 3]]);
		expect(errors(s)).toEqual([]);
		expect(readTemplateText('Лист 1: Сграда\nПоле\tСтойност\nИме\tА')[0].name).toBe('Сграда');
	});
	it('друг текст казва какво липсва; стар Excel и PDF — какво да се направи', () => {
		expect(() => readAnswer('Имот;Дължи\n1;5')).toThrow('### Обекти');
		expect(() => readTemplate('a.csv', strToU8('Имот;Дължи\n1;5'))).toThrow('### Обекти');
		expect(() => readTemplate('a.pdf', strToU8('%PDF-1.7'))).toThrow('PDF');
		expect(readTemplate('a.txt', strToU8(ANSWER))).toHaveLength(4);
	});
	it('за пропуснатите празни листове не се мърмори, а за липсващото име — да', () => {
		expect(checkAnswer(readAnswer(ANSWER), TODAY).issues.map((i) => i.text).join()).not.toContain('липсва и се приема');
		expect(checkAnswer(readAnswer(ANSWER.replace(/Име;бл.*\n/, '')), TODAY).ok).toBe(false);
	});
	it('бележките се връщат на AI с лист и ред', () => {
		const r = importBook(readAnswer(ANSWER.replace('7,50', 'седем')), TODAY);
		expect(issuesForAi(r.issues)).toContain('- Начални салда, ред 3: „Дължи (€)“');
	});
});

describe('списък с контакти без AI', () => {
	const base = readAnswer(ANSWER);
	const people = (s: Sheet[]) => importBook(s, TODAY).book!.units.map((u) => [u.number, u.contact?.name, u.contact?.phone, u.contact?.email]);
	it('добавя ги по номер, замества тези от AI и казва кои са непознати', () => {
		const list = readText('Апартамент;Собственик;GSM;E-mail\nап. 2;Истински Втори;0000 000 002;vtori@example.com\nГараж 1;Гаражов;;g@example.com\nап. 14;Никой;1;', 'контакти');
		const r = addContacts(base, list, 2027);
		expect([r.count, r.unknown]).toEqual([2, ['ап. 14']]);
		expect(errors(r.sheets)).toEqual([]);
		expect(people(r.sheets)).toEqual([['1', 'Пример; Първи', '0000 000 001', undefined], ['2', 'Истински Втори', '0000 000 002', 'vtori@example.com'], ['Г1', 'Гаражов', undefined, 'g@example.com']]);
		expect(base.find((s) => s.name === 'Хора')!.rows).toHaveLength(3);
	});
	it('без лист „Хора“ и с повторени номера в два входа', () => {
		const two: Sheet[] = [base[0], { name: 'Обекти', rows: [['Вход', 'Имот №', 'Етаж', 'Живущи'], ['А', '1', '1', '1'], ['Б', '1', '1', '1']] }];
		const ask = addContacts(two, readText('Имот;Име;Телефон\n1;Кой е;5', ''), 2027);
		expect([ask.count, ask.unknown]).toEqual([0, ['1']]);
		const ok = addContacts(two, readText('Вход;Имот;Име;Телефон\nБ;1;От Б;5\nА;1;От А;6', ''), 2027);
		expect(people(ok.sheets).map((x) => x[1])).toEqual(['От А', 'От Б']);
	});
	it('таблица без контакти не променя нищо', () => expect(addContacts(base, readText('Имот;Дължи\n1;5', ''), 2027)).toEqual({ sheets: base, count: 0, unknown: [] }));
});

describe('.ods (RG-58)', () => {
	const ods = (tables: string) => zipSync({ mimetype: [strToU8('application/vnd.oasis.opendocument.spreadsheet'), { level: 0 }], 'content.xml': strToU8(`<office:document-content><office:body><office:spreadsheet>${tables}</office:spreadsheet></office:body></office:document-content>`) });
	const p = (s: string) => `<text:p>${s}</text:p>`;
	it('стойности, дати, проценти, повторения и бележки към клетка', () => {
		const file = ods(
			`<table:table table:name="Имоти &amp; хора" table:style-name="ta1"><table:table-column/><table:table-header-rows><table:table-row><table:table-cell office:value-type="string" calcext:value-type="string">${p('Имот')}</table:table-cell><table:table-cell table:number-columns-repeated="2" office:value-type="string">${p('к')}</table:table-cell><table:table-cell table:number-columns-repeated="16381"/></table:table-row></table:table-header-rows>` +
				`<table:table-row table:number-rows-repeated="2"><table:table-cell table:number-columns-repeated="16384"/></table:table-row>` +
				`<table:table-row><table:table-cell table:formula="of:=IF([.B1]&gt;0;1;2)" office:value-type="float" office:value="12.5">${p('12,50')}</table:table-cell><table:covered-table-cell/><table:table-cell office:value-type="date" office:date-value="2027-01-05T10:00:00"><office:annotation>${p('бележка')}</office:annotation>${p('05.01.2027')}</table:table-cell><table:table-cell office:value-type="percentage" office:value="0.0451">${p('4,51%')}</table:table-cell><table:table-cell office:value-type="string">${p('два<text:s text:c="2"/>реда')}${p('тук')}</table:table-cell></table:table-row>` +
				`<table:table-row table:number-rows-repeated="1048570"><table:table-cell table:number-columns-repeated="16384"/></table:table-row></table:table><table:table table:name="Празен"><table:table-row><table:table-cell/></table:table-row></table:table>`
		);
		const [s, ...rest] = readFile('таблица.ods', file);
		expect(rest).toEqual([]);
		expect(s.name).toBe('Имоти & хора');
		expect(s.rows).toEqual<Cell[][]>([['Имот', 'к', 'к'], [], [], [12.5, null, { date: '2027-01-05' }, { percent: 4.51 }, 'два реда тук']]);
	});
	it('познава се и с друго разширение; счупен файл се казва', () => {
		expect(readFile('без име', ods(`<table:table table:name="А"><table:table-row><table:table-cell office:value-type="string">${p('х')}</table:table-cell></table:table-row></table:table>`))).toHaveLength(1);
		expect(() => readFile('a.ods', zipSync({ 'a.txt': strToU8('x') }))).toThrow('.ods не се отваря');
	});
});
