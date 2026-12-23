/**
 * „Преводач“ на чужди таблици (RG-43): справка от друго приложение или своя таблица → листовете на
 * нашия шаблон. Проверките и прегледът после са същите като при шаблона (importer.ts).
 */
import { accounts, allCharges, chargesForMonth } from '../core/ledger.ts';
import { formatEur, type Cents } from '../core/money.ts';
import { monthLabel } from '../core/months.ts';
import { low, unitName } from '../core/names.ts';
import { LIVING_KINDS } from '../core/setup.ts';
import { SHARES_DEFAULT, type SharesRule } from '../core/timeline.ts';
import type { Book, FundMethod, Method, UnitKind } from '../core/types.ts';
import { COLUMNS, fold, isBlank, KINDS, MONTHS, METHOD_WORD, key, KIND_WORD, readDate, readMonth, text } from './importer.ts';
import type { Cell, Sheet } from './xlsx.ts';

export type TableKind = 'units' | 'payments' | 'expenses' | 'gridPay' | 'gridDue' | 'gridExp' | 'skip';

export const TABLE_KIND: Record<TableKind, string> = {
	units: 'Имоти, хора, салда',
	payments: 'Плащания (ред за всяко плащане)',
	expenses: 'Сметки на входа (ред за всяка сметка)',
	gridPay: 'Платено по месеци (имоти × месеци)',
	gridDue: 'Начислено по месеци и остатъци (имоти × месеци)',
	gridExp: 'Сметки по месеци (категории × месеци)',
	skip: 'Не я внасяй'
};

/** Полето, което се чете от колона. За таблица по месеци: "m:2026-05". */
export type Field = string;

/** поле → [име за избор, думи в заглавието]. Редът е важен: първото точно съвпадение печели. */
const FIELDS: Record<'units' | 'payments' | 'expenses', Record<string, [string, string[]]>> = {
	units: {
		number: ['Имот №', ['имот', 'имот №', 'ап', 'апартамент', 'апартамент №', 'обект', 'обект №', 'номер', '№', 'жилище', 'самостоятелен обект', 'номер на имот', 'ап №', 'номер на апартамент', 'име на собствеността', 'собственост', 'unit', 'apartment']],
		entrance: ['Вход', ['вход', 'вх']],
		building: ['Сграда', ['сграда', 'блок', 'бл']],
		floor: ['Етаж', ['етаж', 'ет', 'floor']],
		kind: ['Вид', ['вид', 'тип', 'вид имот', 'тип имот', 'вид на обекта', 'тип на обекта', 'предназначение']],
		area: ['Площ', ['площ', 'квадратура', 'кв м', 'м2', 'м²', 'площ м2', 'площ кв м', 'застроена площ', 'area']],
		ideal: ['Идеални части %', ['ид части', 'идеални части', 'ид ч', 'идеални части %', '% идеални части', 'процент идеални части', 'ид части %', 'проценти']],
		occupancy: ['Обитаван или не', ['статус', 'обитаван', 'обитаван необитаван', 'обитаем', 'състояние']],
		residents: ['Живущи', ['живущи', 'обитатели', 'брой обитатели', 'брой живущи', 'бр живущи', 'бр обитатели', 'хора', 'брой хора', 'души', 'бр хора', 'жители', 'членове']],
		kids: ['Деца под 6 г.', ['деца', 'деца под 6', 'деца под 6 г', 'деца до 6 г', 'деца под 6 години']],
		pets: ['Животни', ['животни', 'домашни любимци', 'брой домашни любимци', 'кучета', 'бр животни', 'домашни животни', 'любимци']],
		name: ['Име', ['име', 'собственик', 'собственици', 'титуляр', 'име на собственик', 'лице за контакт', 'обитател', 'абонат', 'ползвател', 'име и фамилия', 'фамилия', 'клиент', 'контакт', 'име на собственика']],
		phone: ['Телефон', ['телефон', 'тел', 'gsm', 'мобилен', 'телефон за контакт', 'телефони']],
		email: ['Имейл', ['имейл', 'email', 'e mail', 'мейл', 'ел поща', 'имейл за контакт', 'електронна поща']],
		owes: ['Дължи', ['дължи', 'дължимо', 'дължима сума', 'задължение', 'задължения', 'стари задължения', 'стари дългове', 'за плащане', 'неплатено', 'неплатени', 'остатък за плащане', 'дълг', 'дължими', 'общо дължимо', 'общо задължение', 'общо задължения', 'сума за плащане']],
		ahead: ['Платено напред', ['платено напред', 'надплатено', 'аванс', 'предплатено', 'кредит', 'надвнесено', 'предплатена сума']],
		balance: ['Салдо (плюс или минус)', ['салдо', 'баланс', 'лична сметка', 'крайно салдо', 'салдо към дата', 'balance']],
		owner: ['Общ собственик с имот', ['общ собственик с имот', 'общ собственик']],
		// Когато гаражът и мазето са на реда на апартамента.
		storage: ['Мазе № (на същия)', ['мазе', 'мазе №', 'мазета', 'склад', 'склад №', 'таван', 'таван №', 'избено помещение']],
		storageArea: ['Мазе, площ', ['мазе кв м', 'площ на мазе', 'площ на мазето']],
		garage: ['Гараж № (на същия)', ['гараж', 'гараж №', 'гаражи', 'гаражна клетка', 'гараж клетка']],
		garageArea: ['Гараж, площ', ['гараж кв м', 'площ на гараж', 'площ на гаража']],
		parking: ['Паркомясто № (на същия)', ['паркомясто', 'паркомясто №', 'парко място', 'парко място №', 'парко м', 'парко м №', 'паркинг', 'паркинг №', 'паркоместа']],
		parkingArea: ['Паркомясто, площ', ['паркомясто кв м', 'площ на паркомясто']]
	},
	payments: {
		number: ['Имот №', ['имот', 'имот №', 'ап', 'апартамент', 'апартамент №', 'обект', 'номер на имот', 'жилище', 'ап №', 'собственост', 'от имот', 'самостоятелен обект', 'unit']],
		date: ['Дата', ['дата', 'дата на плащане', 'платено на', 'date', 'ден', 'дата на плащането', 'вальор', 'месец', 'за месец']],
		amount: ['Сума', ['сума', 'платено', 'платена сума', 'внесено', 'внесена сума', 'стойност', 'amount', 'сума евро', 'сума €', 'плащане', 'общо']],
		entrance: ['Вход', ['вход', 'вх']],
		building: ['Сграда', ['сграда', 'блок', 'бл']],
		method: ['Начин', ['начин', 'начин на плащане', 'метод', 'метод на плащане', 'тип плащане']],
		receipt: ['Разписка №', ['разписка', 'разписка №', 'квитанция', 'квитанция №', 'номер', '№', 'документ №', 'касова бележка']],
		note: ['Бележка', ['бележка', 'основание', 'забележка', 'описание', 'за какво', 'коментар', 'период']]
	},
	expenses: {
		date: ['Дата или месец', ['дата', 'месец', 'дата на плащане', 'платена на', 'date', 'дата на разход', 'период', 'за месец']],
		category: ['Категория', ['категория', 'вид разход', 'разход', 'тип', 'вид', 'тип разход', 'разходи', 'услуга', 'перо', 'наименование']],
		amount: ['Сума', ['сума', 'стойност', 'amount', 'сума евро', 'сума €', 'платено', 'общо', 'цена', 'разход €']],
		entrance: ['Вход', ['вход', 'вх']],
		doc: ['Документ №', ['документ', 'документ №', 'фактура', 'фактура №', 'номер на документ', '№ документ', 'касова бележка']],
		note: ['Бележка', ['бележка', 'описание', 'забележка', 'коментар', 'основание', 'детайли']],
		supplier: ['Доставчик', ['доставчик', 'фирма', 'контрагент', 'получател']],
		fund: ['Фонд', ['фонд', 'от фонд', 'каса', 'сметка']]
	}
};

/** Какво за имота може да има до месеците. */
const GRID_UNIT = ['number', 'entrance', 'building', 'occupancy'];
/** Сборни колони до месеците: „Предишни години“, „Платено 2026“, „Оставащи“. Годината в заглавието не пречи. */
const GRID_SUM: Record<string, [string, string[]]> = {
	opening: ['Остатък отпреди', ['остатък отпреди', 'предишни години', 'предишна година', 'предходни години', 'предходна година', 'минали години', 'минала година', 'отпреди', 'пренесено', 'стар остатък', 'старо салдо', 'начално салдо']],
	paid: ['Платено общо', ['платено общо', 'платено', 'общо платено', 'внесено', 'внесено общо', 'общо внесено', 'платена сума']],
	balance: ['Остатък сега (плюс или минус)', ['остатък сега', 'остатък', 'оставащи', 'оставащо', 'остава', 'салдо', 'крайно салдо', 'баланс', 'лична сметка']],
	owes: ['Дължи сега', ['дължи', 'дължи сега', 'дължимо', 'общо дължимо', 'неплатено', 'за плащане', 'задължение']]
};
const EXTRAS = ['storage', 'garage', 'parking'] as const;
export const isGrid = (k: TableKind) => k === 'gridPay' || k === 'gridDue' || k === 'gridExp';

export function fieldsFor(kind: TableKind): Array<{ id: Field; label: string }> {
	if (kind === 'skip') return [];
	// Платеното по месеци вече е в самите месеци.
	if (kind === 'gridPay' || kind === 'gridDue') return [...GRID_UNIT.map((id) => ({ id, label: FIELDS.units[id][0] })), ...Object.entries(GRID_SUM).filter(([id]) => id !== 'paid' || kind === 'gridDue').map(([id, [label]]) => ({ id, label }))];
	if (kind === 'gridExp') return [{ id: 'category', label: 'Категория' }];
	return Object.entries(FIELDS[kind]).map(([id, [label]]) => ({ id, label }));
}

const words = (c: Cell | undefined) => key(text(c).replace(/№/g, ' номерзнак ')).replace(/номерзнак/g, '№');
const LOOKUP = Object.fromEntries(
	Object.entries(FIELDS).map(([kind, fields]) => [kind, new Map(Object.entries(fields).flatMap(([id, [, list]]) => list.map((w) => [words(w), id] as const)))])
) as Record<keyof typeof FIELDS, Map<string, string>>;
const SUMS = new Map(Object.entries(GRID_SUM).flatMap(([id, [, list]]) => list.map((w) => [words(w), id] as const)));

export interface Table {
	id: string;
	/** Откъде е: „файл.xlsx, лист Май“. */
	source: string;
	rows: Cell[][];
	kind: TableKind;
	/** Индекс на заглавния ред. */
	head: number;
	/** Поле за всяка колона; празно — пропуска се. */
	cols: Field[];
	/** Сумите са в лева. */
	bgn: boolean;
	/** Само „Остатък отпреди“ е в лева: стар дълг в таблица, която после е минала на евро. */
	bgnOpening: boolean;
	/** Какво значи минус в колоната „Салдо“. */
	minus: 'owes' | 'ahead';
	/** Година за месеци без година. */
	year: number;
}

/** Месец от заглавие: „май“, „Май 2026“, „05.2026“, „2026-05“, дата. */
export function headMonth(c: Cell | undefined, year: number): string | null {
	if (isBlank(c)) return null;
	const m = readMonth(c!);
	if (m) return m;
	if (typeof c !== 'string') return null;
	const s = c.toLowerCase().replace(/[.,'’`\s]+/g, ' ').replace(/ г$/, '').trim();
	const parts = s.match(/^(\p{L}+)(?: (\d{2}|\d{4}))?$/u);
	if (!parts || parts[1].length < 3) return null;
	const i = MONTHS.findIndex((x) => x === parts[1] || (parts[1].length <= 4 && x.startsWith(parts[1])));
	if (i < 0) return null;
	const y = parts[2] ? (parts[2].length === 2 ? `20${parts[2]}` : parts[2]) : String(year);
	return `${y}-${String(i + 1).padStart(2, '0')}`;
}

/** Начислено, а не платено — по името на листа или файла. */
const DUE_NAME = /сметк|задълж|начисл|дял|такс|разпредел|дълж/;
const PAID_NAME = /плащ|платен|внес|вноск|събран/;
const PAID = /^(пл|плат|внес|paid)/;
const CHARGED = /^(нач|задълж|дълж|такс|due)/;
const TOTAL = /^(общо|всичко|всички|сума|тотал|total|итого|сбор)(\s|$)/;

const width = (rows: Cell[][]) => rows.slice(0, 50).reduce((m, r) => Math.max(m, r.length), 0);

/** Подзаглавия „Нач.“ и „Пл.“ под месеците. */
function subHead(rows: Cell[][], head: number): boolean {
	const cells = (rows[head + 1] ?? []).filter((c) => !isBlank(c)).map(words);
	return cells.filter((w) => PAID.test(w)).length >= 1 && cells.filter((w) => PAID.test(w) || CHARGED.test(w)).length >= Math.min(2, cells.length);
}

/** Първият ред с данни. */
export const bodyStart = (t: Pick<Table, 'rows' | 'head' | 'kind'>) => t.head + (isGrid(t.kind) && subHead(t.rows, t.head) ? 2 : 1);

/** Предлага поле за всяка колона според заглавието. */
export function mapColumns(rows: Cell[][], head: number, kind: TableKind, year: number): Field[] {
	const n = width(rows);
	const top = rows[head] ?? [];
	const out: Field[] = Array.from({ length: n }, () => '');
	if (kind === 'skip') return out;
	const taken = new Set<string>();
	const take = (i: number, id: string | undefined) => {
		if (i < 0 || !id || taken.has(id)) return;
		taken.add(id);
		out[i] = id;
	};
	if (isGrid(kind)) {
		const wanted = kind === 'gridDue' ? CHARGED : PAID;
		const two = subHead(rows, head);
		let current: string | null = null;
		for (let i = 0; i < n; i++) {
			if (!isBlank(top[i])) current = headMonth(top[i], year);
			if (!current) {
				const w = words(top[i]);
				const sum = SUMS.get(w.replace(/(^| )(19|20)\d\d( г)?(?= |$)/g, ' ').trim());
				if (kind !== 'gridExp') take(i, GRID_UNIT.find((id) => LOOKUP.units.get(w) === id) ?? (sum === 'paid' && kind === 'gridPay' ? undefined : sum));
				else take(i, LOOKUP.expenses.get(w) === 'category' ? 'category' : undefined);
				continue;
			}
			// При две колони на месец се взема само едната: платеното или начисленото.
			if (two ? wanted.test(words(rows[head + 1][i])) : !isBlank(top[i])) out[i] = `m:${current}`;
		}
		// Без разпознато заглавие имотът или категорията е първата колона вляво от месеците.
		const main = kind === 'gridExp' ? 'category' : 'number';
		if (!taken.has(main)) take(Math.max(0, out.findIndex((f) => !f)), main);
		return out;
	}
	const known = LOOKUP[kind];
	const heads = top.map(words);
	// „Общо дължимо“ е по-важно от „Стари задължения“ до него.
	if (kind === 'units') take(heads.findIndex((w) => /^(общо|всичко|крайн\S*) .*(дълж|задълж)|^(общо )?за плащане/.test(w)), 'owes');
	// Първо точните съвпадения, после „съдържа“ — по-близо до началото на заглавието печели.
	heads.forEach((w, i) => w && take(i, known.get(w)));
	heads.forEach((w, i) => {
		if (!w || out[i]) return;
		const hit = [...known].filter(([k]) => k.length > 3 && w.includes(k)).sort((a, b) => w.indexOf(a[0]) - w.indexOf(b[0]) || b[0].length - a[0].length)[0];
		take(i, hit?.[1]);
	});
	// „Г кв.м“ до „Гараж №“ е неговата площ.
	if (kind === 'units') for (const x of EXTRAS) {
		const i = out.indexOf(x) + 1;
		if (i > 0 && /кв ?м|площ|м2|м²/.test(heads[i] ?? '') && (!out[i] || out[i] === 'area')) {
			out[i] = '';
			take(i, `${x}Area`);
		}
	}
	return out;
}

/** Платено или начислено? Начисленото личи по името или по дробите: дял като 1,5225 не може да е платен. */
function gridKind(rows: Cell[][], start: number, source: string, two: boolean): TableKind {
	if (two) return 'gridPay';
	const name = fold(source);
	if (PAID_NAME.test(name)) return 'gridPay';
	const nums = rows.slice(start).flat().filter((c): c is number => typeof c === 'number' && !Number.isInteger(c));
	const odd = nums.filter((n) => Math.abs(n * 100 - Math.round(n * 100)) > 1e-6).length;
	return DUE_NAME.test(name) || odd * 5 > nums.length ? 'gridDue' : 'gridPay';
}

/** Каква е таблицата и къде е заглавието ѝ. */
export function guess(all: Cell[][], source: string, id: string, year: number): Table {
	// Excel често пази стотици празни редове след данните.
	const rows = all.slice(0, all.findLastIndex((r) => r.some((c) => !isBlank(c))) + 1);
	let best = { kind: 'skip' as TableKind, head: Math.max(0, rows.findIndex((r) => r.filter((c) => !isBlank(c)).length > 1)), score: 0 };
	rows.slice(0, 15).forEach((r, head) => {
		const months = new Set(r.map((c) => headMonth(c, year)).filter(Boolean)).size;
		if (months >= 2) {
			// Имоти или категории има отляво: по първите редове под заглавието.
			const start = head + (subHead(rows, head) ? 2 : 1);
			const left = Math.max(0, r.findIndex((c) => headMonth(c, year)) - 1);
			const names = rows.slice(start, start + 12).flatMap((x) => x.slice(0, left + 1)).filter((c) => !isBlank(c) && !TOTAL.test(words(c)));
			const units = names.filter((c) => parseUnit(c)).length;
			const score = 3 + months;
			if (score > best.score) best = { kind: units * 2 >= names.length && names.length ? gridKind(rows, start, source, subHead(rows, head)) : 'gridExp', head, score };
			return;
		}
		for (const kind of ['payments', 'expenses', 'units'] as const) {
			const cols = mapColumns(rows, head, kind, year);
			const has = (f: string) => cols.includes(f);
			const hits = cols.filter(Boolean).length;
			const needed = kind === 'payments' ? has('number') && has('date') && has('amount') : kind === 'expenses' ? has('category') && has('date') && has('amount') : (has('number') || EXTRAS.some(has)) && hits >= 2;
			const score = needed ? hits + (kind === 'units' ? 0 : 1) : 0;
			if (score > best.score) best = { kind, head, score };
		}
	});
	const t: Table = { id, source, rows, kind: best.kind, head: best.head, cols: mapColumns(rows, best.head, best.kind, year), bgn: false, bgnOpening: false, minus: 'owes', year };
	// Валутата личи от заглавието или от първите клетки.
	const sample = rows.slice(0, 30).flat().filter((c) => typeof c === 'string').join(' ');
	t.bgn = /(^|[\s(\d])(лв|лева|bgn)([\s.),]|$)/i.test(sample) && !/€|евро|eur/i.test(sample);
	t.bgnOpening = !t.bgn && openingInBgn(t);
	return t;
}

/** Остатък отпреди + платено − начислено = остатък сега. Ако излиза само след делене на курса, старото е в лева. */
function openingInBgn(t: Table): boolean {
	const at = (f: string) => t.cols.indexOf(f);
	if (at('opening') < 0 || at('balance') < 0) return false;
	let bgn = 0;
	let eur = 0;
	for (const r of t.rows.slice(bodyStart(t))) {
		const n = (i: number) => (i < 0 ? 0 : (parseAmount(r[i]) ?? 0));
		const old = n(at('opening'));
		if (!old || !parseUnit(r[at('number')])) continue;
		const due = t.cols.reduce((s, f, i) => s + (f.startsWith('m:') ? n(i) : 0), 0);
		const rest = n(at('balance')) - n(at('paid')) + due;
		if (Math.abs(old / BGN - rest) < 0.02) bgn++;
		else if (Math.abs(old - rest) < 0.02) eur++;
	}
	return bgn > eur;
}

/** Етаж на имотите извън жилищните етажи, както в съветника. */
const GROUND: Partial<Record<UnitKind, number>> = { garage: 0, parking: 0, storage: -1 };
const LETTER: Partial<Record<UnitKind, string>> = { garage: 'Г', parking: 'П', shop: 'М', storage: 'С', office: 'О', studio: 'Ат' };
const WORDS: Array<[RegExp, UnitKind]> = [
	[/^(апартамент|ап|жилище|обект|имот)$/, 'apartment'],
	[/^(гараж|гар|гаражна клетка)$/, 'garage'],
	[/^(паркомясто|парко място|пм|паркинг|парк)$/, 'parking'],
	[/^(магазин|маг|търговски обект)$/, 'shop'],
	[/^(мазе|склад|таван|килер)$/, 'storage'],
	[/^(офис|оф)$/, 'office'],
	[/^(ателие|студио|ат)$/, 'studio']
];

export interface UnitRef {
	number: string;
	kind?: UnitKind;
	entrance?: string;
}

/** „Ап. 11“ → 11; „Гараж 3“ → Г3; „Вход А, ап. 7“ и „А-7“ → 7 във вход А. null, ако не прилича на имот. */
export function parseUnit(c: Cell | undefined): UnitRef | null {
	if (typeof c === 'number') return Number.isInteger(c) && c > 0 ? { number: String(c) } : null;
	if (typeof c !== 'string') return null;
	let s = c.trim().replace(/\s+/g, ' ');
	if (!s || s.length > 60) return null;
	let entrance: string | undefined;
	const v = s.match(/(?:^|[\s,;/-])вх(?:од|\.)?\s*[„"']?([\p{L}\d]{1,3})[“"']?(?=$|[\s,;/.-])/iu);
	if (v) {
		entrance = v[1].toUpperCase();
		s = s.replace(v[0], ' ').replace(/^[\s,;/.-]+|[\s,;/-]+$/g, '');
	}
	const out = (number: string, kind?: UnitKind): UnitRef => ({ number, ...(kind ? { kind } : {}), ...(entrance ? { entrance } : {}) });
	if (/^\d{1,4}[а-яa-z]?$/i.test(s)) return out(s.toUpperCase());
	// Дума и номер: „Апартамент № 11“, „ап.11“
	const w = s.match(/^([\p{L} ]+?)[.\s]*(?:№|no\.?|#)?\s*(\d{1,4}[а-яa-z]?)$/iu);
	if (w) {
		const word = w[1].toLowerCase().trim();
		const kind = WORDS.find(([re]) => re.test(word))?.[1];
		if (kind) return out((LETTER[kind] ?? '') + w[2].toUpperCase(), kind);
		// „Г1“, „М2“, „А7“ — буквата е част от номера
		if (word.length <= 2) return out(s.replace(/\s/g, '').toUpperCase());
	}
	const pair = s.match(/^([\p{L}\d]{1,2})\s*[-/]\s*(\d{1,4}[а-яa-z]?)$/iu);
	if (pair && !entrance) {
		entrance = pair[1].toUpperCase();
		return out(pair[2].toUpperCase());
	}
	return null;
}

/** Сума или число: 7.91, „7,91 €“, „1.234,50“, „1,234.50“, „(12,00)“ за минус. */
export function parseAmount(c: Cell | undefined): number | null {
	if (typeof c === 'number') return c;
	if (typeof c !== 'string') return null;
	let s = c.replace(/€|eur|евро|лева|лв\.?|bgn/gi, '').replace(/[\s\u00a0'’]/g, '').replace(/[−–]/g, '-');
	if (/^\(.+\)$/.test(s)) s = `-${s.slice(1, -1)}`;
	if (s.includes(',') && s.includes('.')) s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
	else if ((s.match(/,/g)?.length ?? 0) > 1) s = s.replace(/,/g, '');
	else s = s.replace(',', '.');
	if (s === '-' || s === '') return s === '-' ? 0 : null;
	return /^[+-]?\d+(\.\d+)?$/.test(s) ? Number(s) : null;
}

export const BGN = 1.95583;
const toEur = (n: number, bgn: boolean) => (bgn ? Math.round((n / BGN) * 100) / 100 : n);

/** Как обичайно се дели категория с такова име. Потребителят го потвърждава. */
export function guessMethod(name: string): Method {
	const s = fold(name);
	if (/почист|хигиен|вода|консуматив|сметосъб/.test(s)) return 'perResident';
	if (/ремонт|покрив|фасад|санира/.test(s)) return 'idealParts';
	return 'equal';
}

/** Кой плаща категорията, когато в списъка има и гаражи, паркоместа или мазета. */
export type Payer = 'all' | 'living' | 'garages';
export const PAYER: Record<Payer, string> = { all: 'Всички имоти', living: 'Без гаражи, паркоместа и мазета', garages: 'Само гаражи и паркоместа' };
export function guessPayer(name: string, method: Method): Payer {
	if (/гараж|паркинг|паркомес/i.test(name)) return 'garages';
	return method === 'idealParts' ? 'all' : 'living';
}

export interface MigrationOptions {
	name: string;
	address?: string;
	startMonth: string;
	cash: Cents;
	fund: { method: FundMethod; amount: Cents; separate: boolean; opening: Cents };
	/** Вход за имоти, за които не е посочен. */
	entrance: string;
	/** Как се дели всяка категория; липсваща — по guessMethod. */
	methods: Record<string, Method>;
	/** Кой плаща всяка категория; липсваща — по guessPayer. */
	payers?: Record<string, Payer>;
	/** Гаражите, паркоместата и мазетата плащат ли и фонда. */
	extrasFund?: boolean;
	/** Само остатъците: старите сметки и плащания не се внасят, а личните сметки започват от „Остатък сега“. */
	balancesOnly?: boolean;
	/** Освободени имоти: „29“ или „29, вх. Б ап. 3“. */
	exempt?: { units: string; reason: string };
	/** Етажи, които не плащат дадена категория: „1“. */
	floors?: Record<string, string>;
	shares?: SharesRule;
	/** По колко апартамента има на етаж, когато етажите липсват. */
	perFloor?: number;
	/** Днес: плащане за текущия месец без ден получава тази дата. */
	today: string;
}

export interface Origin {
	source: string;
	row?: number;
}

export interface Translated {
	sheets: Sheet[];
	/** Откъде е ред row (броен от 1) в наш лист. */
	origin: (sheet: string, row?: number) => Origin | null;
	/** Какво е пропуснато и какво да се провери. */
	notes: Array<{ level: 'error' | 'warn'; origin?: Origin; text: string }>;
	/** Начисленото по старата таблица — за сверка. */
	dues: Due[];
	/** Остатъците по старата таблица, + платено напред — за сверка, когато се внася и историята. */
	balances: Balance[];
}

export type Balance = Omit<Due, 'month'>;

export interface Due {
	entrance: string;
	number: string;
	month: string;
	amount: number;
}

/** Имената на категориите в таблиците със сметки, по реда на срещане. */
export function categoriesIn(tables: Table[]): string[] {
	const out = new Map<string, string>();
	for (const t of tables) {
		if (t.kind !== 'expenses' && t.kind !== 'gridExp') continue;
		const i = t.cols.indexOf('category');
		if (i < 0) continue;
		for (const r of t.rows.slice(bodyStart(t))) {
			const n = text(r[i]);
			// Категория без нито една сума не е нужна (празен ред от стара таблица).
			const sums = t.kind === 'expenses' ? t.cols.indexOf('amount') : -1;
			const used = sums >= 0 ? parseAmount(r[sums]) : t.cols.some((f, c) => f.startsWith('m:') && parseAmount(r[c]));
			if (n && used && !TOTAL.test(words(n)) && !out.has(fold(n))) out.set(fold(n), n);
		}
	}
	return [...out.values()];
}

const kindWord = (c: Cell): UnitKind | undefined => {
	const w = key(text(c));
	return KINDS.get(w) ?? WORDS.find(([re]) => re.test(w))?.[1] ?? [...KINDS].find(([k]) => k.length > 3 && w.includes(k))?.[1];
};
const isExtra = (k: UnitKind | undefined) => !!k && !LIVING_KINDS.includes(k) && k !== 'other';

/** Има ли гаражи, паркоместа или мазета — тогава се пита дали плащат поддръжката. */
export function hasExtras(tables: Table[]): boolean {
	return tables.some((t) => {
		const n = t.cols.indexOf('number');
		const k = t.kind === 'units' ? t.cols.indexOf('kind') : -1;
		if (EXTRAS.some((x) => t.cols.includes(x) && t.rows.slice(bodyStart(t)).some((r) => !isBlank(r[t.cols.indexOf(x)])))) return true;
		if (n < 0) return false;
		return t.rows.slice(bodyStart(t)).some((r) => isExtra(parseUnit(r[n])?.kind) || (k >= 0 && !isBlank(r[k]) && isExtra(kindWord(r[k]))));
	});
}

/** Най-ранният месец в плащанията и сметките. */
export function firstMonth(tables: Table[]): string | null {
	let min: string | null = null;
	const see = (m: string | null) => {
		if (m && (!min || m < min)) min = m;
	};
	for (const t of tables) {
		if (isGrid(t.kind)) {
			t.cols.forEach((f, i) => f.startsWith('m:') && t.rows.slice(bodyStart(t)).some((r) => parseAmount(r[i])) && see(f.slice(2)));
		} else if (t.kind === 'payments' || t.kind === 'expenses') {
			const i = t.cols.indexOf('date');
			if (i >= 0) for (const r of t.rows.slice(bodyStart(t))) see(readMonth(r[i] ?? null) ?? headMonth(r[i], t.year));
		}
	}
	return min;
}

/** Последният месец, за който в таблиците има число. */
export function lastMonth(tables: Table[]): string | null {
	let max: string | null = null;
	for (const t of tables.filter((x) => isGrid(x.kind)))
		t.cols.forEach((f, i) => {
			if (f.startsWith('m:') && (!max || f.slice(2) > max) && t.rows.slice(bodyStart(t)).some((r) => parseAmount(r[i]))) max = f.slice(2);
		});
	return max;
}

const gridsWith = (tables: Table[], ...fields: string[]) => tables.filter((t) => (t.kind === 'gridDue' || t.kind === 'gridPay') && fields.some((f) => t.cols.includes(f)));
/** Има ли в таблица по месеци крайни остатъци — тогава може да се внесат само те. */
export const hasBalances = (tables: Table[]) => gridsWith(tables, 'balance', 'owes').length > 0;

/** Имот само с тирета: запазен ред, а не истински имот. */
const dashes = (t: Table, r: Cell[]) => {
	const rest = r.filter((c, i) => t.cols[i] !== 'number' && !isBlank(c));
	return rest.length > 0 && rest.every((c) => /^[-–—]+$/.test(text(c)));
};

/** Имоти без нито едно начисление, когато почти всички други имат: вероятно са освободени. */
export function guessExempt(tables: Table[]): string[] {
	const out: string[] = [];
	for (const t of tables.filter((x) => x.kind === 'gridDue')) {
		const n = t.cols.indexOf('number');
		const rows = t.rows.slice(bodyStart(t)).filter((r) => parseUnit(r[n]) && !dashes(t, r));
		const none = rows.filter((r) => !t.cols.some((f, i) => f.startsWith('m:') && parseAmount(r[i])));
		if (none.length * 4 <= rows.length) out.push(...none.map((r) => parseUnit(r[n])!.number));
	}
	return [...new Set(out)];
}

const lastDay = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).toISOString().slice(0, 10);
const euro = (c: Cents) => c / 100;

export function translate(tables: Table[], o: MigrationOptions): Translated {
	const notes: Translated['notes'] = [];
	const out = Object.fromEntries(Object.entries(COLUMNS).map(([n, cols]) => [n, [[...cols]] as Cell[][]])) as Record<keyof typeof COLUMNS, Cell[][]>;
	const from = new Map<string, Origin>();
	const put = (sheet: keyof typeof COLUMNS, at: Origin | undefined, values: Record<string, Cell | undefined>) => {
		out[sheet].push(COLUMNS[sheet].map((c) => values[c] ?? null));
		if (at) from.set(`${sheet}|${out[sheet].length}`, at);
	};

	// Празно значи всички видове.
	const many = hasExtras(tables);
	const living = LIVING_KINDS.map((k) => KIND_WORD[k]).join(', ');
	const FUND_WORD: Record<FundMethod, string> = { off: 'Без фонд', fixed: 'Фиксирана сума на имот', idealParts: 'Обща сума по идеални части', legalMin: 'Законовият минимум' };
	const fields: Array<[string, Cell]> = [
		['Име', o.name.trim() || null],
		['Адрес', o.address?.trim() || null],
		['Първи месец', o.startMonth || null],
		['Пари в касата в началото', euro(o.cash)],
		['Фонд „Ремонт“', FUND_WORD[o.fund.method]],
		['Сума за фонда на месец', o.fund.amount ? euro(o.fund.amount) : null],
		['Фондът се събира', o.fund.method === 'off' ? null : o.fund.separate ? 'Отделно' : 'Включен във вноската'],
		['Събрано във фонда в началото', o.fund.opening ? euro(o.fund.opening) : null],
		['Кои имоти плащат фонда', o.fund.method !== 'off' && many && !o.extrasFund ? living : null],
		['Делът на освободен имот', o.shares?.exempt === 'cash' ? 'От касата' : null],
		['Делът на етаж, който не плаща категория', o.shares?.excluded === 'cash' ? 'От касата' : null]
	];
	for (const [f, v] of fields) put('Сграда', undefined, { Поле: f, Стойност: v });

	interface Unit extends UnitRef {
		building: string;
		entrance: string;
		at: Origin;
		get: Record<string, Cell>;
		owes: number;
		/** В кои таблици вече е срещнат. */
		seen: Set<string>;
	}
	const units = new Map<string, Unit>();
	const unitTables = tables.filter((t) => t.kind === 'units');
	const id = (b: string, e: string, n: string) => fold(`${b}|${e}|${n}`).replace(/\s+/g, '');
	const single = new Map<string, Unit[]>();

	/** Записва имот или допълва вече срещнат (напр. втора справка със салдата). */
	function unit(ref: UnitRef, b: string, e: string, at: Origin): Unit {
		// Справка без колона „Вход“: ако номерът е само един, това е той.
		const known = single.get(fold(ref.number));
		if (!e && !ref.entrance && known?.length === 1) return known[0];
		const entrance = e || ref.entrance || o.entrance || 'А';
		const building = b || (known?.find((x) => fold(x.entrance) === fold(entrance))?.building ?? 'Блок');
		const k = id(building, entrance, ref.number);
		let u = units.get(k);
		if (!u) {
			units.set(k, (u = { ...ref, building, entrance, at, get: {}, owes: 0, seen: new Set() }));
			single.set(fold(ref.number), [...(known ?? []), u]);
		}
		return u;
	}

	/** Обхожда редовете с данни; празните и сборовете се пропускат. */
	function each(t: Table, main: string, f: (get: (field: string) => Cell, at: Origin, row: Cell[]) => void) {
		const col = new Map(t.cols.map((x, i) => [x, i] as const).filter(([x]) => x));
		const others = t.kind === 'units' ? EXTRAS.filter((x) => col.has(x)) : [];
		if (!col.has(main) && !others.length) {
			notes.push({ level: 'error', origin: { source: t.source }, text: `Изберете коя колона е „${fieldsFor(t.kind).find((x) => x.id === main)?.label}“.` });
			return;
		}
		t.rows.slice(bodyStart(t)).forEach((r, i) => {
			const get = (x: string) => {
				const c = col.has(x) ? r[col.get(x)!] : null;
				return isBlank(c) ? null : c;
			};
			const at = { source: t.source, row: bodyStart(t) + i + 1 };
			// Повторен заглавен ред: в листа има още една таблица отдолу.
			if (isGrid(t.kind) && t.cols.filter((x, c) => x.startsWith('m:') && headMonth(r[c], t.year)).length > 1) return;
			if (r.every(isBlank) || r.filter((c) => !isBlank(c)).slice(0, 1).some((c) => TOTAL.test(words(c)))) return;
			const m = get(main);
			// Слята клетка: гаражът или вторият собственик е на реда под имота.
			if (m === null && (others.some((x) => get(x) !== null) || (t.kind === 'units' && get('name') !== null))) return f(get, at, r);
			if (m === null) {
				// Ред само със суми в таблица по месеци е сбор без надпис.
				if (!isGrid(t.kind) && [...col.values()].filter((c) => !isBlank(r[c])).length > 1) notes.push({ level: 'warn', origin: at, text: `Пропуснат ред без „${fieldsFor(t.kind).find((x) => x.id === main)?.label}“.` });
				return;
			}
			if (!TOTAL.test(words(m))) f(get, at, r);
		});
	}
	const unitRef = (c: Cell, at: Origin): UnitRef | null => {
		const r = parseUnit(c);
		if (r) return r;
		// Нестандартно име („Партер ляво“) остава каквото е.
		const s = text(c);
		if (s.length <= 24) return { number: s };
		notes.push({ level: 'warn', origin: at, text: `„${s.slice(0, 40)}…“ не прилича на номер на имот и редът е пропуснат.` });
		return null;
	};
	let rounded = 0;
	const amount = (c: Cell, t: Table, at: Origin, what: string): number | null => {
		if (c === null) return null;
		const n = parseAmount(c);
		if (n === null) notes.push({ level: 'error', origin: at, text: `„${what}“: „${text(c)}“ не е сума.` });
		if (n === null) return null;
		const v = toEur(n, t.bgn);
		const cents = Math.round(v * 100) / 100;
		if (Math.abs(cents - v) > 1e-6) rounded++;
		return cents;
	};

	const manyEntrances = (ref: UnitRef, e: string, at: Origin) => {
		if (e || ref.entrance || (single.get(fold(ref.number))?.length ?? 0) < 2) return false;
		notes.push({ level: 'error', origin: at, text: `Имот ${ref.number} го има в няколко входа. Изберете коя колона е „Вход“.` });
		return true;
	};

	/** Мазе, гараж и паркомясто от реда на апартамента стават отделни имоти на същия собственик. */
	function extras(get: (f: string) => Cell, at: Origin, main: Unit | null): string[] {
		const made: string[] = [];
		for (const x of EXTRAS) {
			const c = get(x);
			if (c === null) continue;
			const list = text(c).split(/[,;+&]|\sи\s/).map((s) => s.trim()).filter((s) => s && !/^[-–—0]$|^не$/i.test(s));
			for (const s of list) {
				const p = parseUnit(s);
				const yes = /^(да|x|х|✓|v|1 ?бр\.?)$/i.test(s);
				if (!p && !yes) {
					notes.push({ level: 'warn', origin: at, text: `„${FIELDS.units[x][0]}“: „${s.slice(0, 30)}“ не прилича на номер и е пропуснато.` });
					continue;
				}
				const n = yes ? (main?.number ?? '1') : p!.number;
				const number = /^\d/.test(n) ? LETTER[x] + n : n;
				const e = main?.entrance ?? text(get('entrance'));
				const known = units.get(id(main?.building ?? (text(get('building')) || 'Блок'), e || o.entrance || 'А', number));
				if (known) {
					if (main && known.get.owner !== main.number) notes.push({ level: 'warn', origin: at, text: `${KIND_WORD[x]} ${number} вече е при имот ${text(known.get.owner) || '—'}. Остава там.` });
					continue;
				}
				const u = unit({ number, kind: x }, main?.building ?? text(get('building')), e, at);
				u.get.owner = main?.number ?? null;
				u.get.residents = 0;
				if (list.length === 1) u.get.area = get(`${x}Area`);
				if (!main) for (const f of ['name', 'phone', 'email']) u.get[f] = get(f);
				made.push(number);
			}
		}
		return made;
	}
	/** Обитаван ли е — от таблицата по месеци. */
	const occupancy = (u: Unit, c: Cell) => (u.get.occupancy ??= c);

	// ── Имоти, хора, салда ──
	let morePeople = 0;
	/** Салдата са от списъка с имотите — не личи към коя дата са. */
	let fromList = false;
	const below: string[] = [];
	for (const t of unitTables) {
		let last: Unit | null = null;
		each(t, 'number', (get, at) => {
			if (get('number') === null) {
				const made = extras(get, at, last);
				if (last) below.push(...made.map((n) => `${n} → ${last!.number}`));
				if (last && !made.length) morePeople++;
				return;
			}
			const ref = unitRef(get('number'), at);
			if (!ref) return;
			const kind = get('kind') === null ? ref.kind : (kindWord(get('kind')) ?? ref.kind);
			if (get('kind') !== null && !kind) notes.push({ level: 'warn', origin: at, text: `Вид „${text(get('kind'))}“ не ми е познат. Имотът влиза като апартамент.` });
			// Гараж с гол номер получава буква, за да не се бърка с апартамента.
			if (kind && LETTER[kind] && /^\d+$/.test(ref.number)) ref.number = LETTER[kind] + ref.number;
			if (manyEntrances(ref, text(get('entrance')), at)) return;
			const u = unit({ ...ref, kind }, text(get('building')), text(get('entrance')), at);
			last = u;
			extras(get, at, u);
			if (u.seen.has(t.id)) {
				// Втори ред за същия имот: още един човек или забравен вход.
				const differs = ['floor', 'area', 'ideal'].some((f) => get(f) !== null && text(get(f)) !== text(u.get[`raw ${f}`]));
				if (differs || ['owes', 'ahead', 'balance'].some((f) => parseAmount(get(f))) || get('name') === null) notes.push({ level: 'error', origin: at, text: `Имот ${u.number} се повтаря. Ако е от друг вход, изберете коя колона е „Вход“.` });
				else morePeople++;
				return;
			}
			u.seen.add(t.id);
			for (const f of ['floor', 'area', 'ideal']) u.get[`raw ${f}`] ??= get(f);
			u.kind ??= kind;
			for (const f of ['floor', 'area', 'ideal', 'occupancy', 'residents', 'kids', 'pets', 'name', 'phone', 'email', 'owner']) u.get[f] ??= get(f);
			for (const f of ['area', 'ideal', 'residents', 'kids', 'pets']) if (typeof u.get[f] === 'string' && f !== 'residents') u.get[f] = String(u.get[f]).includes('%') ? u.get[f] : (parseAmount(String(u.get[f]).replace(/кв\.?\s?м\.?|м2|м²/gi, '')) ?? u.get[f]);
			const owes = amount(get('owes'), t, at, 'Дължи') ?? 0;
			const ahead = amount(get('ahead'), t, at, 'Платено напред') ?? 0;
			const bal = amount(get('balance'), t, at, 'Салдо') ?? 0;
			const start = Math.abs(owes) - Math.abs(ahead) + (t.minus === 'owes' ? -bal : bal);
			if (start) fromList = true;
			u.owes += start;
		});
	}

	if (below.length) notes.push({ level: 'warn', text: `Редове без номер на имот, свързани с имота над тях: ${below.join(', ')}.` });
	if (morePeople) notes.push({ level: 'warn', text: `Пази се по един контакт на имот. ${morePeople === 1 ? 'Още 1 човек остава' : `Още ${morePeople} души остават`} само във файла.` });

	// ── Плащания ──
	const listed = units.size;
	const added: string[] = [];
	const dues: Due[] = [];
	const balances: Balance[] = [];
	const ghosts = new Set<Unit>();
	const twice: string[] = [];
	const paysFrom: Array<{ u: Unit; at: Origin; date: Cell; amount: number; method: Cell; receipt: Cell; note: Cell }> = [];
	const find = (c: Cell, get: (f: string) => Cell, at: Origin) => {
		const ref = unitRef(c, at);
		if (!ref || manyEntrances(ref, text(get('entrance')), at)) return null;
		const n = units.size;
		const u = unit(ref, text(get('building')), text(get('entrance')), at);
		if (listed && units.size > n) added.push(u.number);
		return u;
	};
	let negative = 0;
	/** Остатъците до месеците: само те или като сверка на внесената история (RG-46). */
	const sums = (t: Table, u: Unit, get: (f: string) => Cell, at: Origin) => {
		const label = (f: string) => GRID_SUM[f][0];
		const sign = t.minus === 'owes' ? 1 : -1;
		const now = sign * (amount(get('balance'), t, at, label('balance')) ?? 0) - Math.abs(amount(get('owes'), t, at, label('owes')) ?? 0);
		const old = o.balancesOnly ? 0 : sign * (amount(get('opening'), t.bgnOpening ? { ...t, bgn: true } : t, at, label('opening')) ?? 0);
		const start = o.balancesOnly ? now : old;
		if (start && u.owes) twice.push(u.number);
		else u.owes -= start;
		if (!o.balancesOnly && (get('balance') !== null || get('owes') !== null)) balances.push({ entrance: u.entrance, number: u.number, amount: now });
		const paid = o.balancesOnly ? null : amount(get('paid'), t, at, label('paid'));
		const month = lastMonth([t]);
		if (paid && paid > 0 && month) {
			const end = lastDay(month);
			paysFrom.push({ u, at, amount: paid, date: { date: end > o.today ? o.today : end }, method: 'В брой', receipt: null, note: `Платено общо за ${month.slice(0, 4)}, пренесено` });
		} else if (paid && paid < 0) negative++;
	};
	const skipped = o.balancesOnly ? tables.filter((t) => t.kind === 'payments') : [];
	for (const t of tables) {
		if (skipped.includes(t)) continue;
		if (t.kind === 'payments') {
			each(t, 'number', (get, at) => {
				const sum = amount(get('amount'), t, at, 'Сума');
				if (!sum) return;
				if (sum < 0) return void negative++;
				const u = find(get('number'), get, at);
				if (!u) return;
				const d = get('date');
				const month = d !== null && !readDate(d) ? (readMonth(d) ?? headMonth(d, t.year)) : null;
				const receipt = parseAmount(get('receipt'));
				paysFrom.push({
					u, at, amount: sum,
					date: month ? { date: lastDay(month) > o.today ? o.today : lastDay(month) } : dateCell(d),
					method: /банк|превод|iban|карт|онлайн|epay|easypay|ипей|изипей|bank/i.test(text(get('method'))) ? 'По банка' : 'В брой',
					receipt: receipt && Number.isInteger(receipt) && receipt > 0 && receipt < 1e6 ? receipt : null,
					note: [text(get('note')), receipt === null ? text(get('receipt')) : ''].filter(Boolean).join(', ') || null
				});
			});
		} else if (t.kind === 'gridDue') {
			each(t, 'number', (get, at, row) => {
				const u = find(get('number'), get, at);
				if (!u) return;
				if (dashes(t, row)) return void ghosts.add(u);
				occupancy(u, get('occupancy'));
				sums(t, u, get, at);
				if (!o.balancesOnly) t.cols.forEach((f, i) => {
					const n = f.startsWith('m:') ? parseAmount(row[i]) : null;
					if (n) dues.push({ entrance: u.entrance, number: u.number, month: f.slice(2), amount: toEur(n, t.bgn) });
				});
			});
		} else if (t.kind === 'gridPay') {
			each(t, 'number', (get, at, row) => {
				const u = find(get('number'), get, at);
				if (!u) return;
				if (dashes(t, row)) return void ghosts.add(u);
				occupancy(u, get('occupancy'));
				sums(t, u, get, at);
				if (!o.balancesOnly) t.cols.forEach((f, i) => {
					if (!f.startsWith('m:') || isBlank(row[i])) return;
					const month = f.slice(2);
					const sum = amount(row[i], t, at, month);
					if (!sum) return;
					if (sum < 0) return void negative++;
					const end = lastDay(month);
					paysFrom.push({ u, at, amount: sum, date: { date: end > o.today ? o.today : end }, method: 'В брой', receipt: null, note: `Платено за ${month.split('-').reverse().join('.')}, пренесено` });
				});
			});
		}
	}
	// Ред само с номер и тирета не е имот, ако и другаде няма нищо за него.
	const gone = [...ghosts].filter((u) => !u.owes && !Object.entries(u.get).some(([f, v]) => !f.startsWith('raw') && !isBlank(v)));
	for (const [k, u] of units) if (gone.includes(u)) units.delete(k);
	if (gone.length) notes.push({ level: 'warn', text: `${gone.length === 1 ? `Имот ${gone[0].number} е само номер с тирета и е пропуснат` : `Имоти ${gone.map((u) => u.number).join(', ')} са само номера с тирета и са пропуснати`}.` });
	if (twice.length) notes.push({ level: 'error', text: `Имоти ${twice.join(', ')} имат остатък в две таблици. Изберете „— пропусни —“ за едната колона.` });
	if (gone.length) for (const u of gone) if (added.includes(u.number)) added.splice(added.indexOf(u.number), 1);
	if (added.length) notes.push({ level: 'warn', text: `Имоти от плащанията, които ги няма в списъка: ${added.join(', ')}. Добавени са. Ако номерът е друг, поправете го във файла.` });
	if (negative) notes.push({ level: 'warn', text: `${negative === 1 ? '1 плащане с минус е пропуснато' : `${negative} плащания с минус са пропуснати`}. Сторнираните плащания не се внасят.` });

	// ── Входове и имоти ──
	const seen = new Set<string>();
	for (const u of units.values()) {
		const k = fold(`${u.building}|${u.entrance}`);
		if (!seen.has(k)) put('Входове', undefined, { Сграда: u.building, Вход: u.entrance });
		seen.add(k);
	}
	const where = (u: Unit) => ({ Сграда: u.building, Вход: u.entrance, 'Имот №': u.number });
	for (const u of units.values()) {
		const g = u.get;
		const people = g.residents === undefined || g.residents === null ? null : g.residents;
		put('Обекти', u.at, {
			...where(u),
			Вид: KIND_WORD[u.kind ?? 'apartment'],
			Етаж: floorOf(g.floor) ?? (u.kind && u.kind in GROUND ? GROUND[u.kind]! : o.perFloor && /^\d+$/.test(u.number) ? Math.ceil(Number(u.number) / o.perFloor) : null),
			'Площ (м²)': g.area,
			'Ид. части (%)': g.ideal,
			Живущи: people,
			Статус: statusOf(g.occupancy),
			'Деца под 6 г.': g.kids,
			Животни: g.pets,
			'Участва в общите разходи': 'Да',
			'Общ собственик с имот': g.owner
		});
		if (g.name || g.phone || g.email) put('Хора', u.at, { ...where(u), Име: g.name, Телефон: g.phone && text(g.phone), Имейл: g.email, 'Основен контакт': 'Да' });
		const owes = Math.round(u.owes * 100) / 100;
		if (owes) put('Начални салда', u.at, { ...where(u), [owes > 0 ? 'Дължи (€)' : 'Платено напред (€)']: Math.abs(owes) });
	}
	if (!unitTables.length && units.size) notes.push({ level: 'warn', text: 'Няма таблица с имотите, затова са взети от плащанията. Етажите, живущите и идеалните части се попълват после в „Имоти“.' });
	paysFrom.forEach((p) => put('Плащания', p.at, { ...where(p.u), Дата: p.date, 'Сума (€)': p.amount, Начин: p.method, 'Разписка №': p.receipt, Бележка: p.note }));
	// Един номер на разписка за различни дни не е разписка — по-добре нови номера.
	const byReceipt = new Map<Cell, Set<string>>();
	for (const p of paysFrom) if (p.receipt) byReceipt.set(p.receipt, (byReceipt.get(p.receipt) ?? new Set()).add(`${text(p.date)}|${text(p.method)}`));
	if ([...byReceipt.values()].some((d) => d.size > 1)) {
		const i = COLUMNS.Плащания.indexOf('Разписка №');
		for (const r of out.Плащания.slice(1)) r[i] = null;
		notes.push({ level: 'warn', text: 'Номерата на разписките се повтарят за различни дни. Плащанията получават нови номера.' });
	}

	// ── Освободени ──
	for (const s of (o.exempt?.units ?? '').split(/[,;]/).map((x) => x.trim()).filter(Boolean)) {
		const ref = parseUnit(s) ?? { number: s };
		const hit = [...units.values()].filter((u) => fold(u.number) === fold(ref.number) && (!ref.entrance || fold(u.entrance) === fold(ref.entrance)));
		if (hit.length === 1) put('Освобождавания', undefined, { ...where(hit[0]), 'От какво': 'Всичко', Причина: o.exempt!.reason.trim() || null });
		else notes.push({ level: 'error', text: hit.length ? `Освободен имот ${s} го има в няколко входа. Пишете го с входа: вх. А ап. ${ref.number}.` : `Освободен имот ${s} го няма в списъка.` });
	}

	// ── Категории и сметки ──
	const cats = categoriesIn(tables);
	for (const c of cats) {
		const method = o.methods[c] ?? guessMethod(c);
		const who = many ? (o.payers?.[c] ?? guessPayer(c, method)) : 'all';
		put('Категории', undefined, { Категория: c, 'Как се дели': METHOD_WORD[method], 'Само за вид': who === 'all' ? null : who === 'garages' ? 'Гараж, Паркомясто' : living, 'Без етажи': o.floors?.[c]?.trim() || null });
	}
	const catName = (c: Cell) => cats.find((x) => fold(x) === fold(text(c))) ?? text(c);
	for (const t of o.balancesOnly ? [] : tables) {
		if (t.kind === 'expenses') {
			each(t, 'category', (get, at) => {
				const sum = amount(get('amount'), t, at, 'Сума');
				if (!sum) return;
				const d = get('date');
				const day = d === null ? null : readDate(d);
				const month = d === null ? null : day ? day.slice(0, 7) : (readMonth(d) ?? headMonth(d, t.year));
				put('Разходи', at, {
					Месец: month ?? d,
					Категория: catName(get('category')),
					'Сума (€)': Math.abs(sum),
					Вход: get('entrance'),
					'Платена на': day ? { date: day } : null,
					'Кой плати': /ремонт|фро|обновяв/i.test(text(get('fund'))) && o.fund.method !== 'off' ? 'Фонд „Ремонт“' : 'Касата',
					'Документ №': get('doc') === null ? null : text(get('doc')),
					Бележка: [text(get('note')), text(get('supplier'))].filter(Boolean).join(', ') || null
				});
			});
		} else if (t.kind === 'gridExp') {
			each(t, 'category', (get, at, row) => {
				t.cols.forEach((f, i) => {
					if (!f.startsWith('m:') || isBlank(row[i])) return;
					const sum = amount(row[i], t, at, f.slice(2));
					if (sum) put('Разходи', at, { Месец: f.slice(2), Категория: catName(get('category')), 'Сума (€)': Math.abs(sum) });
				});
			});
		}
	}

	// ── Общата картина ──
	if (rounded) notes.push({ level: 'warn', text: `${rounded === 1 ? '1 сума имаше' : `${rounded} суми имаха`} повече от два знака след запетаята и ${rounded === 1 ? 'е закръглена' : 'са закръглени'} до цент.` });
	const history = out.Разходи.length > 1 || paysFrom.length > 0;
	if (history && fromList && out['Начални салда'].length > 1) notes.push({ level: 'warn', text: `Внасяте и салда, и история от ${o.startMonth.split('-').reverse().join('.')}. Салдата трябва да са отпреди този месец, иначе дълговете се броят два пъти.` });
	if (paysFrom.length && out.Разходи.length === 1) notes.push({ level: 'warn', text: 'Има плащания, но няма сметки на входа. Така всички ще изглеждат платили напред.' });

	if (out.Разходи.length > 1 && !paysFrom.length) notes.push({ level: 'warn', text: 'Има сметки, но няма плащания. Така всички ще изглеждат, че дължат. Добавете таблица с платеното или сменете първия месец.' });

	return {
		dues,
		balances,
		sheets: Object.entries(out).map(([name, rows]) => ({ name, rows })),
		origin: (sheet, row) => (row === undefined ? null : (from.get(`${sheet}|${row}`) ?? null)),
		notes
	};
}

/** „необитаван“, „празен“, „обитаван“ → думата в шаблона. */
function statusOf(c: Cell | undefined): Cell {
	const s = fold(text(c));
	if (/необит|праз|не живе/.test(s)) return 'Необитаван';
	return /обит|жив|^да$/.test(s) ? 'Обитаван' : null;
}

/**
 * Сверка: начисленото по старата таблица срещу дяловете, които Domovapp смята от същите сметки.
 * Старата таблица може да е с фонда или без него — взема се по-близкото.
 */
export function compareDues(book: Book, dues: Due[]): { level: 'info' | 'warn'; text: string } | null {
	const now = dueGap(book, dues);
	if (!now?.off) return now && { level: 'info', text: now.text };
	// Може би само делът на неплащащите е сметнат другояче (RG-45).
	const other = SHARE_WAYS.map(([shares, text]) => ({ text, off: dueGap({ ...book, settings: { ...book.settings, shares: { ...SHARES_DEFAULT, ...shares } } }, dues)!.off })).sort((a, b) => a.off - b.off)[0];
	const hint = other.off * 2 <= now.off ? ` Ако ${other.text}, ${other.off ? `разлика има само при ${other.off}` : 'всичко съвпада'}. Сменете го по-горе и проверете пак.` : '';
	return { level: 'warn', text: now.text + hint };
}

const SHARE_WAYS: Array<[Partial<SharesRule>, string]> = [
	[{}, 'делът на тези, които не плащат, се поема от останалите'],
	[{ exempt: 'cash' }, 'делът на освободените остава за касата'],
	[{ excluded: 'cash' }, 'делът на етажите, които не плащат категория, остава за касата'],
	[{ exempt: 'cash', excluded: 'cash' }, 'делът на освободените и на етажите, които не плащат категория, остава за касата']
];

const finder = (book: Book) => {
	const entrance = new Map(book.entrances.map((e) => [e.id, fold(e.name)]));
	return new Map(book.units.map((u) => [`${entrance.get(u.entranceId)}|${fold(u.number)}`, u]));
};

/** Сверка на крайните остатъци, когато е внесена цялата история (RG-46). */
export function compareBalances(book: Book, balances: Balance[], upTo: string | null): { level: 'info' | 'warn'; text: string } | null {
	if (!balances.length || !upTo || !book.expenses.length) return null;
	const unitOf = finder(book);
	const ours = accounts(book, allCharges(book, upTo));
	const slack = slackFor(book.expenses.length);
	const rows = balances.flatMap((b) => {
		const u = unitOf.get(`${fold(b.entrance)}|${fold(b.number)}`);
		return u ? [{ u, old: Math.round(b.amount * 100), now: ours.get(u.id)!.balance }] : [];
	});
	const off = rows.filter((x) => Math.abs(x.old - x.now) > slack);
	if (!rows.length) return null;
	if (!off.length) return { level: 'info', text: `Сверка: остатъците съвпадат с вашата таблица за всички ${rows.length} имота (до ${formatEur(slack)} от закръгляне).` };
	return { level: 'warn', text: `Сверка: остатъкът е различен при ${off.length} от ${rows.length} имота (${off.slice(0, 3).map((x) => `${low(unitName(x.u))}: при вас ${formatEur(x.old, { sign: true })}, тук ${formatEur(x.now, { sign: true })}`).join('; ')}).` };
}

/** Всяка сметка се закръгля до цент: толкова цента разлика за n сметки е в реда на нещата. */
const slackFor = (n: number) => Math.min(n, Math.ceil(n / 2) + 1);

function dueGap(book: Book, dues: Due[]): { off: number; text: string } | null {
	if (!dues.length || !book.expenses.length) return null;
	const unitOf = finder(book);
	const months = [...new Set(dues.map((d) => d.month))].filter((m) => book.expenses.some((e) => e.month === m)).sort();
	const theirs = new Map<string, Map<string, number>>();
	for (const d of dues) {
		const u = unitOf.get(`${fold(d.entrance)}|${fold(d.number)}`);
		if (!u || !months.includes(d.month)) continue;
		const row = theirs.get(u.id) ?? theirs.set(u.id, new Map()).get(u.id)!;
		row.set(d.month, (row.get(d.month) ?? 0) + d.amount * 100);
	}
	if (!theirs.size) return null;
	const count = (withFund: boolean) => {
		const ours = new Map<string, number>();
		for (const m of months) for (const c of chargesForMonth(book, m, withFund)) ours.set(`${c.unitId}|${m}`, (ours.get(`${c.unitId}|${m}`) ?? 0) + c.amount);
		const units = [...theirs].map(([id, row]) => ({
			u: book.units.find((x) => x.id === id)!,
			old: [...row.values()].reduce((s, v) => s + v, 0),
			now: months.reduce((s, m) => s + (ours.get(`${id}|${m}`) ?? 0), 0)
		}));
		const slack = slackFor(book.expenses.filter((e) => months.includes(e.month)).length);
		const off = units.filter((x) => Math.abs(x.old - x.now) > slack + 0.5);
		const badMonths = months.filter((m) => Math.abs([...theirs].reduce((s, [id, row]) => s + (row.get(m) ?? 0) - (ours.get(`${id}|${m}`) ?? 0), 0)) > theirs.size + 0.5);
		return { units, off, badMonths, gap: units.reduce((s, x) => s + Math.abs(x.old - x.now), 0) };
	};
	const [a, b] = [count(false), count(true)];
	const best = b.gap < a.gap ? b : a;
	const n = best.units.length;
	if (!best.off.length) return { off: 0, text: `Сверка: дяловете съвпадат с вашата таблица за всички ${n} имота и ${months.length} ${months.length === 1 ? 'месец' : 'месеца'}.` };
	const sample = best.off.slice(0, 3).map((x) => `${low(unitName(x.u))}: при вас ${formatEur(Math.round(x.old))}, тук ${formatEur(x.now)}`).join('; ');
	const where = best.badMonths.length
		? ` Общият сбор се различава за ${best.badMonths.slice(0, 4).map(monthLabel).join(', ')}${best.badMonths.length > 4 ? ` и още ${best.badMonths.length - 4}` : ''}: вероятно липсва сметка, въведена е два пъти или е делена на друг брой имоти.`
		: ' Общите сборове съвпадат, значи правилото за някоя сметка е друго: на имот, на човек, без първия етаж.';
	return { off: best.off.length, text: `Сверка: дяловете се различават от вашата таблица при ${best.off.length} от ${n} имота (${sample}).${where}` };
}

/** Дата, позната на проверките; каквото не се разбира, остава, за да се покаже грешката. */
function dateCell(c: Cell): Cell {
	const d = c === null ? null : readDate(c);
	return d ? { date: d } : c;
}

/** „Партер“ → 1, „ет. 3“ → 3, „сутерен“ → 0. */
function floorOf(c: Cell | undefined): Cell {
	if (typeof c !== 'string') return c ?? null;
	const s = c.toLowerCase();
	if (/партер/.test(s)) return 1;
	if (/сутерен|приземен|подзем|мазе/.test(s)) return 0;
	const n = s.match(/-?\d+/);
	return n ? Number(n[0]) : null;
}
