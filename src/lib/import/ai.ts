/**
 * Внасяне с помощта на AI (RG-57): готовият текст с черновата, отговорът на AI като текст или файл,
 * и списък с контакти, който се добавя тук, без да отива при AI.
 */
import { COLUMNS, fold, importBook, isBlank, key, text, type ImportResult, type Issue } from './importer.ts';
import prompt from './prompt.txt?raw';
import { decode, parseCsv, readFile } from './read.ts';
import { bodyStart, guess, parseUnit } from './tables.ts';
import template from './template.json';
import type { Cell, Sheet } from './xlsx.ts';

type Column = { name: string; required: boolean; values: string[] | null };

/** Черновата с думи: листове, колони, допустими стойности. Идва от шаблона и не може да се размине с него. */
export function describeTemplate(): string {
	const star = (c: { name: string; required: boolean }) => (c.required ? `${c.name} *` : c.name);
	const values = (v: string[] | null) => (v ? ` Допустими: ${v.join(' | ')}.` : '');
	const sheet = (s: { name: string; note: string; columns: Column[] }) => [
		`Лист „${s.name}“. ${s.note}`,
		`Колони: ${s.columns.map(star).join('; ')}`,
		...s.columns.filter((c) => c.values).map((c) => `- ${c.name}:${values(c.values)}`)
	];
	return [
		'ЧЕРНОВАТА НА DOMOVAPP',
		'Със звездичка * са задължителните; самата звездичка не се пише. Другото може да остане празно.',
		'',
		'Лист „Сграда“. Колони: Поле; Стойност. По един ред за всяко поле:',
		...template.fields.map((f) => `- ${star(f)}: ${f.note}${values(f.values)}`),
		...template.sheets.flatMap((s) => ['', ...sheet(s)])
	].join('\n');
}

/** Целият текст за AI: правилата и черновата. Стига и без файла с шаблона. */
export const aiPrompt = () => `${prompt.trim()}\n\n${describeTemplate()}\n`;

const NAMES = new Map(Object.keys(COLUMNS).map((n) => [key(n), n]));
/** key() слага кирилица на еднаквите букви, затова и „sheet“ минава през него. */
const PREFIX = new RegExp(`^(?:(?:лист|${key('sheet')}|\\d+) )+`);
/** „### Обекти“, „**Лист „Обекти“**“, „2. Обекти:“ → „Обекти“; „### Край“ → "" ; друг ред → null. */
function heading(line: string): string | null {
	if (/[;\t|]/.test(line)) return null;
	const marked = /^\s*(#{1,6}\s|\*\*|=+\s|\[)/.test(line);
	const name = NAMES.get(key(line).replace(PREFIX, ''));
	return name ?? (marked ? '' : null);
}

/** Таблица в Markdown: | а | б | */
function parseMarkdown(lines: string[]): Cell[][] {
	return lines
		.filter((l) => !/^\s*\|?[\s:|-]+\|?\s*$/.test(l))
		.map((l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map((c) => c.replace(/\\\|/g, '|').replace(/<br\s*\/?>/gi, ' ').replace(/\*\*/g, '').trim() || null));
}

/** Отговорът на AI като текст: пред всеки лист „### името му“, после таблицата. */
export function readTemplateText(raw: string): Sheet[] {
	const parts = new Map<string, string[]>();
	let at = '';
	for (const line of raw.replace(/^\uFEFF/, '').split(/\r?\n/)) {
		if (/^\s*(```|~~~)/.test(line)) continue;
		const h = heading(line);
		if (h !== null) at = h;
		else if (at && line.trim()) parts.set(at, [...(parts.get(at) ?? []), line]);
	}
	const out: Sheet[] = [];
	for (const [name, lines] of parts) {
		const md = lines.filter((l) => /^\s*\|/.test(l));
		const rows = md.length > 1 ? parseMarkdown(md) : parseCsv(lines.join('\n'));
		// Изречение от AI между таблиците е ред с една клетка.
		const table = rows.filter((r, i) => i === 0 || r.length > 1);
		if (table.length > 1) out.push({ name, rows: table });
	}
	return out;
}

const has = (sheets: Sheet[], name: string) => sheets.some((s) => key(s.name) === key(name));
const NOT_TEMPLATE = 'Не намирам листовете „Сграда“ и „Обекти“. Копирайте целия отговор на AI, заедно с редовете „### Сграда“ и „### Обекти“.';

/** Шаблонът от файл (.xlsx, .ods) или от текст. */
export function readTemplate(name: string, data: Uint8Array): Sheet[] {
	const zip = data[0] === 0x50 && data[1] === 0x4b;
	const sheets = zip ? readFile(name, data) : readTemplateText(decode(data));
	if (zip || (has(sheets, 'Обекти') && has(sheets, 'Сграда'))) return sheets;
	// Стар Excel, PDF или снимка: readFile казва какво да се направи.
	readFile(name, data);
	if (/\.(xlsx|ods|xls)$/i.test(name)) throw new Error('Файлът не е Excel таблица или е повреден. Отворете го в Excel, запишете го наново като .xlsx и го изберете пак.');
	throw new Error(NOT_TEMPLATE);
}
export function readAnswer(raw: string): Sheet[] {
	const sheets = readTemplateText(raw);
	if (!has(sheets, 'Обекти') || !has(sheets, 'Сграда')) throw new Error(NOT_TEMPLATE);
	return sheets;
}

/** Проверка на отговора. Празните листове и колони AI ги пропуска по наша молба, затова за тях не се казва. */
export function checkAnswer(sheets: Sheet[], today: string): ImportResult {
	const r = importBook(sheets, today);
	return { ...r, issues: r.issues.filter((i) => i.level !== 'info' || !/липсва и се приема за праз/.test(i.text)) };
}

/** Бележките от проверката, готови да се върнат на AI. */
export const issuesForAi = (issues: Issue[]) =>
	[
		'Domovapp провери резултата и намери това. Поправи го и върни пак всичко в същия вид (### и името на листа, после таблицата). Не измисляй липсващото, а ме попитай.',
		'Редовете се броят в самия лист: ред 1 е заглавният.',
		...issues.filter((i) => i.level !== 'info').map((i) => `- ${i.sheet}${i.row ? `, ред ${i.row}` : ''}: ${i.text}`)
	].join('\n');

export interface Contacts {
	sheets: Sheet[];
	/** Колко имота получиха контакт. */
	count: number;
	/** Номера от списъка, които ги няма в „Обекти“ или са в няколко входа. */
	unknown: string[];
}

/**
 * Добавя контакти от отделен списък на домоуправителя (RG-57). Всичко става в браузъра.
 * Контактите от списъка заместват тези от AI за същия имот.
 */
export function addContacts(base: Sheet[], lists: Sheet[], year: number): Contacts {
	const head: string[] = [...COLUMNS.Хора];
	const column = (s: Sheet | undefined, col: string) => {
		const i = s?.rows.findIndex((r) => r.some((c) => typeof c === 'string' && key(c) === key('Имот №'))) ?? -1;
		return { from: i + 1, at: i < 0 ? -1 : s!.rows[i].findIndex((c) => typeof c === 'string' && key(c) === key(col)) };
	};
	const units = base.find((s) => key(s.name) === key('Обекти'));
	const no = column(units, 'Имот №');
	const ent = column(units, 'Вход');
	const bld = column(units, 'Сграда');
	const id = (c: Cell | undefined) => fold(text(c)).replace(/\s+/g, '');
	const known = no.at < 0 ? [] : units!.rows.slice(no.from).filter((r) => !isBlank(r[no.at])).map((r) => ({ number: r[no.at], entrance: ent.at < 0 ? null : (r[ent.at] ?? null), building: bld.at < 0 ? null : (r[bld.at] ?? null) }));

	const rows = new Map<(typeof known)[number], Cell[]>();
	const unknown: string[] = [];
	for (const [n, list] of lists.entries()) {
		const t = guess(list.rows, list.name, `c${n}`, year);
		const col = (f: string) => t.cols.indexOf(f);
		if (t.kind !== 'units' || col('number') < 0 || ['name', 'phone', 'email'].every((f) => col(f) < 0)) continue;
		for (const r of t.rows.slice(bodyStart(t))) {
			const ref = parseUnit(r[col('number')]);
			const person = ['name', 'phone', 'email'].map((f) => (col(f) < 0 || isBlank(r[col(f)]) ? null : text(r[col(f)])));
			if (!ref || person.every((p) => !p)) continue;
			const where = ref.entrance || (col('entrance') < 0 ? '' : text(r[col('entrance')]));
			const hits = known.filter((u) => id(u.number) === id(ref.number) && (!where || isBlank(u.entrance) || id(u.entrance) === id(where)));
			if (hits.length !== 1) {
				unknown.push(`${text(r[col('number')])}${where ? ` (вх. ${where})` : ''}`);
				continue;
			}
			if (rows.has(hits[0])) continue;
			const [name, phone, email] = person;
			const value: Record<string, Cell> = { Сграда: hits[0].building, Вход: hits[0].entrance, 'Имот №': hits[0].number, Име: name, Телефон: phone, Имейл: email, 'Основен контакт': 'Да' };
			rows.set(hits[0], head.map((h) => value[h] ?? null));
		}
	}
	if (!rows.size) return { sheets: base, count: 0, unknown };

	// Хората от AI остават само за имотите, които ги няма в списъка.
	const old = base.find((s) => key(s.name) === key('Хора'));
	const oldNo = column(old, 'Имот №');
	const oldEnt = column(old, 'Вход');
	const taken = [...rows.keys()];
	const kept = oldNo.at < 0 ? [] : old!.rows.slice(oldNo.from).filter((r) => !isBlank(r[oldNo.at]) && !taken.some((u) => id(u.number) === id(r[oldNo.at]) && (oldEnt.at < 0 || isBlank(r[oldEnt.at]) || id(u.entrance) === id(r[oldEnt.at]))));
	const titles = oldNo.at < 0 ? [] : old!.rows[oldNo.from - 1];
	const again = kept.map((r) => head.map((h) => { const i = titles.findIndex((c) => typeof c === 'string' && key(c) === key(h)); return i < 0 ? null : (r[i] ?? null); }));
	const people: Sheet = { name: 'Хора', rows: [head, ...rows.values(), ...again] };
	return { sheets: [...base.filter((s) => s !== old), people], count: rows.size, unknown };
}
