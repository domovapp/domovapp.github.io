/**
 * Проверка и поправки преди внасяне (RG-117…RG-120). Поправките стоят отделно от файла: върху копие на листовете се
 * слагат сменените клетки, махнатите и добавените редове и importBook() се пуска наново. Затова всяко поле е поправимо,
 * сборовете са от истинското ядро, а поправен ред остава същият запис.
 */
import type { Theme, UnitKind } from '../core/types.ts';
import { COLUMNS, FIELDS, findSheet, idKey, importBook, isBlank, key, KIND_WORD, KINDS, locate, METHOD_WORD, nameKey, readDate, readMonth, text, type Field, type ImportResult, type Issue, type SheetName } from './importer.ts';
import type { Cell, Sheet } from './xlsx.ts';

/** Листовете, които се преглеждат. „Информация“ не влиза в Domovapp и в нея понякога има пароли, затова не се пази. */
export const SHEETS = (Object.keys(COLUMNS) as SheetName[]).filter((s) => s !== 'Информация');

export interface Draft {
	/** „Обекти|n5|Етаж“ → новата стойност и каквото е пишело във файла. */
	cells: Record<string, { v: string; was: string }>;
	/** „Обекти|n5“ → '' или редът, заради който е махнат. */
	gone: Record<string, string>;
	added: Array<{ sheet: SheetName; key: string }>;
	/** Съмнения, за които човекът е казал „Вярно е“. */
	right: Record<string, true>;
	/** Редове, за които файлът да измести вече внесеното в сградата. */
	take: Record<string, true>;
	/** Проверени раздели. */
	checked: Record<string, true>;
	/** Сборовете от старата таблица на човека, за сравнение. */
	own: Record<string, string>;
	theme?: Theme;
	/** Какво виждат съседите (RG-131): няма го във файла, избира се при „Постройте сградата“. */
	sees?: { showDebts?: boolean; callPhone?: string };
}
export const emptyDraft = (): Draft => ({ cells: {}, gone: {}, added: [], right: {}, take: {}, checked: {}, own: {} });
/** Има ли нещо, което човекът би загубил. */
export const hasEdits = (d: Draft) => !!(Object.keys(d.cells).length || Object.keys(d.gone).length || d.added.length || Object.keys(d.right).length || Object.keys(d.take).length || Object.keys(d.checked).length || Object.values(d.own).some(Boolean) || d.theme || d.sees);

const TYPE: Record<string, 'money' | 'date' | 'month' | 'number'> = {
	'Дължи (€)': 'money', 'Платено напред (€)': 'money', 'Сума (€)': 'money',
	Дата: 'date', 'Платена на': 'date',
	Месец: 'month', 'От месец': 'month', 'До месец': 'month', 'Първи месец': 'month'
};
const MONEY_FIELDS = new Set<string>(['Пари в касата в началото', 'Сума за фонда на месец', 'Събрано във фонда в началото', 'Годишна вноска, обитаван имот', 'Годишна вноска, необитаван имот']);

/** Клетката като текст за поле. Каквото не се разбира, се показва както е, за да се види грешката. */
export function shown(c: Cell | undefined, col: string): string {
	if (isBlank(c)) return '';
	const type = TYPE[col] ?? (MONEY_FIELDS.has(col) ? 'money' : undefined);
	if (type === 'date') return readDate(c!) ?? text(c);
	if (type === 'month') return readMonth(c!) ?? text(c);
	// „20“ и „20,5“ от текст се виждат като всяка друга сума; повече знаци остават, за да се види закръглянето.
	if (type === 'money' && typeof c === 'string' && /^-?\d+([.,]\d{1,2})?$/.test(c.trim())) return Number(c.trim().replace(',', '.')).toFixed(2).replace('.', ',');
	if (typeof c === 'number') return (type === 'money' ? (Math.round(Number((c * 100).toFixed(6))) / 100).toFixed(2) : String(Math.round(c * 1e6) / 1e6)).replace('.', ',');
	if (typeof c === 'object' && c && 'percent' in c) return String(Math.round(c.percent * 1e6) / 1e6).replace('.', ',');
	if (col === 'Вид') {
		const k = KINDS.get(key(text(c)));
		return k ? KIND_WORD[k] : text(c);
	}
	return text(c);
}

/** Прочетеният файл, готов за преглед: всички листове и колони ги има, а първоначалният резултат пази номерата. */
export interface Base {
	sheets: Sheet[];
	/** Номерата на редовете от непоправения файл. */
	ids: Array<[string, string]>;
	/** Бележки, които не зависят от поправките. */
	notes: Issue[];
}

const last = (s: Sheet) => s.rows.length;
export function openFile(raw: Sheet[], today: string): Base {
	const first = importBook(raw, today);
	const sheets: Sheet[] = SHEETS.map((name) => {
		const src = findSheet(raw, name);
		const place = src ? locate(src.rows, name) : null;
		if (src && !place && src.rows.some((r) => r.some((c) => !isBlank(c)))) return { name, rows: src.rows.map((r) => [...r]) };
		if (!src || !place) return { name, rows: [[...COLUMNS[name]]] };
		const rows = src.rows.map((r) => [...r]);
		const head = rows[place.head];
		for (const col of COLUMNS[name]) if (!place.at.has(col)) head.push(col);
		return { name, rows };
	});
	const put = (name: SheetName, values: Record<string, Cell>) => {
		const s = findSheet(sheets, name)!;
		const at = locate(s.rows, name)!.at;
		const row: Cell[] = [];
		for (const [col, v] of Object.entries(values)) row[at.get(col)!] = v;
		s.rows.push(Array.from(row, (c) => c ?? null));
	};
	// Без входове и категории във файла програмата си слага свои: тук стават редове, за да може и те да се поправят.
	const empty = (name: SheetName) => {
		const s = findSheet(sheets, name)!;
		const place = locate(s.rows, name);
		return !!place && !s.rows.slice(place.head + 1).some((r) => [...place.at.values()].some((i) => !isBlank(r[i])));
	};
	if (first.book && empty('Входове')) for (const e of first.book.entrances) put('Входове', { Сграда: first.book.buildings.find((b) => b.id === e.buildingId)?.name ?? null, Вход: e.name });
	if (first.book && empty('Категории'))
		for (const c of first.book.categories) put('Категории', { Категория: c.name, 'Как се дели': METHOD_WORD[c.method], 'Само за вид': c.onlyKinds?.map((k) => KIND_WORD[k]).join(', ') ?? null, 'Без етажи': c.exceptFloors?.join(', ') ?? null });
	// Идеални части като дроби: минават на проценти, иначе една поправка би сменила смисъла на останалите.
	const units = findSheet(sheets, 'Обекти')!;
	const at = locate(units.rows, 'Обекти')?.at.get('Ид. части (%)');
	const rowOf = new Map([...first.given.ids].filter(([k]) => k.startsWith('Обекти|')).map(([k, id]) => [id, Number(k.split('|')[1])]));
	if (first.book && at !== undefined)
		for (const u of first.book.units) {
			const n = rowOf.get(u.id) ?? 0;
			const c = units.rows[n - 1]?.[at];
			if (typeof c === 'number' && u.idealPart && Math.abs(c - u.idealPart) > 1e-6) units.rows[n - 1][at] = { percent: u.idealPart };
		}
	// Всяко поле от „Сграда“ има точно един ред.
	const s = findSheet(sheets, 'Сграда')!;
	const place = locate(s.rows, 'Сграда');
	if (place) {
		const [f, v] = [place.at.get('Поле')!, place.at.get('Стойност')!];
		for (const field of FIELDS) {
			const rows = s.rows.slice(place.head + 1).filter((r) => key(text(r[f])) === key(field));
			const live = rows.filter((r) => !isBlank(r[v])).at(-1) ?? rows[0];
			for (const r of rows) if (r !== live) r[v] = null;
			if (!live) put('Сграда', { Поле: field });
		}
	}
	const again = importBook(sheets, today, first.given.ids);
	return { sheets, ids: [...again.given.ids], notes: first.issues.filter((i) => i.sheet === 'Информация' && !/липсва/.test(i.text) && i.row === undefined).concat(first.issues.filter((i) => i.sheet === 'Информация' && i.row !== undefined).slice(0, 1).map((i) => ({ ...i, row: undefined }))) };
}

export interface Row {
	sheet: SheetName;
	key: string;
	/** Редът в листа: същият като във файла; добавените са под последния. */
	n: number;
	added: boolean;
	gone: boolean;
	/** Поправените колони и какво е пишело във файла. */
	was: Map<string, string>;
	get(col: string): string;
	/** Номерът на записа, който става от този ред. */
	id?: string;
}
export interface View {
	base: Base;
	draft: Draft;
	result: ImportResult;
	rows: Record<SheetName, Row[]>;
	fields: Map<Field, Row>;
	/** Редът на записа. */
	byId: Map<string, Row>;
	/** Записите, които човекът е поправил: само те сменят вече внесеното (RG-119). */
	touched: Set<string>;
	/** Имотът, към който сочи ред от друг лист. */
	unitOf(r: Row): Row | undefined;
	at(sheet: string, n?: number): Row | undefined;
}
const cellKey = (r: { sheet: string; key: string }, col: string) => `${r.sheet}|${r.key}|${col}`;
export const rowKey = (r: { sheet: string; key: string }) => `${r.sheet}|${r.key}`;

/** Файлът с поправките: редовете за екрана и резултатът от истинското ядро. */
export function view(base: Base, draft: Draft, today: string): View {
	const rows = {} as Record<SheetName, Row[]>;
	const fields = new Map<Field, Row>();
	const sheets = base.sheets.map((s) => {
		const name = s.name as SheetName;
		rows[name] = [];
		const place = locate(s.rows, name);
		if (!place) return s;
		const out = s.rows.slice();
		const line = (k: string, n: number, source: Cell[] | null) => {
			const at = `${name}|${k}`;
			const gone = at in draft.gone;
			const cells = [...(source ?? [])];
			const was = new Map<string, string>();
			for (const [col, i] of place.at) {
				const c = draft.cells[`${at}|${col}`];
				if (!c) continue;
				cells[i] = c.v || null;
				if (source) was.set(col, c.was);
			}
			const r: Row = { sheet: name, key: k, n, added: !source, gone, was, get: (col) => shown(cells[place.at.get(col)!], name === 'Сграда' && col === 'Стойност' ? text(cells[place.at.get('Поле')!]) : col), id: undefined };
			rows[name].push(r);
			out[n - 1] = gone ? [] : Array.from(cells, (c) => c ?? null);
			if (name === 'Сграда') {
				const f = FIELDS.find((x) => key(x) === key(text(cells[place.at.get('Поле')!])));
				if (f) fields.set(f, r);
			}
		};
		s.rows.forEach((r, i) => {
			if (i > place.head && [...place.at.values()].some((c) => !isBlank(r[c]))) line(`n${i + 1}`, i + 1, r);
		});
		draft.added.filter((a) => a.sheet === name).forEach((a, i) => line(a.key, last(s) + 1 + i, null));
		return { name, rows: out };
	});
	const result = importBook(sheets, today, new Map(base.ids));
	const byId = new Map<string, Row>();
	const touched = new Set<string>();
	const index = new Map<string, Row>(Object.values(rows).flatMap((list) => list.map((r) => [`${r.sheet}|${r.n}`, r] as const)));
	for (const [k, id] of result.given.ids) {
		const r = index.get(k);
		if (!r) continue;
		r.id = id;
		byId.set(id, r);
		if (r.was.size || draft.take[rowKey(r)]) touched.add(id);
	}
	const places = result.book;
	const inBook = new Map(places?.units.map((u) => [u.id, u]));
	const seen = new Set<string>();
	const named = rows.Обекти.filter((r) => !r.gone).map((r) => {
		const e = places?.entrances.find((x) => x.id === inBook.get(r.id ?? '')?.entranceId);
		return { r, no: idKey(r.get('Имот №')), e: idKey(e?.name ?? r.get('Вход')), b: idKey(places?.buildings.find((x) => x.id === e?.buildingId)?.name ?? r.get('Сграда')) };
	}).filter((x) => {
		// Повторен имот: хората и плащанията са на първия, както ги разбира и importBook().
		const k = `${x.b}|${x.e}|${x.no}`;
		return !seen.has(k) && !!seen.add(k);
	});
	const find = (ref: string, e = '', b = ''): Row | undefined => {
		const pick = (no: string, en: string, bl: string) => named.filter((x) => x.no === idKey(no) && (!en || x.e === idKey(en)) && (!bl || x.b === idKey(bl)));
		let hits = pick(ref, e, b);
		if (!hits.length && ref.includes('/')) {
			const p = ref.split('/').map((x) => x.trim());
			hits = p.length === 3 ? pick(p[2], p[1], p[0]) : pick(p.slice(1).join('/'), p[0], b);
		}
		return hits.length === 1 ? hits[0].r : undefined;
	};
	const unitOf = (r: Row) => find(r.get('Имот №'), r.get('Вход'), r.get('Сграда'));
	// Поправен телефон или остатък е поправка на имота.
	for (const s of ['Хора', 'Начални салда', 'Освобождавания'] as const) for (const r of rows[s]) if (!r.gone && (r.was.size || r.added)) {
		const id = unitOf(r)?.id;
		if (id) touched.add(id);
	}
	return { base, draft, result, rows, fields, byId, touched, unitOf, at: (sheet, n) => index.get(`${sheet}|${n}`) };
}

// ── Поправки. Всяка връща нова чернова, за да може да се върне назад. ──

function set(v: View, d: Draft, r: Row, col: string, value: string) {
	const k = cellKey(r, col);
	const was = d.cells[k]?.was ?? r.get(col);
	const next = value.trim();
	if (!r.added && next === was) delete d.cells[k];
	else d.cells[k] = { v: next, was: r.added ? '' : was };
}
const copy = (d: Draft): Draft => ({ ...d, cells: { ...d.cells }, gone: { ...d.gone }, added: [...d.added], right: { ...d.right }, take: { ...d.take }, checked: { ...d.checked }, own: { ...d.own } });
const tokens = (s: string) => s.split(/[,;]/).map((x) => x.trim()).filter(Boolean);

/** Листовете, в които има списък с имоти в една клетка. */
const LISTS: Array<[SheetName, string]> = [['Обекти', 'Общ собственик с имот'], ['Категории', 'Само за имоти'], ['Разходи', 'Имот на съседа']];
const LINKED: SheetName[] = ['Хора', 'Начални салда', 'Освобождавания', 'Плащания'];
const live = (v: View, s: SheetName) => v.rows[s].filter((r) => !r.gone);

/** Сочи ли думата от списъка към този имот: първо в същия вход, после навсякъде. */
function points(v: View, from: Row, word: string, unit: Row): boolean {
	const probe = (e: string, b: string) => v.unitOf({ ...from, get: (c) => (c === 'Имот №' ? word : c === 'Вход' ? e : c === 'Сграда' ? b : '') });
	return ((from.sheet === 'Обекти' && probe(from.get('Вход'), from.get('Сграда'))) || probe('', '')) === unit;
}

/** Сменя клетка. Ново име на имот, вход, сграда или категория се пренася навсякъде, където се споменава. */
export function edit(v: View, r: Row, col: string, value: string): Draft {
	const d = copy(v.draft);
	const next = value.trim();
	const old = r.get(col);
	if (next === old) return v.draft;
	if (r.sheet === 'Обекти' && next && ['Имот №', 'Вход', 'Сграда'].includes(col)) {
		for (const s of LINKED) for (const x of live(v, s)) if (v.unitOf(x) === r) {
			set(v, d, x, col, next);
			// „А/7“ в една клетка става отделни колони.
			if (x.get('Имот №').includes('/')) for (const c of ['Имот №', 'Вход', 'Сграда']) set(v, d, x, c, c === col ? next : r.get(c));
		}
		for (const [s, c] of LISTS) for (const x of live(v, s)) {
			const words = tokens(x.get(c));
			if (!words.some((w) => points(v, x, w, r))) continue;
			const [e, no] = [col === 'Вход' ? next : r.get('Вход'), col === 'Имот №' ? next : r.get('Имот №')];
			set(v, d, x, c, words.map((w) => (points(v, x, w, r) ? (e && (w.includes('/') || col !== 'Имот №') ? `${e}/${no}` : no) : w)).join(', '));
		}
	}
	if (r.sheet === 'Категории' && col === 'Категория' && next) {
		const same = (w: string) => nameKey(w) === nameKey(old);
		for (const x of live(v, 'Разходи')) if (same(x.get('Категория'))) set(v, d, x, 'Категория', next);
		for (const x of live(v, 'Освобождавания')) {
			const all = x.get('От какво');
			if (same(all)) set(v, d, x, 'От какво', next);
			else if (tokens(all).some(same)) set(v, d, x, 'От какво', tokens(all).map((w) => (same(w) ? next : w)).join(', '));
		}
	}
	if (r.sheet === 'Входове' && next) {
		const others = live(v, 'Входове').filter((x) => x !== r);
		const inside = (x: Row) => !x.get('Сграда') || idKey(x.get('Сграда')) === idKey(r.get('Сграда'));
		if (col === 'Вход') {
			for (const s of ['Обекти', 'Разходи', ...LINKED] as SheetName[]) for (const x of live(v, s)) if (idKey(x.get('Вход')) === idKey(old) && inside(x)) set(v, d, x, 'Вход', next);
			for (const [s, c] of LISTS) for (const x of live(v, s)) if (tokens(x.get(c)).some((w) => w.includes('/'))) set(v, d, x, c, tokens(x.get(c)).map((w) => { const p = w.split('/'); const i = p.length - 2; if (i >= 0 && idKey(p[i]) === idKey(old)) p[i] = next; return p.join('/'); }).join(', '));
		} else {
			for (const x of others) if (idKey(x.get('Сграда')) === idKey(old)) set(v, d, x, 'Сграда', next);
			for (const s of ['Обекти', 'Разходи', ...LINKED] as SheetName[]) for (const x of live(v, s)) if (old && idKey(x.get('Сграда')) === idKey(old)) set(v, d, x, 'Сграда', next);
		}
	}
	set(v, d, r, col, next);
	return d;
}
/** Редове, които да изместят вече внесеното. */
export function take(v: View, list: Row[]): Draft {
	const d = copy(v.draft);
	for (const r of list) d.take[rowKey(r)] = true;
	return d;
}
/** Няколко клетки на един ред наведнъж, без пренасяне. */
export function editMany(v: View, changes: Array<[Row, string, string]>): Draft {
	const d = copy(v.draft);
	for (const [r, col, value] of changes) set(v, d, r, col, value);
	return d;
}
/** Подредените по етажи имоти: само тези, които си сменят етажа. */
export const toFloors = (v: View, moved: Array<{ id: string; floor: number }>): Draft => editMany(v, moved.flatMap((u): Array<[Row, string, string]> => (v.byId.has(u.id) ? [[v.byId.get(u.id)!, 'Етаж', String(u.floor)]] : [])));
/** Поле от лист „Сграда“. */
export const setField = (v: View, f: Field, value: string): Draft => editMany(v, [[v.fields.get(f)!, 'Стойност', value]]);
export const field = (v: View, f: Field) => v.fields.get(f)?.get('Стойност') ?? '';

export function addRow(v: View, sheet: SheetName, values: Record<string, string>): { draft: Draft; key: string } {
	const d = copy(v.draft);
	const k = `a${1 + Math.max(0, ...d.added.map((a) => Number(a.key.slice(1))))}`;
	d.added.push({ sheet, key: k });
	for (const [col, value] of Object.entries(values)) if (value) d.cells[`${sheet}|${k}|${col}`] = { v: value, was: '' };
	return { draft: d, key: k };
}

/** Редовете, които си отиват заедно с този: хората, салдото и плащанията на имота; сметките на категорията. */
export function along(v: View, r: Row): Row[] {
	if (r.sheet === 'Обекти') return LINKED.flatMap((s) => live(v, s).filter((x) => v.unitOf(x) === r));
	if (r.sheet === 'Категории') {
		const same = (w: string) => nameKey(w) === nameKey(r.get('Категория'));
		// Повторена категория: сметките остават при другата.
		if (live(v, 'Категории').some((x) => x !== r && same(x.get('Категория')))) return [];
		return [...live(v, 'Разходи').filter((x) => same(x.get('Категория'))), ...live(v, 'Освобождавания').filter((x) => same(x.get('От какво')) || (tokens(x.get('От какво')).length > 0 && tokens(x.get('От какво')).every(same)))];
	}
	return [];
}
export function drop(v: View, list: Row[]): Draft {
	const d = copy(v.draft);
	for (const r of list) {
		if (rowKey(r) in d.gone) continue;
		d.gone[rowKey(r)] = '';
		for (const x of along(v, r)) if (!(rowKey(x) in d.gone)) d.gone[rowKey(x)] = rowKey(r);
	}
	const units = list.filter((r) => r.sheet === 'Обекти');
	const cats = list.filter((r) => r.sheet === 'Категории').map((r) => nameKey(r.get('Категория')));
	if (units.length) for (const [s, c] of LISTS) for (const x of live(v, s)) {
		const words = tokens(x.get(c));
		const rest = words.filter((w) => !units.some((u) => points(v, x, w, u)));
		if (rest.length !== words.length && s !== 'Разходи') set(v, d, x, c, rest.join(', '));
	}
	if (cats.length) for (const x of live(v, 'Освобождавания')) {
		const words = tokens(x.get('От какво'));
		const rest = words.filter((w) => !cats.includes(nameKey(w)));
		if (rest.length && rest.length !== words.length) set(v, d, x, 'От какво', rest.join(', '));
	}
	return d;
}
/** Връща махнат ред и каквото е отишло заради него. */
export function restore(v: View, r: Row): Draft {
	const d = copy(v.draft);
	const k = rowKey(r);
	delete d.gone[k];
	for (const [x, why] of Object.entries(d.gone)) if (why === k) delete d.gone[x];
	return d;
}
/** Изчиства колона от всички редове: телефоните, площите, бележките… */
export function clearColumns(v: View, sheet: SheetName, cols: string[]): Draft {
	return editMany(v, live(v, sheet).flatMap((r) => cols.filter((c) => r.get(c)).map((c): [Row, string, string] => [r, c, ''])));
}
export const filled = (v: View, sheet: SheetName, cols: string[]) => live(v, sheet).filter((r) => cols.some((c) => r.get(c))).length;

/**
 * Друга основа: добавени са контакти или таблиците са проверени наново с други избори. Поправка остава, ако редът ѝ е същият,
 * дори да е отишъл на друго място; ред, който вече е друг, не получава чужда поправка.
 */
export function rebase(base: Base, draft: Draft, old: Base, today: string): Draft {
	const rows = (b: Base) => Object.values(view(b, emptyDraft(), today).rows).flat();
	const mark = (r: Row) => `${r.sheet}|${COLUMNS[r.sheet].map((c) => (c === 'Пояснение' ? '' : r.get(c))).join('|')}`;
	const next = new Map<string, Row[]>();
	for (const r of rows(base)) next.set(mark(r), [...(next.get(mark(r)) ?? []), r]);
	const moved = new Map<string, string>(draft.added.map((a) => [rowKey(a), rowKey(a)]));
	for (const r of rows(old)) {
		const same = next.get(mark(r)) ?? [];
		const hit = same.find((x) => x.key === r.key) ?? (same.length === 1 ? same[0] : undefined);
		if (hit) moved.set(rowKey(r), rowKey(hit));
	}
	const keep = <T>(from: Record<string, T>, to = (v: T) => v): Record<string, T> =>
		Object.fromEntries(Object.entries(from).flatMap(([k, v]) => {
			const [sheet, row, ...rest] = k.split('|');
			const at = moved.get(`${sheet}|${row}`);
			return at ? [[[at, ...rest].join('|'), to(v)]] : [];
		}));
	return { ...draft, cells: keep(draft.cells), gone: keep(draft.gone, (why) => (why ? (moved.get(why) ?? '') : why)), right: { ...draft.right }, take: keep(draft.take) };
}

/** Видовете имоти като думи за клетка; празно значи всички. */
export const kindsCell = (kinds?: UnitKind[]) => (kinds ?? []).map((k) => KIND_WORD[k]).join(', ');
