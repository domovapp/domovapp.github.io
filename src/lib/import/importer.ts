/**
 * Импорт от Excel шаблона (RG-26…RG-31): листове → проверка → операции.
 * Нищо не се записва тук. Всяка операция минава през check(), както при ръчно въвеждане.
 */
import { usualFloor } from '../core/floors.ts';
import { checks } from '../core/ledger.ts';
import { formatEur, type Cents } from '../core/money.ts';
import { isMonth, monthOf } from '../core/months.ts';
import { apply, beforeStart, check, newId, type Op } from '../core/ops.ts';
import { changeUnit, type UnitState } from '../core/timeline.ts';
import { DEFAULT_CATEGORIES, MIN_WAGE } from '../core/setup.ts';
import type { Book, Category, Expense, FundMethod, Method, Occupancy, PaidFrom, Payment, Scope, Settings, ShareTo, Unit, UnitKind } from '../core/types.ts';
import type { Cell, Sheet } from './xlsx.ts';
import { cap, entranceName, low, unitName } from '../core/names.ts';

export const TEMPLATE_VERSION = '0.5';
/** По-стари шаблони, които се четат без бележка: новите колони просто ги няма. */
const READABLE = ['0.2', '0.3', '0.4', TEMPLATE_VERSION];

/** error — файлът не може да се внесе; warn — провери го; info — за сведение. */
export type Level = 'error' | 'warn' | 'info';

export interface Issue {
	level: Level;
	sheet: string;
	row?: number;
	text: string;
}

/** Кое наистина пише във файла. Празна клетка не бива да изтрива нещо, когато данните влизат в готова сграда (RG-104). */
export interface Given {
	/** По номера на имота във файла: попълнените полета. */
	units: Map<string, Set<keyof Unit>>;
	/** Освобождаванията по имоти, за да се приложат и върху готов имот. */
	during: Map<string, Array<{ from: string; to?: string; exempt?: { reason: string }; category?: string }>>;
	/** Попълнените полета от лист „Сграда“. */
	fields: Set<string>;
	/** Плащания, чийто номер на разписка е даден от програмата, а не от файла. */
	autoReceipt: Set<string>;
	/** Кой запис от кой ред е: „Разходи|5“ → номерът му. За „Входове“ има и „Сгради|5“. */
	ids: Map<string, string>;
}
export interface ImportResult {
	issues: Issue[];
	items: Array<{ op: Op; text: string }>;
	/** Книгата, каквато би станала. null, ако липсва основното. */
	book: Book | null;
	ok: boolean;
	given: Given;
}

/**
 * Номер на запис от съдържанието му (RG-105): същият ред от същия файл винаги получава същия номер.
 * Така второто внасяне го познава, дори после да е поправен, и излишният цент отива при същия имот.
 */
export function contentId(prefix: string, parts: unknown[]): string {
	const s = JSON.stringify(parts);
	let a = 0x811c9dc5;
	let b = 0x9e3779b9;
	for (let i = 0; i < s.length; i++) {
		const c = s.charCodeAt(i);
		a = Math.imul(a ^ c, 0x01000193) >>> 0;
		b = Math.imul(b ^ (c + i), 0x85ebca6b) >>> 0;
		b = (b ^ (b >>> 13)) >>> 0;
	}
	return prefix + (a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0')).slice(0, 14);
}

const LOOKALIKE: Record<string, string> = { a: 'а', b: 'в', c: 'с', e: 'е', h: 'н', k: 'к', m: 'м', o: 'о', p: 'р', t: 'т', x: 'х', y: 'у' };
/** Латинско „A“ и кирилско „А“ изглеждат еднакво — за сравнение са едно и също. */
export const fold = (s: string) => s.toLowerCase().replace(/[abcehkmoptxy]/g, (c) => LOOKALIKE[c]);
/** Ключ за думи: без регистър, пунктуация, скоби и звездички. */
export const key = (s: string) => fold(s.replace(/\([^)]*\)/g, ' ')).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** Ключ за имена на категории: скобите са част от името. */
export const nameKey = (s: string) => fold(s).replace(/\s+/g, ' ').trim();
/** Ключ за номер или име на вход. */
export const idKey = (s: string) => fold(s).replace(/\s+/g, '');

function dictionary<T>(entries: Array<[T, string[]]>): Map<string, T> {
	return new Map(entries.flatMap(([v, words]) => words.map((w) => [key(w), v] as const)));
}

export const KINDS = dictionary<UnitKind>([
	['apartment', ['Апартамент', 'Ап.', 'Жилище']],
	['shop', ['Магазин']],
	['office', ['Офис']],
	['studio', ['Ателие']],
	['garage', ['Гараж']],
	['parking', ['Паркомясто']],
	['storage', ['Мазе / склад', 'Мазе', 'Склад', 'Таван']],
	['other', ['Друго']]
]);
const OCCUPANCIES = dictionary<Occupancy>([
	['occupied', ['Обитаван']],
	['empty', ['Необитаван', 'Празен']],
	['unknown', ['Не се знае']]
]);
const METHODS = dictionary<Method>([
	['equal', ['По равно на имот', 'По равно', 'Поравно']],
	['perResident', ['По брой живущи', 'По живущи']],
	['idealParts', ['По идеални части']],
	['none', ['Не се разпределя']]
]);
const FUNDS = dictionary<FundMethod | 'floor'>([
	['off', ['Без фонд']],
	['fixed', ['Фиксирана сума на имот']],
	['idealParts', ['Обща сума по идеални части']],
	['floor', ['По идеални части, не под минимума']],
	['legalMin', ['Законовият минимум']]
]);
const HOLDERS = dictionary<'main' | 'k'>([
	['main', ['Домоуправител']],
	['k', ['Касиер']]
]);
const PAID_BY = dictionary<'cash' | 'fund' | 'neighbour' | 'unpaid'>([
	['unpaid', ['Още не е платена', 'Не е платена', 'Неплатена']],
	['cash', ['Касата', 'Каса']],
	['fund', ['Фонд „Ремонт“', 'Фонд']],
	['neighbour', ['Съсед']]
]);
const PAY_METHODS = dictionary<'cash' | 'bank'>([
	['cash', ['В брой']],
	['bank', ['По банка', 'Банка', 'Банков превод', 'Превод']]
]);
const COLLECT = dictionary<'included' | 'separate'>([
	['included', ['Включен във вноската', 'Включен']],
	['separate', ['Отделно', 'Отделен']]
]);
const PURPOSE = dictionary<'upkeep' | 'fund'>([
	['upkeep', ['Поддръжка']],
	['fund', ['Фонд „Ремонт“', 'Фонд']]
]);
const ON_SALE = dictionary<'keep' | 'reset'>([
	['keep', ['Остава към имота']],
	['reset', ['Нулира се']]
]);
const SHARE = dictionary<ShareTo>([
	['others', ['От останалите', 'Останалите']],
	['cash', ['От касата', 'Касата', 'За касата']]
]);
const YES_NO = dictionary<boolean>([
	[true, ['Да']],
	[false, ['Не']]
]);
/** Думите в шаблона за вид и начин на делене. */
export const KIND_WORD: Record<UnitKind, string> = { apartment: 'Апартамент', shop: 'Магазин', office: 'Офис', studio: 'Ателие', garage: 'Гараж', parking: 'Паркомясто', storage: 'Мазе / склад', other: 'Друго' };
export const METHOD_WORD: Record<Method, string> = { equal: 'По равно на имот', perResident: 'По брой живущи', idealParts: 'По идеални части', none: 'Не се разпределя' };
export const MONTHS = ['януари', 'февруари', 'март', 'април', 'май', 'юни', 'юли', 'август', 'септември', 'октомври', 'ноември', 'декември'];

/** Колоните на шаблона. Тестът проверява, че файлът в static/ има точно тези. */
export const COLUMNS = {
	Сграда: ['Поле', 'Стойност', 'Пояснение'],
	Входове: ['Сграда', 'Вход'],
	Обекти: ['Сграда', 'Вход', 'Имот №', 'Вид', 'Етаж', 'Площ (м²)', 'Ид. части (%)', 'Живущи', 'Деца под 6 г.', 'Животни', 'Статус', 'Участва в общите разходи', 'Общ собственик с имот'],
	Хора: ['Сграда', 'Вход', 'Имот №', 'Име', 'Роля', 'Телефон', 'Имейл', 'Основен контакт'],
	'Начални салда': ['Сграда', 'Вход', 'Имот №', 'Дължи (€)', 'Платено напред (€)', 'Бележка'],
	Категории: ['Категория', 'Как се дели', 'Само за вид', 'Само за имоти', 'Без етажи', 'Решение на ОС'],
	Освобождавания: ['Сграда', 'Вход', 'Имот №', 'От какво', 'Причина', 'От месец', 'До месец'],
	Разходи: ['Месец', 'Категория', 'Сума (€)', 'Сграда', 'Вход', 'За период', 'Платена на', 'Кой плати', 'Имот на съседа', 'При кого са парите', 'Документ №', 'Бележка'],
	Плащания: ['Дата', 'Сграда', 'Вход', 'Имот №', 'Сума (€)', 'За какво', 'За година', 'Начин', 'Кой прибра парите', 'Разписка №', 'Бележка'],
	Информация: ['Вид', 'Име', 'Номер', 'Бележка']
} as const;
export type SheetName = keyof typeof COLUMNS;

export const FIELDS = [
	'Версия на шаблона',
	'Име',
	'Адрес',
	'Първи месец',
	'Пари в касата в началото',
	'Има касиер',
	'Парите в началото са у',
	'Фонд „Ремонт“',
	'Сума за фонда на месец',
	'Фондът се събира',
	'Събрано във фонда в началото',
	'Кои имоти плащат фонда',
	'Годишна вноска, обитаван имот',
	'Годишна вноска, необитаван имот',
	'Срок за годишната вноска',
	'Кои имоти дължат годишна вноска',
	'При продажба на имот сметката',
	'Делът на освободен имот',
	'Делът на етаж, който не плаща категория'
] as const;
export type Field = (typeof FIELDS)[number];

export const isBlank = (c: Cell | undefined) => c === null || c === undefined || (typeof c === 'string' && !c.trim());

export function text(c: Cell | undefined): string {
	if (c === null || c === undefined) return '';
	if (typeof c === 'string') return c.trim().replace(/\s+/g, ' ');
	if (typeof c === 'boolean') return c ? 'Да' : 'Не';
	if (typeof c === 'number') return String(c);
	if ('date' in c) return c.date.split('-').reverse().join('.');
	if ('percent' in c) return `${c.percent}%`;
	return c.error;
}

const isDate = (iso: string) => {
	const d = new Date(`${iso}T00:00:00Z`);
	return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso;
};
const p2 = (s: string) => s.padStart(2, '0');

export function readDate(c: Cell): string | null {
	let iso = '';
	if (c && typeof c === 'object' && 'date' in c) iso = c.date;
	else if (typeof c === 'string') {
		const s = c.trim().replace(/\s*г\.?$/, '');
		const a = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/);
		const b = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
		if (a) iso = `${a[1]}-${p2(a[2])}-${p2(a[3])}`;
		else if (b) iso = `${b[3]}-${p2(b[2])}-${p2(b[1])}`;
	}
	return iso && isDate(iso) ? iso : null;
}

export function readMonth(c: Cell): string | null {
	const d = readDate(c);
	if (d) return monthOf(d);
	if (typeof c !== 'string') return null;
	const s = c.trim().replace(/\s*г\.?$/, '');
	const a = s.match(/^(\d{4})[-./](\d{1,2})$/);
	const b = s.match(/^(\d{1,2})[-./](\d{4})$/);
	const w = s.toLowerCase().match(/^(\p{L}+)\s+(\d{4})$/u);
	const m = a ? `${a[1]}-${p2(a[2])}` : b ? `${b[2]}-${p2(b[1])}` : w ? `${w[2]}-${p2(String(MONTHS.indexOf(w[1]) + 1))}` : '';
	return isMonth(m) ? m : null;
}

/** Число от клетка: 4.51, "4,51", "1 234,50". */
function readNumber(c: Cell): number | null {
	if (typeof c === 'number') return c;
	if (typeof c !== 'string') return null;
	const s = c.replace(/\s/g, '').replace(',', '.').replace(/−/g, '-');
	return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null;
}

/** Заглавният ред на лист от шаблона и мястото на всяка позната колона. null, ако го няма. */
export function locate(rows: Cell[][], name: SheetName): { head: number; at: Map<string, number> } | null {
	const known = new Map<string, string>(COLUMNS[name].map((c) => [key(c), c]));
	let head = -1;
	let best = 0;
	rows.slice(0, 10).forEach((r, i) => {
		const hits = r.filter((c) => typeof c === 'string' && known.has(key(c))).length;
		if (hits > best) [head, best] = [i, hits];
	});
	if (best < 2) return null;
	const at = new Map<string, number>();
	rows[head].forEach((c, i) => {
		const col = isBlank(c) ? undefined : known.get(key(text(c)));
		if (col && !at.has(col)) at.set(col, i);
	});
	return { head, at };
}
export const findSheet = (sheets: Sheet[], name: string) => sheets.find((s) => key(s.name) === key(name));

interface Row {
	n: number;
	/** Стойността в колоната. */
	get: (col: string) => Cell;
}

/**
 * keep: номерата на редовете от непоправения файл (given.ids). Ред, поправен в прегледа, остава същият запис и второто
 * внасяне на същия файл го познава (RG-119).
 */
export function importBook(sheets: Sheet[], today: string, keep?: ReadonlyMap<string, string>): ImportResult {
	const issues: Issue[] = [];
	const given: Given = { units: new Map(), during: new Map(), fields: new Set(), autoReceipt: new Set(), ids: new Map() };
	/** Еднакви редове в един файл пак са отделни записи. */
	const nth = new Map<string, number>();
	const taken = new Set(keep?.values());
	const rowId = (prefix: string, sheet: string, row: number, parts: unknown[]) => {
		const k = JSON.stringify([prefix, parts]);
		const next = () => (nth.set(k, (nth.get(k) ?? 0) + 1), contentId(prefix, [...parts, nth.get(k)]));
		let id = keep?.get(`${sheet}|${row}`);
		// Добавен ред с думите на друг, вече поправен, е отделен запис.
		if (!id) do id = next(); while (taken.has(id));
		given.ids.set(`${sheet}|${row}`, id);
		return id;
	};
	const add = (level: Level, sheet: string, row: number | undefined, message: string) => void issues.push({ level, sheet, row, text: message });

	/** Намира заглавния ред и дава редовете под него. */
	function table(name: SheetName, required = false): Row[] {
		const sheet = findSheet(sheets, name);
		if (!sheet) {
			add(required ? 'error' : 'info', name, undefined, required ? 'Липсва този лист.' : 'Листът липсва и се приема за празен.');
			return [];
		}
		const place = locate(sheet.rows, name);
		if (!place) {
			if (sheet.rows.some((r) => r.some((c) => !isBlank(c)))) add('error', name, undefined, 'Не намирам заглавния ред на таблицата. Не променяйте имената на колоните.');
			return [];
		}
		const { head, at } = place;
		const unknown: Array<[number, string]> = [];
		sheet.rows[head].forEach((c, i) => {
			if (isBlank(c)) return;
			const col = COLUMNS[name].find((x) => key(x) === key(text(c)));
			if (!col) unknown.push([i, text(c)]);
			else if (at.get(col) !== i) add('error', name, head + 1, `Колоната „${col}“ е повторена.`);
		});
		const body = sheet.rows.slice(head + 1).map((cells, i) => ({ cells, n: head + 2 + i }));
		for (const [i, title] of unknown) {
			if (body.some((r) => !isBlank(r.cells[i]))) add('warn', name, head + 1, `Колоната „${title}“ не е от шаблона и се пропуска.`);
		}
		for (const col of COLUMNS[name]) if (!at.has(col) && body.some((r) => r.cells.some((c) => !isBlank(c)))) add('info', name, head + 1, `Колоната „${col}“ липсва и се приема за празна.`);
		return body
			.filter((r) => [...at.values()].some((i) => !isBlank(r.cells[i])))
			.map((r) => ({
				n: r.n,
				get: (col: string) => {
					const i = at.get(col);
					const c = i === undefined ? null : r.cells[i];
					return isBlank(c) ? null : c;
				}
			}));
	}

	/** Чете клетка с дадена функция; при неразбираема стойност записва грешка и връща undefined. */
	function word<T>(dict: Map<string, T>, sheet: string, row: Row, col: string): T | undefined {
		const c = row.get(col);
		if (c === null) return undefined;
		const v = dict.get(key(text(c)));
		if (v === undefined) add('error', sheet, row.n, `„${col}“: не разбирам „${text(c)}“. Изберете стойност от списъка.`);
		return v;
	}
	function money(sheet: string, row: number, col: string, c: Cell): Cents | undefined {
		if (c === null) return undefined;
		let n: number | null = null;
		if (typeof c === 'number') n = c;
		else if (typeof c === 'string') {
			if (/лв|лева|bgn/i.test(c)) {
				add('error', sheet, row, `„${col}“: „${text(c)}“ е в лева. Всички суми са в евро (разделете на 1,95583).`);
				return undefined;
			}
			n = readNumber(c.replace(/€|eur|евро/gi, ''));
		}
		if (n === null || Math.abs(n) > 1e9) {
			add('error', sheet, row, `„${col}“: „${text(c)}“ не е сума.`);
			return undefined;
		}
		const cents = Math.round(Number((n * 100).toFixed(6)));
		if (Math.abs(n * 100 - cents) > 1e-4) add('warn', sheet, row, `„${col}“: ${String(n).replace('.', ',')} е закръглено до ${formatEur(cents)}.`);
		return cents;
	}
	function whole(sheet: string, row: Row, col: string, min = 0, max = 99): number | undefined {
		const c = row.get(col);
		if (c === null) return undefined;
		const n = readNumber(c);
		if (n === null || !Number.isInteger(n) || n < min || n > max) {
			add('error', sheet, row.n, `„${col}“: „${text(c)}“ трябва да е цяло число от ${min} до ${max}.`);
			return undefined;
		}
		return n;
	}

	// ── Сграда ────────────────────────────────────────────────
	const S = 'Сграда';
	const fields = new Map<Field, { c: Cell; n: number }>();
	const fieldKeys = new Map(FIELDS.map((f) => [key(f), f]));
	for (const r of table('Сграда', true)) {
		if (r.get('Стойност') === null) continue;
		const f = fieldKeys.get(key(text(r.get('Поле'))));
		if (f) {
			fields.set(f, { c: r.get('Стойност'), n: r.n });
			given.fields.add(f);
		}
		else add('warn', S, r.n, `Полето „${text(r.get('Поле'))}“ не е от шаблона и се пропуска.`);
	}
	const fieldText = (f: Field) => text(fields.get(f)?.c);
	const fieldMoney = (f: Field) => {
		const x = fields.get(f);
		return x ? money(S, x.n, f, x.c) : undefined;
	};
	const fieldWord = <T>(dict: Map<string, T>, f: Field): T | undefined => {
		const x = fields.get(f);
		if (!x) return undefined;
		const v = dict.get(key(text(x.c)));
		if (v === undefined) add('error', S, x.n, `„${f}“: не разбирам „${text(x.c)}“. Изберете стойност от списъка.`);
		return v;
	};

	const version = fieldText('Версия на шаблона').replace(',', '.');
	if (version && !READABLE.includes(version)) add('warn', S, fields.get('Версия на шаблона')?.n, `Файлът е по шаблон ${version}, а Domovapp чете ${TEMPLATE_VERSION}. Проверете прегледа внимателно.`);
	const name = fieldText('Име');
	if (!name) add('error', S, undefined, 'Въведете „Име“ на етажната собственост.');
	const startCell = fields.get('Първи месец');
	const startMonth = startCell ? readMonth(startCell.c) : null;
	if (!startMonth) add('error', S, startCell?.n, startCell ? `„Първи месец“: не разбирам „${text(startCell.c)}“. Пишете го като 2026-12.` : 'Въведете „Първи месец“, например 2026-12.');
	else if (startMonth > monthOf(today)) add('info', S, startCell?.n, `Първият месец ${startMonth} още не е започнал. Дотогава не се начислява нищо.`);

	const fundWord = fieldWord(FUNDS, 'Фонд „Ремонт“') ?? 'off';
	const fundMethod: FundMethod = fundWord === 'floor' ? 'idealParts' : fundWord;
	const fundAmount = fieldMoney('Сума за фонда на месец') ?? 0;
	const needsAmount = fundMethod === 'fixed' || fundMethod === 'idealParts';
	if (needsAmount && fundAmount <= 0) add('error', S, fields.get('Сума за фонда на месец')?.n, 'Въведете „Сума за фонда на месец“.');
	if (!needsAmount && fundAmount) add('warn', S, fields.get('Сума за фонда на месец')?.n, 'Сумата за фонда не се ползва при избрания начин.');

	const kindList = (sheet: string, row: number, col: string, raw: string): UnitKind[] | undefined => {
		const kinds = raw.split(/[,;]/).map((x) => x.trim()).filter(Boolean).flatMap((w) => {
			if (['всички', 'всички имоти'].includes(key(w))) return [];
			const k = KINDS.get(key(w));
			if (!k) add('error', sheet, row, `„${col}“: не разбирам „${w}“. Пишете видове имоти, напр. Апартамент, Магазин.`);
			return k ? [k] : [];
		});
		return kinds.length ? kinds : undefined;
	};
	const fieldKinds = (f: Field) => {
		const x = fields.get(f);
		return x ? kindList(S, x.n, f, text(x.c)) : undefined;
	};
	const collect = fieldWord(COLLECT, 'Фондът се събира') ?? 'included';
	const fundOpening = fieldMoney('Събрано във фонда в началото') ?? 0;
	if (fundOpening < 0) add('error', S, fields.get('Събрано във фонда в началото')?.n, 'Събраното във фонда не може да е отрицателно.');
	if (fundOpening && fundMethod === 'off') add('warn', S, fields.get('Събрано във фонда в началото')?.n, 'Има събрано във фонда, но фонд „Ремонт“ не е избран. Сумата остава само в касата.');
	const fundKinds = fieldKinds('Кои имоти плащат фонда');
	const annualKinds = fieldKinds('Кои имоти дължат годишна вноска');

	const cashier = fieldWord(YES_NO, 'Има касиер') ?? false;
	const openingHolder = fieldWord(HOLDERS, 'Парите в началото са у');
	if (openingHolder === 'k' && !cashier) add('error', S, fields.get('Парите в началото са у')?.n, 'Парите са у касиера, но „Има касиер“ не е „Да“.');

	const occupied = fieldMoney('Годишна вноска, обитаван имот');
	const empty = fieldMoney('Годишна вноска, необитаван имот');
	const dueField = fields.get('Срок за годишната вноска');
	let dueMonth = 6;
	if (dueField) {
		const byName = MONTHS.indexOf(text(dueField.c).toLowerCase()) + 1;
		const n = byName || readNumber(dueField.c);
		if (n && Number.isInteger(n) && n >= 1 && n <= 12) dueMonth = n;
		else add('error', S, dueField.n, `„Срок за годишната вноска“: напишете месец, например юни.`);
	}
	if ((occupied ?? 0) < 0 || (empty ?? 0) < 0) add('error', S, undefined, 'Годишната вноска не може да е отрицателна.');

	const settings: Settings = {
		name,
		address: fieldText('Адрес') || undefined,
		startMonth: startMonth ?? monthOf(today),
		openingCash: fieldMoney('Пари в касата в началото') ?? 0,
		fund: fundMethod === 'off' ? { method: 'off', amount: 0 } : { method: fundMethod, amount: needsAmount ? fundAmount : 0, ...(fundWord === 'floor' ? { floor: true as const } : {}), collect, opening: fundOpening || undefined, onlyKinds: fundKinds },
		minWage: { ...MIN_WAGE },
		holders: cashier ? [{ id: 'main', name: 'Домоуправител' }, { id: 'k', name: 'Касиер' }] : undefined,
		openingHolder: cashier ? openingHolder : undefined,
		annual: occupied || empty ? { occupied: occupied ?? 0, empty: empty ?? 0, dueMonth, onlyKinds: annualKinds } : undefined,
		onSale: fieldWord(ON_SALE, 'При продажба на имот сметката') ?? 'keep',
		shares: { exempt: fieldWord(SHARE, 'Делът на освободен имот') ?? 'others', excluded: fieldWord(SHARE, 'Делът на етаж, който не плаща категория') ?? 'others' }
	};
	if (!fields.has('Пари в касата в началото')) add('warn', S, undefined, 'Няма „Пари в касата в началото“ — приема се 0,00 €.');

	// ── Входове ───────────────────────────────────────────────
	interface Ent {
		id: string;
		name: string;
		building: { id: string; name: string };
	}
	const buildings: Array<{ id: string; name: string }> = [];
	const entrances: Ent[] = [];
	const buildingFor = (n: string, row?: number) => {
		let b = buildings.find((x) => idKey(x.name) === idKey(n));
		if (!b) {
			const kept = row ? keep?.get(`Сгради|${row}`) : undefined;
			buildings.push((b = { id: kept && !buildings.some((x) => x.id === kept) ? kept : contentId('b', [nameKey(name), idKey(n)]), name: n }));
		}
		if (row) given.ids.set(`Сгради|${row}`, b.id);
		return b;
	};
	const entranceId = (b: string, e: string) => contentId('e', [nameKey(name), idKey(b), idKey(e)]);
	for (const r of table('Входове')) {
		const e = text(r.get('Вход'));
		const b = buildingFor(text(r.get('Сграда')) || buildings.at(-1)?.name || 'Блок', r.n);
		if (!e) add('error', 'Входове', r.n, 'Липсва име на входа.');
		else if (entrances.some((x) => x.building === b && idKey(x.name) === idKey(e))) add('error', 'Входове', r.n, `${cap(entranceName({ name: e }))} е повторен.`);
		else {
			const id = keep?.get(`Входове|${r.n}`) ?? entranceId(b.name, e);
			given.ids.set(`Входове|${r.n}`, id);
			entrances.push({ id, name: e, building: b });
		}
	}
	const unitRows = table('Обекти', true);
	if (!entrances.length) {
		// Без лист „Входове“ входовете се вземат от „Обекти“.
		for (const r of unitRows) {
			const b = buildingFor(text(r.get('Сграда')) || 'Блок');
			const e = text(r.get('Вход')) || 'А';
			if (!entrances.some((x) => x.building === b && idKey(x.name) === idKey(e))) entrances.push({ id: entranceId(b.name, e), name: e, building: b });
		}
		if (entrances.length) add('info', 'Входове', undefined, 'Листът е празен — входовете са взети от „Обекти“.');
	}
	const matchEntrances = (b: string, e: string) => entrances.filter((x) => (!b || idKey(x.building.name) === idKey(b)) && (!e || idKey(x.name) === idKey(e)));

	// ── Обекти ────────────────────────────────────────────────
	const U = 'Обекти';
	const units: Unit[] = [];
	const entOf = new Map<string, Ent>();
	const parts: Array<{ unit: Unit; n: number; percent: boolean }> = [];
	const noFloor: string[] = [];
	const rowOf = new Map<string, { ref: string; n: number }>();
	for (const r of unitRows) {
		const number = text(r.get('Имот №'));
		if (!number) {
			add('error', U, r.n, 'Липсва „Имот №“.');
			continue;
		}
		const found = matchEntrances(text(r.get('Сграда')), text(r.get('Вход')));
		if (found.length !== 1) {
			const where = [text(r.get('Сграда')), text(r.get('Вход'))].filter(Boolean).join(', ');
			add('error', U, r.n, found.length ? `Имот ${number}: посочете входа${where ? ' и сградата' : ''}, защото има повече от един.` : `Имот ${number}: няма вход „${where}“ в лист „Входове“.`);
			continue;
		}
		const ent = found[0];
		if (units.some((u) => u.entranceId === ent.id && idKey(u.number) === idKey(number))) {
			add('error', U, r.n, `Имот ${number} е повторен във ${entranceName(ent)}. Ако е гараж или магазин, пишете го с буква: Г${number}, М${number}.`);
			continue;
		}
		const kind = word(KINDS, U, r, 'Вид') ?? 'apartment';
		const called = unitName({ kind, number });
		const floor = whole(U, r, 'Етаж', -5, 60);
		// Гаражът, паркомястото и мазето си имат обичайно място; за другите етажът се пита.
		if (r.get('Етаж') === null && usualFloor(kind) === 1) noFloor.push(number);
		const people = r.get('Живущи');
		const peopleUnknown = people !== null && /^\?+$|^не се знае$/i.test(text(people));
		const residents = peopleUnknown ? undefined : whole(U, r, 'Живущи');
		let occupancy = word(OCCUPANCIES, U, r, 'Статус');
		occupancy ??= residents === undefined ? 'unknown' : residents > 0 ? 'occupied' : 'empty';
		if (occupancy === 'empty' && residents) add('warn', U, r.n, `${called} е необитаван, но има ${residents} живущи. Брои се като 1.`);
		if (occupancy === 'occupied' && residents === 0) add('warn', U, r.n, `${called} е обитаван, но с 0 живущи. Брои се като 1.`);
		const kids = whole(U, r, 'Деца под 6 г.') ?? 0;
		if (residents !== undefined && kids > residents) add('error', U, r.n, `${called}: децата под 6 г. са повече от живущите. „Живущи“ са всички, заедно с децата.`);
		const areaCell = r.get('Площ (м²)');
		const area = areaCell === null ? undefined : (readNumber(areaCell) ?? undefined);
		if (areaCell !== null && (area === undefined || area < 0)) add('error', U, r.n, `„Площ (м²)“: „${text(areaCell)}“ не е число.`);
		const unit: Unit = {
			id: rowId('u', U, r.n, [nameKey(name), idKey(ent.building.name), idKey(ent.name), idKey(number)]),
			entranceId: ent.id,
			number,
			kind,
			floor: floor ?? usualFloor(kind),
			areaM2: area || undefined,
			residents: residents ?? (occupancy === 'empty' ? 0 : 1),
			kidsUnder6: kids,
			pets: whole(U, r, 'Животни') ?? 0,
			occupancy,
			participates: word(YES_NO, U, r, 'Участва в общите разходи') ?? true,
			opening: 0
		};
		const ic = r.get('Ид. части (%)');
		if (ic !== null) {
			const percent = typeof ic === 'object' && 'percent' in ic;
			const v = percent ? (ic as { percent: number }).percent : readNumber(typeof ic === 'string' ? ic.replace('%', '') : ic);
			if (v === null || v < 0 || v > 100) add('error', U, r.n, `„Ид. части (%)“: „${text(ic)}“ трябва да е от 0 до 100.`);
			else if (v > 0) {
				unit.idealPart = v;
				parts.push({ unit, n: r.n, percent: percent || (typeof ic === 'string' && ic.includes('%')) });
			}
		}
		const has = new Set<keyof Unit>(['number', 'entranceId']);
		for (const [col, field] of [['Вид', 'kind'], ['Етаж', 'floor'], ['Площ (м²)', 'areaM2'], ['Ид. части (%)', 'idealPart'], ['Живущи', 'residents'], ['Деца под 6 г.', 'kidsUnder6'], ['Животни', 'pets'], ['Статус', 'occupancy'], ['Участва в общите разходи', 'participates']] as const) if (r.get(col) !== null && !(field === 'residents' && peopleUnknown)) has.add(field);
		// Обитаван или не се познава и по живущите.
		if (has.has('residents')) has.add('occupancy');
		given.units.set(unit.id, has);
		units.push(unit);
		rowOf.set(unit.id, { ref: text(r.get('Общ собственик с имот')), n: r.n });
		entOf.set(unit.id, ent);
	}
	if (!unitRows.length) add('error', U, undefined, 'Няма нито един имот.');
	if (units.length > 2000) add('error', U, undefined, 'Най-много 2000 имота.');
	if (noFloor.length) add('warn', U, undefined, `Без етаж: ${list(noFloor)}. Приема се етаж 1.`);
	// Идеалните части са 100% за всяка сграда поотделно.
	for (const b of buildings) {
		const own = parts.filter((x) => entOf.get(x.unit.id)!.building === b);
		if (!own.length) continue;
		const where = buildings.length > 1 ? `${b.name}: ` : '';
		const total = () => own.reduce((s, x) => s + x.unit.idealPart!, 0);
		if (own.length > 1 && !own.some((x) => x.percent) && Math.abs(total() - 1) < 0.02) {
			for (const x of own) x.unit.idealPart! *= 100;
			add('info', U, undefined, `${where}идеалните части са записани като дроби (сборът е 1) и са превърнати в проценти.`);
		}
		for (const x of own) x.unit.idealPart = Math.round(x.unit.idealPart! * 1e6) / 1e6;
		if (Math.abs(total() - 100) > 0.05) add('warn', U, undefined, `${where}сборът на идеалните части е ${total().toLocaleString('bg-BG', { maximumFractionDigits: 3 })}%, а не 100%. Проверете дали няма грешно число.`);
	}

	const label = (u: Unit) => `${unitName(u)}${entrances.length > 1 ? ` (${entranceName(entOf.get(u.id))})` : ''}`;

	/** Имот по номер. Входът и сградата са нужни само при повторени номера. Чете и „А/7“, и „Блок 2/А/7“. */
	function findUnit(sheet: string, row: number, ref: string, b = '', e = ''): Unit | undefined {
		const inside = (ent: string, num: string, bld = b) => {
			const ok = new Set(matchEntrances(bld, ent).map((x) => x.id));
			return units.filter((u) => ok.has(u.entranceId) && idKey(u.number) === idKey(num));
		};
		let found = inside(e, ref);
		if (!found.length && ref.includes('/')) {
			const p = ref.split('/').map((x) => x.trim());
			found = p.length === 3 ? inside(p[1], p[2], p[0]) : inside(p[0], p.slice(1).join('/'));
		}
		if (found.length === 1) return found[0];
		add('error', sheet, row, found.length ? `Имот ${ref} го има в няколко входа. Посочете входа.` : `Няма имот „${ref}“${e ? ` във ${entranceName({ name: e })}` : ''} в лист „Обекти“.`);
		return undefined;
	}
	function unitOf(sheet: string, r: Row): Unit | undefined {
		const ref = text(r.get('Имот №'));
		if (!ref) {
			add('error', sheet, r.n, 'Липсва „Имот №“.');
			return undefined;
		}
		return findUnit(sheet, r.n, ref, text(r.get('Сграда')), text(r.get('Вход')));
	}

	// ── Общ собственик (RG-33) ────────────────────────────────
	const ownerCol = new Map<string, { ref: string; n: number }>();
	for (const [id, x] of rowOf) if (x.ref) ownerCol.set(id, x);
	for (const [id, { ref, n }] of ownerCol) {
		const u = units.find((x) => x.id === id)!;
		const e = entOf.get(id)!;
		for (const one of ref.split(/[,;]/).map((x) => x.trim()).filter(Boolean)) {
			// Първо в същия вход: гараж Г1 във вход А и „7“ значи ап. 7 във вход А.
			const near = units.filter((x) => entOf.get(x.id) === e && idKey(x.number) === idKey(one));
			const other = near.length === 1 ? near[0] : findUnit(U, n, one);
			if (!other) continue;
			if (other === u) {
				add('error', U, n, `${label(u)} е посочен като свой общ собственик.`);
				continue;
			}
			const owner = other.owner ?? u.owner ?? newId('w');
			const merge = new Set([u.owner, other.owner].filter(Boolean));
			for (const x of units) if (x === u || x === other || (x.owner && merge.has(x.owner))) {
				x.owner = owner;
				given.units.get(x.id)!.add('owner');
			}
		}
	}

	// ── Хора ──────────────────────────────────────────────────
	const primary = new Set<string>();
	let extraPeople = 0;
	for (const r of table('Хора')) {
		const u = unitOf('Хора', r);
		if (!u) continue;
		const main = word(YES_NO, 'Хора', r, 'Основен контакт') ?? false;
		if (main && primary.has(u.id)) add('warn', 'Хора', r.n, `${label(u)} има повече от един основен контакт. Остава първият.`);
		if (u.contact) extraPeople++;
		if (!u.contact || (main && !primary.has(u.id))) {
			u.contact = { name: text(r.get('Име')) || undefined, phone: text(r.get('Телефон')) || undefined, email: text(r.get('Имейл')) || undefined };
		}
		if (main) primary.add(u.id);
		given.units.get(u.id)!.add('contact');
	}
	if (extraPeople) add('info', 'Хора', undefined, `Domovapp пази по един контакт на имот. ${extraPeople === 1 ? 'Още 1 човек остава' : `Още ${extraPeople} души остават`} само във файла.`);

	// ── Начални салда ─────────────────────────────────────────
	const B = 'Начални салда';
	const seen = new Set<string>();
	for (const r of table(B)) {
		const owes = money(B, r.n, 'Дължи (€)', r.get('Дължи (€)')) ?? 0;
		const ahead = money(B, r.n, 'Платено напред (€)', r.get('Платено напред (€)')) ?? 0;
		const u = unitOf(B, r);
		if (!u) continue;
		if (owes < 0 || ahead < 0) add('error', B, r.n, 'Пишете сумите без минус: дългът е в „Дължи“, а надплатеното в „Платено напред“.');
		if (owes && ahead) add('error', B, r.n, `${label(u)} не може едновременно да дължи и да е платил напред.`);
		if (seen.has(u.id)) add('error', B, r.n, `${label(u)} е повторен.`);
		seen.add(u.id);
		u.opening = ahead - owes;
		given.units.get(u.id)!.add('opening');
	}

	// ── Категории ─────────────────────────────────────────────
	const C = 'Категории';
	const categories: Category[] = [];
	const catRows = table(C);
	for (const r of catRows) {
		const n = text(r.get('Категория'));
		if (!n) {
			add('error', C, r.n, 'Липсва име на категорията.');
			continue;
		}
		if (categories.some((c) => nameKey(c.name) === nameKey(n))) {
			add('error', C, r.n, `Категория „${n}“ е повторена.`);
			continue;
		}
		if (r.get('Как се дели') === null) add('error', C, r.n, `„${n}“: изберете как се дели.`);
		const cat: Category = { id: rowId('c', C, r.n, [nameKey(name), nameKey(n)]), name: n, method: word(METHODS, C, r, 'Как се дели') ?? 'equal' };
		const split = (col: string) => text(r.get(col)).split(/[,;]/).map((x) => x.trim()).filter(Boolean);
		const kinds = kindList(C, r.n, 'Само за вид', text(r.get('Само за вид')));
		const floors = split('Без етажи').map(Number);
		if (floors.some((f) => !Number.isInteger(f))) add('error', C, r.n, `„Без етажи“: „${text(r.get('Без етажи'))}“ — пишете номера на етажи, напр. 1.`);
		else if (floors.length) cat.exceptFloors = floors;
		if (r.get('Решение на ОС') !== null) cat.decision = text(r.get('Решение на ОС'));
		const only = split('Само за имоти').flatMap((w) => findUnit(C, r.n, w)?.id ?? []);
		if (kinds) cat.onlyKinds = kinds;
		if (only.length) cat.onlyUnits = only;
		categories.push(cat);
	}
	if (!catRows.length) {
		categories.push(...DEFAULT_CATEGORIES.map((c) => ({ id: contentId('c', [nameKey(name), nameKey(c.name)]), ...c })));
		add('info', C, undefined, 'Няма въведени категории — ползват се обичайните на Domovapp.');
	}
	const catByName = (n: string) => categories.find((c) => nameKey(c.name) === nameKey(n));

	// ── Разходи ───────────────────────────────────────────────
	const X = 'Разходи';
	type Planned = { op: Op; text: string; sheet: string; row: number };
	const planned: Planned[] = [];
	const holder = (sheet: string, r: Row, col: string): string | undefined => {
		const h = word(HOLDERS, sheet, r, col);
		if (h === 'k' && !cashier) {
			add('error', sheet, r.n, `„${col}“ е „Касиер“, но в лист „Сграда“ „Има касиер“ не е „Да“.`);
			return undefined;
		}
		return cashier ? (h ?? 'main') : undefined;
	};
	const twice = new Map<string, number>();
	const repeated = (sheet: string, row: number, id: string, what: string) => {
		const k = `${sheet}|${id}`;
		if (twice.has(k)) add('warn', sheet, row, `${what} прилича на ред ${twice.get(k)}. Ако е въведено два пъти, изтрийте единия ред.`);
		else twice.set(k, row);
	};
	for (const r of table(X)) {
		const before = issues.length;
		const mc = r.get('Месец');
		const month = mc === null ? null : readMonth(mc);
		if (!month) add('error', X, r.n, mc === null ? 'Липсва „Месец“.' : `„Месец“: не разбирам „${text(mc)}“. Пишете го като 2026-12.`);
		const cn = text(r.get('Категория'));
		const cat = cn ? catByName(cn) : undefined;
		if (!cat) add('error', X, r.n, cn ? `Няма категория „${cn}“ в лист „Категории“.` : 'Липсва „Категория“.');
		const amount = money(X, r.n, 'Сума (€)', r.get('Сума (€)'));
		if (r.get('Сума (€)') === null) add('error', X, r.n, 'Липсва „Сума (€)“.');
		const b = text(r.get('Сграда'));
		const e = text(r.get('Вход'));
		let scope: Scope = { level: 'all' };
		if (b || e) {
			const found = matchEntrances(b, e);
			if (!found.length) add('error', X, r.n, `Няма такава сграда или вход: „${[b, e].filter(Boolean).join(', ')}“.`);
			else if (!e) scope = buildings.length > 1 ? { level: 'building', id: found[0].building.id } : scope;
			else if (found.length > 1) add('error', X, r.n, `${cap(entranceName({ name: e }))} го има в няколко сгради. Посочете сградата.`);
			else scope = entrances.length > 1 ? { level: 'entrance', id: found[0].id } : scope;
		}
		const by = word(PAID_BY, X, r, 'Кой плати') ?? 'cash';
		const h = holder(X, r, 'При кого са парите');
		const nb = text(r.get('Имот на съседа'));
		const pc = r.get('Платена на');
		const paidOn = pc === null ? undefined : (readDate(pc) ?? undefined);
		if (pc !== null && !paidOn) add('error', X, r.n, `„Платена на“: не разбирам „${text(pc)}“. Пишете я като 05.12.2026.`);
		if (paidOn && by === 'unpaid') add('error', X, r.n, 'Има дата на плащане, но „Кой плати“ е „Още не е платена“.');
		let paid: PaidFrom = by === 'unpaid' ? { from: 'cash' } : by === 'fund' ? { from: 'fund', holder: h } : { from: 'cash', holder: h };
		if (by === 'neighbour') {
			const u = nb ? findUnit(X, r.n, nb) : undefined;
			if (!nb) add('error', X, r.n, 'Платил е съсед — посочете „Имот на съседа“.');
			if (u) paid = { from: 'cash', holder: h, refundTo: u.id };
		} else if (nb) add('warn', X, r.n, '„Имот на съседа“ се ползва само когато е платил съсед.');
		if (by === 'fund' && fundMethod === 'off') add('warn', X, r.n, 'Платено е от фонд „Ремонт“, но такъв фонд не е избран в лист „Сграда“.');
		if (issues.slice(before).some((i) => i.level === 'error') || !month || !cat || amount === undefined) continue;
		const period = text(r.get('За период')) || undefined;
		const docNo = text(r.get('Документ №')) || undefined;
		const remark = text(r.get('Бележка')) || undefined;
		const rec: Expense = {
			id: rowId('x', X, r.n, [month, nameKey(cat.name), amount, idKey(b), idKey(e), period, docNo, remark, by]),
			month,
			categoryId: cat.id,
			amount,
			scope,
			period,
			doc: docNo,
			note: remark,
			...(by === 'unpaid' ? { unpaid: true } : paidOn ? { paidOn } : {}),
			paid
		};
		repeated(X, r.n, [month, cat.id, amount, JSON.stringify(scope), rec.period, rec.doc, rec.note].join('|'), 'Този разход');
		planned.push({ sheet: X, row: r.n, op: { t: 'put', c: 'expenses', r: rec }, text: `Разход „${cat.name}“ за ${month}: ${formatEur(amount)} (от Excel)` });
	}

	// ── Плащания ──────────────────────────────────────────────
	const P = 'Плащания';
	const pays: Array<{ rec: Payment; n: number; u: Unit }> = [];
	const receipts = new Map<number, { rec: Payment; n: number }>();
	for (const r of table(P)) {
		const before = issues.length;
		const dc = r.get('Дата');
		const date = dc === null ? null : readDate(dc);
		if (!date) add('error', P, r.n, dc === null ? 'Липсва „Дата“.' : `„Дата“: не разбирам „${text(dc)}“. Пишете я като 05.12.2026.`);
		const u = unitOf(P, r);
		const amount = money(P, r.n, 'Сума (€)', r.get('Сума (€)'));
		if (r.get('Сума (€)') === null) add('error', P, r.n, 'Липсва „Сума (€)“.');
		const method = word(PAY_METHODS, P, r, 'Начин') ?? 'cash';
		const forFund = word(PURPOSE, P, r, 'За какво') === 'fund';
		if (forFund && (fundMethod === 'off' || collect !== 'separate')) add('error', P, r.n, '„За какво“ е фонд „Ремонт“, но в лист „Сграда“ фондът не е „Отделно“.');
		const forYear = whole(P, r, 'За година', 2000, 2100);
		const h = holder(P, r, 'Кой прибра парите');
		const receipt = whole(P, r, 'Разписка №', 1, 999_999) ?? 0;
		if (issues.slice(before).some((i) => i.level === 'error') || !date || !u || amount === undefined) continue;
		const rec: Payment = { id: rowId('p', P, r.n, [entrances.length > 1 ? idKey(entOf.get(u.id)!.building.name) + '/' + idKey(entOf.get(u.id)!.name) : '', idKey(u.number), date, amount, forFund, receipt]), unitId: u.id, date, amount, method, receipt, holder: h, forFund: forFund || undefined, forYear: forYear && forYear !== Number(date.slice(0, 4)) ? forYear : undefined, note: text(r.get('Бележка')) || undefined };
		if (receipt) {
			const first = receipts.get(receipt);
			if (first && (first.rec.date !== date || first.rec.holder !== h || first.rec.method !== method))
				add('error', P, r.n, `Разписка № ${receipt} вече е на ред ${first.n} с друга дата, начин или човек. Един номер е само за едно плащане.`);
			if (!first) receipts.set(receipt, { rec, n: r.n });
		}
		repeated(P, r.n, [u.id, date, amount, forFund].join('|'), `Плащането на ${low(label(u))}`);
		pays.push({ rec, n: r.n, u });
	}
	pays.sort((a, b) => a.rec.date.localeCompare(b.rec.date) || a.n - b.n);
	let next = Math.max(0, ...receipts.keys());
	const auto = pays.filter((p) => !p.rec.receipt);
	for (const p of auto) {
		p.rec.receipt = ++next;
		given.autoReceipt.add(p.rec.id);
	}
	if (auto.length) add('info', P, undefined, auto.length === 1 ? `1 плащане е без номер на разписка и получава № ${next}.` : `${auto.length} плащания са без номер на разписка. Получават номера от ${auto[0].rec.receipt} до ${next} по реда на датите.`);
	for (const { rec, n, u } of pays)
		planned.push({ sheet: P, row: n, op: { t: 'put', c: 'payments', r: rec }, text: `Плащане от ${low(label(u))}: ${formatEur(rec.amount)}, разписка № ${rec.receipt} (от Excel)` });

	// ── Освобождавания ────────────────────────────────────────
	const F = 'Освобождавания';
	for (const r of table(F)) {
		const u = unitOf(F, r);
		const limit = (col: string): string | null | undefined => {
			const c = r.get(col);
			if (c === null) return null;
			const m = readMonth(c);
			if (!m) add('error', F, r.n, `„${col}“: не разбирам „${text(c)}“. Пишете го като 2026-12.`);
			return m ?? undefined;
		};
		const from = limit('От месец');
		const to = limit('До месец');
		if (!u || from === undefined || to === undefined) continue;
		if (from && to && to < from) {
			add('error', F, r.n, '„До месец“ е преди „От месец“.');
			continue;
		}
		if (to && to < settings.startMonth) {
			add('info', F, r.n, `${label(u)}: освобождаването е изтекло преди първия месец и се пропуска.`);
			continue;
		}
		// Важи само за месеците си (RG-39).
		const during = (patch: Parameters<typeof changeUnit>[1]) => void Object.assign(u, changeUnit(u, patch, from ?? settings.startMonth, settings.startMonth, to ?? undefined));
		const keep = (x: { exempt?: { reason: string }; category?: string }) => {
			if (!given.during.has(u.id)) given.during.set(u.id, []);
			given.during.get(u.id)!.push({ from: from ?? settings.startMonth, to: to ?? undefined, ...x });
		};
		const what = text(r.get('От какво'));
		const reason = text(r.get('Причина'));
		if (!what || ['всичко', 'всички', 'всички вноски', 'всички категории'].includes(key(what))) {
			if (!reason) add('error', F, r.n, `${label(u)}: въведете причина за освобождаването.`);
			during({ exempt: { reason } });
			keep({ exempt: { reason } });
			continue;
		}
		for (const w of catByName(what) ? [what] : what.split(/[,;]/)) {
			const cat = catByName(w);
			if (!cat) add('error', F, r.n, `„От какво“: няма категория „${w.trim()}“. Изберете „Всичко“ или име от лист „Категории“.`);
			else {
				during(notPaying(cat.id));
				keep({ category: cat.id });
			}
		}
	}

	// ── Информация ────────────────────────────────────────────
	const info = table('Информация');
	if (info.length) add('info', 'Информация', undefined, `${info.length === 1 ? '1 ред остава' : `${info.length} реда остават`} само във файла. Domovapp още няма място за тях.`);
	for (const r of info) {
		if (COLUMNS.Информация.some((c) => /парол|password|\bпин\b|\bpin\b/i.test(text(r.get(c))))) add('warn', 'Информация', r.n, 'Тук изглежда има парола или ПИН. Изтрийте я от файла.');
	}

	// ── Идеални части, когато са нужни ────────────────────────
	const usesParts = fundMethod === 'idealParts' || planned.some((p) => p.op.t === 'put' && p.op.c === 'expenses' && categories.find((c) => c.id === (p.op as { r: Expense }).r.categoryId)?.method === 'idealParts');
	const partKinds = fundMethod === 'idealParts' ? fundKinds : undefined;
	const without = units.filter((u) => u.participates && !u.exempt && !u.idealPart && (!partKinds || partKinds.includes(u.kind)));
	if (usesParts && without.length) add('warn', U, undefined, `Без идеални части: ${list(without.map(label))}. Тези имоти няма да получат дял от разходите и фонда, които се делят по идеални части.`);

	// ── Операции ──────────────────────────────────────────────
	const setup: Array<{ op: Op; text: string; sheet: string; row?: number }> = [
		{ sheet: S, op: { t: 'init', settings }, text: `Създадена е етажната собственост „${name}“ от Excel файл` },
		...buildings.map((b) => ({ sheet: 'Входове', op: { t: 'put', c: 'buildings', r: b } as Op, text: `Сграда „${b.name}“` })),
		...entrances.map((e) => ({ sheet: 'Входове', op: { t: 'put', c: 'entrances', r: { id: e.id, buildingId: e.building.id, name: e.name } } as Op, text: cap(entranceName(e)) })),
		...categories.map((c) => ({ sheet: C, op: { t: 'put', c: 'categories', r: c } as Op, text: `Категория „${c.name}“` })),
		...units.map((u) => ({ sheet: U, op: { t: 'put', c: 'units', r: u } as Op, text: label(u) }))
	];
	let book: Book | null = null;
	const items: ImportResult['items'] = [];
	for (const x of [...setup, ...planned]) {
		const err = beforeStart(book, x.op) ?? check(book, x.op, today);
		if (err) {
			add('error', x.sheet, x.row, err);
			continue;
		}
		book = apply(book, x.op);
		items.push({ op: x.op, text: x.text });
	}
	if (book) for (const i of checks(book)) if (!i.missingParts) add('warn', X, undefined, i.text);

	const rank: Record<Level, number> = { error: 0, warn: 1, info: 2 };
	issues.sort((a, b) => rank[a.level] - rank[b.level]);
	const ok = !issues.some((i) => i.level === 'error');
	return { issues, items, book: units.length ? book : null, ok, given };
}

/** Имотът вече не плаща тази категория. */
export const notPaying = (category: string) => (v: UnitState): Partial<UnitState> => (v.excludedFrom?.includes(category) ? {} : { excludedFrom: [...(v.excludedFrom ?? []), category] });

export function list(names: string[]): string {
	return names.length > 12 ? `${names.slice(0, 12).join(', ')} и още ${names.length - 12}` : names.join(', ');
}
