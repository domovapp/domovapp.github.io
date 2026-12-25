/** Полетата на редовете в прегледа: какво се вижда, как се въвежда и каква поправка става от него. */
import type { Account } from '../../core/ledger.ts';
import { formatEur } from '../../core/money.ts';
import { monthLabel } from '../../core/months.ts';
import { entranceName, low, unitName } from '../../core/names.ts';
import { addRow, edit, editMany, rowKey, type Draft, type Row, type View } from '../../import/draft.ts';
import { idKey, key, KIND_WORD, KINDS, type SheetName } from '../../import/importer.ts';
import { t } from '../../texts/index.ts';
import { dateBg } from '../labels.ts';

export interface Field {
	label: string;
	type: 'text' | 'money' | 'int' | 'num' | 'month' | 'date' | 'select';
	value: string;
	/** Какво е пишело във файла, ако е поправено. */
	was?: string;
	options?: Array<[string, string]>;
	set: (v: string) => Draft;
}
export interface Group {
	title: string;
	fields: Field[];
	/** Ред, който може да се махне сам. */
	row?: Row;
	/** Друг човек от имота, който може да стане контактът. */
	main?: () => Draft;
}
export interface Line {
	row: Row;
	title: string;
	sub: string;
	amount: string;
	due: boolean;
	main: Field[];
	groups: Group[];
	find: string;
}

const L = t.review.label;
export type Tab = 'units' | 'bills' | 'pays';
export const TAB_SHEET = { units: 'Обекти', bills: 'Разходи', pays: 'Плащания' } as const;
export const tabOf = (sheet: string): Tab | null => (['Обекти', 'Хора', 'Начални салда', 'Освобождавания'].includes(sheet) ? 'units' : sheet === 'Разходи' ? 'bills' : sheet === 'Плащания' ? 'pays' : null);

/** Всичко за имотите, събрано веднъж за целия екран. */
export function context(v: View) {
	const by = (sheet: SheetName) => {
		const m = new Map<string, Row[]>();
		for (const r of v.rows[sheet]) {
			if (r.gone) continue;
			const u = v.unitOf(r);
			const k = u ? rowKey(u) : '';
			m.set(k, [...(m.get(k) ?? []), r]);
		}
		return m;
	};
	const entrances = v.rows.Входове.filter((r) => !r.gone);
	let building = '';
	const places = entrances.map((r) => ({ building: (building = r.get('Сграда') || building), entrance: r.get('Вход') }));
	const many = places.length > 1;
	const blocks = new Set(places.map((p) => idKey(p.building))).size > 1;
	const units = v.rows.Обекти.filter((r) => !r.gone);
	return { v, people: by('Хора'), opening: by('Начални салда'), free: by('Освобождавания'), places, many, blocks, units, categories: v.rows.Категории.filter((r) => !r.gone).map((r) => r.get('Категория')).filter(Boolean) };
}
export type Context = ReturnType<typeof context>;

export function unitTitle(c: Pick<Context, 'many' | 'blocks'>, r: Row, full = true): string {
	const name = unitName({ kind: KINDS.get(key(r.get('Вид'))) ?? 'apartment', number: r.get('Имот №') || '?' });
	const place = [c.blocks && r.get('Сграда'), c.many && r.get('Вход') && entranceName({ name: r.get('Вход') })].filter(Boolean).join(', ');
	return full && place ? `${name}, ${place}` : name;
}
/** Имотът, както се пише в списък в една клетка: „7“, „А/7“ или „Блок 2/А/7“. */
export const refOf = (c: Pick<Context, 'many' | 'blocks'>, u: Row) => [c.blocks && u.get('Сграда'), c.many && u.get('Вход'), u.get('Имот №')].filter(Boolean).join('/');
const YES: Array<[string, string]> = [['', 'Да'], ['Не', 'Не']];
const HOLDER: Array<[string, string]> = [['', 'Домоуправител'], ['Касиер', 'Касиер']];
/** Списък за избор; стойност, която не е в него, остава видима, за да се види грешката. */
const choice = (options: Array<[string, string]>, value: string): Array<[string, string]> => (value && !options.some(([v]) => v === value) ? [...options, [value, `„${value}“`]] : options);

export function fieldsFor(c: Context) {
	const { v } = c;
	const at = (label: string, type: Field['type'], r: Row, col: string, options?: Array<[string, string]>, usual = ''): Field => {
		const raw = r.get(col);
		// „Да“, „В брой“ и подобни са същото като празно.
		const value = usual && key(raw) === key(usual) ? '' : raw;
		return { label, type, value, was: r.was.get(col), options: options && choice(options, value), set: (x) => edit(v, r, col, x) };
	};
	/** Поле от свързан лист: ако редът го няма, поправката го създава. */
	const linked = (label: string, type: Field['type'], r: Row | undefined, sheet: SheetName, unit: Row, col: string): Field =>
		r ? at(label, type, r, col) : { label, type, value: '', set: (x) => (x ? addRow(v, sheet, { ...ref(unit), [col]: x }).draft : v.draft) };
	const ref = (u: Row) => ({ Сграда: u.get('Сграда'), Вход: u.get('Вход'), 'Имот №': u.get('Имот №') });
	const place = (r: Row, blank?: string): Field => {
		const value = r.get('Вход') || r.get('Сграда') ? `${r.get('Сграда')}|${r.get('Вход')}` : '';
		const options: Array<[string, string]> = c.places.map((p) => [`${p.building}|${p.entrance}`, `${c.blocks ? `${p.building}, ` : ''}${entranceName({ name: p.entrance })}`]);
		// „А“ без сграда е същото като „Блок 1|А“, ако входът е един.
		const same = c.places.filter((p) => (!r.get('Вход') || idKey(p.entrance) === idKey(r.get('Вход'))) && (!r.get('Сграда') || idKey(p.building) === idKey(r.get('Сграда'))));
		const now = value && same.length === 1 && r.get('Вход') ? `${same[0].building}|${same[0].entrance}` : value;
		if (blank !== undefined) options.unshift(['', blank]);
		if (c.blocks && blank !== undefined) for (const b of new Set(c.places.map((p) => p.building))) options.push([`${b}|`, b]);
		return {
			label: blank === undefined ? L.entrance : L.whose, type: 'select', value: now, was: r.was.get('Вход') ?? r.was.get('Сграда'), options: now && !options.some(([x]) => x === now) ? [...options, [now, `„${now.replace('|', ' ').trim()}“`]] : options,
			set: (x) => {
				const [b = '', e = ''] = x.split('|');
				const d = edit(v, r, 'Вход', e);
				return b === r.get('Сграда') ? d : edit({ ...v, draft: d }, r, 'Сграда', b);
			}
		};
	};
	const unit = (r: Row, col = 'Имот №'): Field => {
		const now = col === 'Имот №' ? v.unitOf(r) : v.unitOf({ ...r, get: (k) => (k === 'Имот №' ? r.get(col) : '') });
		const raw = [col === 'Имот №' && r.get('Вход'), r.get(col)].filter(Boolean).join('/');
		const options: Array<[string, string]> = c.units.map((u) => [rowKey(u), unitTitle(c, u)]);
		return {
			label: col === 'Имот №' ? L.unit : L.neighbour, type: 'select', value: now ? rowKey(now) : raw, was: r.was.get(col), options: [['', t.review.blank.none], ...options, ...(!now && raw ? [[raw, `„${raw}“`] as [string, string]] : [])],
			set: (x) => {
				const u = c.units.find((y) => rowKey(y) === x);
				if (col !== 'Имот №') return edit(v, r, col, u ? (c.many ? `${u.get('Вход')}/${u.get('Имот №')}` : u.get('Имот №')) : '');
				return u ? editMany(v, Object.entries(ref(u)).map(([k, y]) => [r, k, y])) : edit(v, r, col, '');
			}
		};
	};
	const free = (r: Row): Group => ({ title: t.review.free, row: r, fields: [at(L.what, 'select', r, 'От какво', [['Всичко', 'Всичко'], ...c.categories.map((x): [string, string] => [x, x])]), at(L.why, 'text', r, 'Причина'), at(L.from, 'month', r, 'От месец'), at(L.to, 'month', r, 'До месец')] });
	const newFree = (u: Row) => addRow(v, 'Освобождавания', { ...ref(u), 'От какво': 'Всичко' }).draft;

	function unitLine(r: Row, a?: Account): Line {
		const k = rowKey(r);
		const people = c.people.get(k) ?? [];
		const first = people.find((p) => key(p.get('Основен контакт')) === key('Да')) ?? people[0];
		const o = c.opening.get(k)?.[0];
		const money = (label: string, col: string, other: string): Field => {
			const f = linked(label, 'money', o, 'Начални салда', r, col);
			// Един имот или дължи, или е платил напред: новото измества другото.
			return o ? { ...f, set: (x) => (x && o.get(other) ? editMany(v, [[o, col, x], [o, other, '']]) : f.set(x)) } : f;
		};
		const person = (p: Row | undefined, cols: Array<[string, string]>) => cols.map(([label, col]) => linked(label, 'text', p, 'Хора', r, col));
		const others = people.filter((p) => p !== first);
		return {
			row: r,
			title: unitTitle(c, r),
			sub: [first?.get('Име'), r.get('Етаж') && t.look.floor(Number(r.get('Етаж')))].filter(Boolean).join(' · '),
			amount: a ? formatEur(a.balance, { sign: true }) : '',
			due: !!a && a.balance < 0,
			main: [
				...(c.many ? [place(r)] : []),
				at(L.no, 'text', r, 'Имот №'),
				at(L.kind, 'select', r, 'Вид', Object.values(KIND_WORD).map((w) => [w === KIND_WORD.apartment ? '' : w, w]), KIND_WORD.apartment),
				at(L.floor, 'int', r, 'Етаж'),
				at(L.people, 'int', r, 'Живущи'),
				...person(first, [[L.name, 'Име']]),
				money(L.owes, 'Дължи (€)', 'Платено напред (€)'),
				money(L.ahead, 'Платено напред (€)', 'Дължи (€)')
			],
			groups: [
				{ title: '', fields: [...person(first, [[L.phone, 'Телефон'], [L.mail, 'Имейл']]), at(L.parts, 'num', r, 'Ид. части (%)'), at(L.area, 'num', r, 'Площ (м²)'), at(L.kids, 'int', r, 'Деца под 6 г.'), at(L.pets, 'int', r, 'Животни'), at(L.status, 'select', r, 'Статус', [['', t.review.blank.status], ['Обитаван', 'Обитаван'], ['Необитаван', 'Необитаван'], ['Не се знае', 'Не се знае']]), at(L.takes, 'select', r, 'Участва в общите разходи', YES, 'Да'), at(L.owner, 'text', r, 'Общ собственик с имот')] },
				...(c.free.get(k) ?? []).map(free),
				...others.map((p): Group => ({ title: [p.get('Име'), p.get('Роля')].filter(Boolean).join(', ') || t.review.contact, row: p, fields: [], main: () => editMany(v, [...people.filter((x) => x.get('Основен контакт')).map((x): [Row, string, string] => [x, 'Основен контакт', 'Не']), [p, 'Основен контакт', 'Да']]) }))
			],
			find: [unitTitle(c, r), ...people.map((p) => `${p.get('Име')} ${p.get('Телефон')} ${p.get('Имейл')}`)].join(' ')
		};
	}
	const euro = (s: string) => (/^-?\d+,\d\d$/.test(s) ? `${s} €` : s);
	const label = (iso: string) => (/^\d{4}-\d{2}$/.test(iso) ? monthLabel(iso) : iso);
	function billLine(r: Row): Line {
		const by = r.get('Кой плати');
		return {
			row: r,
			title: r.get('Категория') || '?',
			sub: [label(r.get('Месец')), r.get('Бележка')].filter(Boolean).join(' · '),
			amount: euro(r.get('Сума (€)')),
			due: false,
			main: [at(L.month, 'month', r, 'Месец'), at(L.category, 'select', r, 'Категория', c.categories.map((x) => [x, x])), at(L.amount, 'money', r, 'Сума (€)'), at(L.note, 'text', r, 'Бележка'), at(L.by, 'select', r, 'Кой плати', [['', 'Касата'], ['Фонд „Ремонт“', 'Фонд „Ремонт“'], ['Съсед', 'Съсед'], ['Още не е платена', 'Още не е платена']], 'Касата')],
			groups: [{ title: '', fields: [at(L.paidOn, 'date', r, 'Платена на'), ...(key(by) === key('Съсед') || r.get('Имот на съседа') ? [unit(r, 'Имот на съседа')] : []), ...(c.many ? [place(r, t.review.blank.scope)] : []), at(L.holder, 'select', r, 'При кого са парите', HOLDER, 'Домоуправител'), at(L.period, 'text', r, 'За период'), at(L.doc, 'text', r, 'Документ №')] }],
			find: ['Категория', 'Бележка', 'Документ №', 'За период', 'Сума (€)'].map((x) => r.get(x)).join(' ') + ` ${label(r.get('Месец'))}`
		};
	}
	function payLine(r: Row): Line {
		const u = v.unitOf(r);
		const date = r.get('Дата');
		const who = u ? (c.people.get(rowKey(u)) ?? [])[0]?.get('Име') : '';
		return {
			row: r,
			title: u ? unitTitle(c, u) : `„${r.get('Имот №')}“`,
			sub: [/^\d{4}-\d{2}-\d{2}$/.test(date) ? dateBg(date) : date, who, r.get('Бележка')].filter(Boolean).join(' · '),
			amount: euro(r.get('Сума (€)')),
			due: false,
			main: [at(L.date, 'date', r, 'Дата'), unit(r), at(L.amount, 'money', r, 'Сума (€)'), at(L.how, 'select', r, 'Начин', [['', 'В брой'], ['По банка', 'По банка']], 'В брой'), at(L.note, 'text', r, 'Бележка')],
			groups: [{ title: '', fields: [at(L.purpose, 'select', r, 'За какво', [['', 'Поддръжка'], ['Фонд „Ремонт“', 'Фонд „Ремонт“']], 'Поддръжка'), at(L.year, 'int', r, 'За година'), at(L.holder, 'select', r, 'Кой прибра парите', HOLDER, 'Домоуправител'), at(L.receipt, 'int', r, 'Разписка №')] }],
			find: [u ? unitTitle(c, u) : '', who, r.get('Имот №'), r.get('Бележка'), r.get('Сума (€)'), /^\d{4}-/.test(date) ? dateBg(date) : date].join(' ')
		};
	}
	/** Човек, салдо или освобождаване за имот, който го няма. */
	const orphanLine = (r: Row): Line => ({ row: r, title: t.review.orphan[r.sheet] ?? r.sheet, sub: [r.get('Имот №'), r.get('Име'), r.get('Дължи (€)') || r.get('Платено напред (€)'), r.get('Причина')].filter(Boolean).join(' · '), amount: '', due: false, main: [unit(r)], groups: [], find: '' });
	return { unitLine, billLine, payLine, orphanLine, newFree };
}

/** С какво започва нов ред, за да остане за попълване възможно най-малко. */
export function newRow(c: Context, tab: Tab, today: string): Record<string, string> {
	const last = c.v.rows[TAB_SHEET[tab]].filter((r) => !r.gone).at(-1);
	if (tab === 'units') return { Сграда: last?.get('Сграда') ?? c.places[0]?.building ?? '', Вход: last?.get('Вход') ?? c.places[0]?.entrance ?? '', 'Имот №': '', Вид: KIND_WORD.apartment, Етаж: last?.get('Етаж') ?? '1' };
	if (tab === 'bills') return { Месец: last?.get('Месец') || today.slice(0, 7), Категория: last?.get('Категория') || c.categories[0] || '' };
	return { Дата: last?.get('Дата') || today };
}

/** Къде е редът, с думи: „Ап. 7“, „Ток, март 2026, 12,00 €“. */
export function rowName(c: Context, r: Row): string {
	if (r.sheet === 'Обекти') return unitTitle(c, r);
	const { billLine, payLine } = fieldsFor(c);
	if (r.sheet === 'Разходи') return [r.get('Категория'), /^\d{4}-\d{2}$/.test(r.get('Месец')) ? monthLabel(r.get('Месец')) : r.get('Месец'), billLine(r).amount].filter(Boolean).join(', ');
	if (r.sheet === 'Плащания') return [payLine(r).title, payLine(r).sub.split(' · ')[0], payLine(r).amount].filter(Boolean).join(', ');
	if (r.sheet === 'Сграда') return r.get('Поле');
	if (r.sheet === 'Категории') return `„${r.get('Категория')}“`;
	return `${t.review.orphan[r.sheet] ?? r.sheet} ${low(r.get('Имот №') || r.get('Вход'))}`;
}
/** Бележките на четеца говорят за листове от Excel, а тук човекът поправя на място. */
export const say = (s: string) =>
	s
		.replace(/ в лист „Обекти“/, ' сред имотите')
		.replace(/ в лист „Входове“/, ' сред входовете')
		.replace(/ в лист „Категории“/, ' сред категориите')
		.replace(/в лист „Сграда“/, 'в настройките')
		.replace('изтрийте единия ред', 'махнете единия')
		.replace('Изберете стойност от списъка.', 'Изберете от списъка.')
		.replace(/ или име от лист „Категории“/, ' или категория');
