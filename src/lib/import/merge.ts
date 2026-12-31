/**
 * Внасяне във вече създадена сграда (RG-104). Файлът допълва и сменя само това, което пише в него:
 * празна клетка не изтрива нищо, а имотите, категориите и записите се познават по номер и съдържание.
 * Нищо не се записва тук; всяка операция минава през check(), както при ръчно въвеждане.
 */
import { checks } from '../core/ledger.ts';
import { formatEur } from '../core/money.ts';
import { monthLabel } from '../core/months.ts';
import { cap, entranceName, low, unitName } from '../core/names.ts';
import { apply, beforeStart, check, holdersOf, nextReceipt, type Op } from '../core/ops.ts';
import { DEFAULT_CATEGORIES } from '../core/setup.ts';
import { changeUnit, firstOpenMonth, SHARES_DEFAULT, type UnitState } from '../core/timeline.ts';
import type { Book, Category, Expense, Payment, Scope, Settings, Unit } from '../core/types.ts';
import { contentId, idKey, KIND_WORD, list, nameKey, notPaying, type ImportResult, type Issue, type Level } from './importer.ts';

/** Какво се сменя, с думи: „етаж: 1 → 2“. */
export interface Change {
	what: string;
	from: string;
	to: string;
}
/**
 * new: няма го в сградата; changed: файлът или поправката го сменя; same: остава, както е в сградата.
 * same с changes: дошъл е от този файл, но после е поправян и вече се различава. Остава поправеното.
 */
export interface RowState {
	state: 'new' | 'changed' | 'same';
	changes: Change[];
}

export interface Merge {
	issues: Issue[];
	items: ImportResult['items'];
	/** Сградата, каквато би станала. */
	book: Book;
	ok: boolean;
	/** fixed: вече внесени сметки и плащания, поправени в прегледа. */
	count: { added: number; changed: number; expenses: number; payments: number; known: number; fixed: number };
	/** Какво става с всеки запис от файла, по неговия номер. */
	rows: Map<string, RowState>;
	/** Какво се сменя в настройките. */
	settings: Change[];
	/** Кой имот от файла кой е в сградата. */
	unitIds: Map<string, string>;
	/** Колко реда се различават от вече внесеното и остават, както са в сградата. */
	differ: number;
}

/** В сградата още няма пари и сметки: файлът може да зададе и началото, и правилата. */
export const isFresh = (b: Book): boolean => ![b.expenses, b.payments, b.incomes, b.transfers, b.closures, b.ownerChanges, b.movements].some((l) => l.length);

const flat = (x: unknown): string => JSON.stringify(x, (_, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([, y]) => y !== undefined).sort(([a], [b]) => a.localeCompare(b))) : v)) ?? '';
const same = (a: unknown, b: unknown) => flat(a) === flat(b);

const FIELD: Partial<Record<keyof Unit, string>> = { number: 'номер', kind: 'вид', floor: 'етаж', areaM2: 'площ', idealPart: 'идеални части', residents: 'живущи', kidsUnder6: 'деца под 6 г.', pets: 'животни', occupancy: 'статус', participates: 'участие в разходите', exempt: 'освобождаване', excludedFrom: 'категории, които не плаща', owner: 'общ собственик', opening: 'пренесено', contact: 'контакт', past: '' };
/** Това, което може да важи „от месец“: ако имотът има такива промени, файлът не ги презаписва. */
const STATE = ['residents', 'kidsUnder6', 'pets', 'occupancy', 'participates'] as const;

const OCCUPANCY = { occupied: 'обитаван', empty: 'необитаван', unknown: 'не се знае' };
const num = (n?: number) => (n === undefined ? 'няма' : String(n).replace('.', ','));
function unitWords(k: keyof Unit, u: Unit, categories: Map<string, string>): string {
	if (k === 'kind') return low(KIND_WORD[u.kind]);
	if (k === 'occupancy') return OCCUPANCY[u.occupancy];
	if (k === 'participates') return u.participates ? 'да' : 'не';
	if (k === 'exempt') return u.exempt ? u.exempt.reason || 'да' : 'не';
	if (k === 'excludedFrom') return u.excludedFrom?.map((c) => categories.get(c) ?? '').filter(Boolean).join(', ') || 'няма';
	if (k === 'owner') return u.owner ? 'свързан' : 'няма';
	if (k === 'opening') return formatEur(u.opening, { sign: true });
	if (k === 'contact') return [u.contact?.name, u.contact?.phone, u.contact?.email].filter(Boolean).join(', ') || 'няма';
	return num(u[k] as number | undefined);
}
const FUNDS = { off: 'без фонд', fixed: 'фиксирана сума на имот', idealParts: 'обща сума по идеални части', legalMin: 'законовият минимум' };
const KEEP = { others: 'от останалите', cash: 'от касата' };
/** Настройките, които файлът може да смени, с думи. */
const SETTING: Partial<Record<keyof Settings, [string, (s: Settings) => string]>> = {
	startMonth: ['Начало', (s) => monthLabel(s.startMonth)],
	openingCash: ['Пари в касата в началото', (s) => formatEur(s.openingCash)],
	fund: ['Фонд „Ремонт“', (s) => `${FUNDS[s.fund.method]}${s.fund.floor ? ', не под законовия минимум' : ''}${s.fund.amount ? `, ${formatEur(s.fund.amount)}` : ''}${s.fund.opening ? `, събрани ${formatEur(s.fund.opening)}` : ''}`],
	holders: ['У кого са парите', (s) => (s.holders?.length ? s.holders.map((h) => h.name).join(', ') : 'домоуправителя')],
	annual: ['Годишна вноска', (s) => (s.annual ? `${formatEur(s.annual.occupied)} и ${formatEur(s.annual.empty)}` : 'няма')],
	onSale: ['При продажба сметката', (s) => (s.onSale === 'reset' ? 'се нулира' : 'остава към имота')],
	shares: ['Дял на освободен имот и на етаж, който не плаща', (s) => `${KEEP[s.shares?.exempt ?? 'others']}, ${KEEP[s.shares?.excluded ?? 'others']}`],
	address: ['Адрес', (s) => s.address ?? 'няма']
};

/**
 * touched: номерата на записите, поправени на ръка в прегледа или взети нарочно от файла. Само те сменят вече внесен от същия файл
 * запис; второ внасяне никога не връща само нещо, поправено в прегледа или в програмата (RG-119).
 */
export function mergeBook(old: Book, file: ImportResult, today: string, touched: ReadonlySet<string> = new Set()): Merge {
	const issues: Issue[] = file.issues.filter((i) => !/номер на разписка/.test(i.text));
	const add = (level: Level, sheet: string, text: string) => void issues.push({ level, sheet, text });
	const count = { added: 0, changed: 0, expenses: 0, payments: 0, known: 0, fixed: 0 };
	const rows: Merge['rows'] = new Map();
	const src = file.book;
	if (!src) return { issues, items: [], book: old, ok: false, count, rows, settings: [], differ: 0, unitIds: new Map() };
	const { given } = file;
	const fresh = isFresh(old);
	const todo: Array<{ op: Op; text: string; sheet: string }> = [];

	// ── Настройки ─────────────────────────────────────────────
	const S = 'Сграда';
	const st = src.settings;
	const now = old.settings;
	const has = (...f: string[]) => f.some((x) => given.fields.has(x));
	const patch: Partial<Settings> = {};
	const CASH = 'Пари в касата в началото';
	if (fresh) {
		if (has('Първи месец')) patch.startMonth = st.startMonth;
		if (has(CASH)) patch.openingCash = st.openingCash;
		if (st.holders && !now.holders?.length) Object.assign(patch, { holders: st.holders, openingHolder: st.openingHolder });
		if (has('Фонд „Ремонт“')) patch.fund = st.fund;
		if (st.annual) patch.annual = st.annual;
		if (has('При продажба на имот сметката')) patch.onSale = st.onSale;
		const [exempt, excluded] = [has('Делът на освободен имот'), has('Делът на етаж, който не плаща категория')];
		if (exempt || excluded) patch.shares = { ...(now.shares ?? SHARES_DEFAULT), ...(exempt ? { exempt: st.shares!.exempt } : {}), ...(excluded ? { excluded: st.shares!.excluded } : {}) };
		if (!now.address && st.address) patch.address = st.address;
	} else if (st.startMonth < now.startMonth && !old.closures.length) {
		patch.startMonth = st.startMonth;
		if (has(CASH)) patch.openingCash = st.openingCash;
		add('warn', S, `Началото се мести от ${monthLabel(now.startMonth)} на ${monthLabel(st.startMonth)}${has(CASH) ? `, а парите в касата в началото стават ${formatEur(st.openingCash)}` : ''}.`);
	} else {
		add('info', S, 'В сградата вече има сметки, затова настройките и начинът на делене остават, както са.');
		if (has(CASH) && st.openingCash !== now.openingCash) add('warn', S, `Парите в касата в началото са ${formatEur(now.openingCash)}, а във файла са ${formatEur(st.openingCash)}. Остават ${formatEur(now.openingCash)}; сменят се от „Настройки“.`);
	}
	for (const k of Object.keys(patch) as Array<keyof Settings>) if (same(patch[k], now[k])) delete patch[k];
	if (Object.keys(patch).length) todo.push({ sheet: S, op: { t: 'settings', settings: patch }, text: `Настройки от Excel${patch.startMonth ? `: начало ${monthLabel(patch.startMonth)}` : ''}${patch.openingCash !== undefined ? `, в касата ${formatEur(patch.openingCash)}` : ''}` });
	const settings: Change[] = (Object.keys(patch) as Array<keyof Settings>).flatMap((k) => {
		const x = SETTING[k];
		return x ? [{ what: x[0], from: x[1](now), to: x[1]({ ...now, ...patch }) }] : [];
	});
	const start = patch.startMonth ?? now.startMonth;
	const holders = new Set(holdersOf({ ...now, ...patch }).map((h) => h.id));
	const holder = (id?: string) => (id && holders.has(id) ? id : undefined);

	// ── Сгради и входове ──────────────────────────────────────
	const bMap = new Map<string, string>();
	for (const b of src.buildings) {
		const hit = old.buildings.find((x) => idKey(x.name) === idKey(b.name)) ?? old.buildings.find((x) => x.id === b.id) ?? (src.buildings.length === 1 && old.buildings.length === 1 ? old.buildings[0] : undefined);
		bMap.set(b.id, hit?.id ?? b.id);
		if (!hit) todo.push({ sheet: 'Входове', op: { t: 'put', c: 'buildings', r: b }, text: `Сграда „${b.name}“` });
	}
	const eMap = new Map<string, string>();
	for (const e of src.entrances) {
		const near = old.entrances.filter((x) => x.buildingId === bMap.get(e.buildingId));
		const alone = src.entrances.filter((x) => x.buildingId === e.buildingId).length === 1 && near.length === 1;
		const hit = near.find((x) => idKey(x.name) === idKey(e.name)) ?? near.find((x) => x.id === e.id) ?? (alone ? near[0] : undefined);
		eMap.set(e.id, hit?.id ?? e.id);
		if (!hit) todo.push({ sheet: 'Входове', op: { t: 'put', c: 'entrances', r: { ...e, buildingId: bMap.get(e.buildingId)! } }, text: `Нов ${low(cap(entranceName(e)))}` });
	}

	// ── Категории: първо кои са същите, защото имотите сочат към тях ──
	const C = 'Категории';
	const cMap = new Map<string, string>();
	const uMap = new Map<string, string>();
	const cats: typeof todo = [];
	for (const c of src.categories) cMap.set(c.id, (old.categories.find((x) => nameKey(x.name) === nameKey(c.name)) ?? old.categories.find((x) => x.id === c.id))?.id ?? c.id);

	// ── Имоти ─────────────────────────────────────────────────
	const U = 'Обекти';
	const byNumber = new Map(src.units.map((u) => [u.id, old.units.find((x) => x.entranceId === eMap.get(u.entranceId) && idKey(x.number) === idKey(u.number))]));
	const claimed = new Set([...byNumber.values()].map((x) => x?.id));
	/** По номер, а ако номерът е поправен — по самия запис. */
	const find = (u: Unit) => byNumber.get(u.id) ?? old.units.find((x) => x.id === u.id && !claimed.has(x.id));
	for (const u of src.units) uMap.set(u.id, find(u)?.id ?? u.id);
	/** Собственикът от файла е този, който имотите вече имат. */
	const wMap = new Map<string, string>();
	for (const u of src.units) if (u.owner && find(u)?.owner && !wMap.has(u.owner)) wMap.set(u.owner, find(u)!.owner!);
	const owner = (w?: string) => (w ? (wMap.get(w) ?? w) : undefined);
	const from = [start, old.closures.length ? firstOpenMonth(old) : start].sort()[1];
	const state = <T extends Partial<UnitState>>(v: T): T => (v.excludedFrom ? { ...v, excludedFrom: v.excludedFrom.map((c) => cMap.get(c) ?? c) } : v);
	const byMonths: string[] = [];
	/** Дошли са от този файл, но после са поправяни в прегледа или в програмата. */
	let differ = 0;
	const nameOf = new Map([...old.categories, ...src.categories].map((c) => [c.id, c.name]));
	for (const u of src.units) {
		const was = find(u);
		if (!was) {
			count.added++;
			rows.set(u.id, { state: 'new', changes: [] });
			const r: Unit = { ...state(u), entranceId: eMap.get(u.entranceId)!, owner: owner(u.owner), past: u.past?.map((p) => ({ ...p, was: state(p.was) })) };
			todo.push({ sheet: U, op: { t: 'put', c: 'units', r }, text: `Нов имот: ${low(unitName(r))}` });
			continue;
		}
		const set = given.units.get(u.id) ?? new Set<keyof Unit>();
		let next: Unit = { ...was, ...(touched.has(u.id) ? { number: u.number } : {}) };
		for (const k of ['kind', 'floor', 'areaM2', 'idealPart'] as const) if (set.has(k)) Object.assign(next, { [k]: u[k] });
		const wanted = Object.fromEntries(STATE.filter((k) => set.has(k) && was[k] !== u[k]).map((k) => [k, u[k]]));
		if (Object.keys(wanted).length) {
			if (was.past?.length) byMonths.push(unitName(was));
			else next = changeUnit(next, wanted, from, start);
		}
		for (const d of given.during.get(u.id) ?? []) next = changeUnit(next, d.exempt ? { exempt: d.exempt } : notPaying(cMap.get(d.category!) ?? d.category!), d.from > from ? d.from : from, start, d.to);
		if (set.has('owner')) next.owner = owner(u.owner);
		if (set.has('contact')) next.contact = { ...was.contact, ...Object.fromEntries(Object.entries(u.contact ?? {}).filter(([, v]) => v)) };
		if (set.has('opening') && u.opening !== was.opening) {
			if (old.closures.length) add('warn', 'Начални салда', `${unitName(was)}: пренесеното остава ${formatEur(was.opening, { sign: true })}, защото има приключен месец. Във файла е ${formatEur(u.opening, { sign: true })}.`);
			else next.opening = u.opening;
		}
		if (same(next, was)) {
			rows.set(u.id, { state: 'same', changes: [] });
			continue;
		}
		const what = (Object.keys(FIELD) as Array<keyof Unit>).filter((k) => FIELD[k] && !same(next[k], was[k]));
		const changes = what.map((k) => ({ what: FIELD[k]!, from: unitWords(k, was, nameOf), to: unitWords(k, next, nameOf) }));
		if (was.id === u.id && !touched.has(u.id)) {
			differ++;
			rows.set(u.id, { state: 'same', changes });
			continue;
		}
		count.changed++;
		rows.set(u.id, { state: 'changed', changes });
		todo.push({ sheet: U, op: { t: 'put', c: 'units', r: next }, text: `${unitName(was)}, от Excel: ${what.map((k) => FIELD[k]).join(', ') || 'промени по месеци'}` });
	}
	if (byMonths.length) add('warn', U, `Живущите и статусът вече са променяни по месеци и остават, както са: ${list(byMonths)}.`);
	const inFile = new Set(uMap.values());
	const missing = old.units.filter((u) => !inFile.has(u.id));
	if (missing.length) add('warn', U, `Има ги в сградата, но не и във файла, и остават без промяна: ${list(missing.map((u) => unitName(u)))}.`);

	const rule = (c: Category): Category => ({ ...c, onlyUnits: c.onlyUnits?.map((x) => uMap.get(x) ?? x) });
	const kept: string[] = [];
	for (const c of src.categories) {
		const was = old.categories.find((x) => x.id === cMap.get(c.id));
		if (!was) cats.push({ sheet: C, op: { t: 'put', c: 'categories', r: rule(c) }, text: `Категория „${c.name}“` });
		else {
			const next: Category = { ...rule(c), id: was.id, name: was.name, group: was.group };
			if (same(next, was)) continue;
			if (fresh) cats.push({ sheet: C, op: { t: 'put', c: 'categories', r: next }, text: `Категория „${was.name}“: начинът на делене е от Excel` });
			else kept.push(`„${was.name}“`);
		}
	}
	if (kept.length) add('warn', C, `Начинът на делене във файла е друг, но остава този от сградата: ${list(kept)}. Сменя се от „Сметки“, „Категориите и правилата“.`);
	if (fresh) {
		// Обичайните категории от създаването, които файлът няма: още нищо не е записано в тях.
		const usual = new Set(DEFAULT_CATEGORIES.map((c) => nameKey(c.name)));
		const used = new Set(cMap.values());
		for (const c of old.categories) if (!used.has(c.id) && usual.has(nameKey(c.name)) && !old.units.some((u) => u.excludedFrom?.includes(c.id))) cats.push({ sheet: C, op: { t: 'del', c: 'categories', id: c.id }, text: `Махната категория „${c.name}“: няма я във файла` });
	}
	todo.push(...cats);

	// ── Разходи ───────────────────────────────────────────────
	const X = 'Разходи';
	// Файл само за един вход или сграда не бива да раздели сметките между всички.
	const wide: Scope =
		src.entrances.length === 1 && old.entrances.length > 1
			? { level: 'entrance', id: eMap.get(src.entrances[0].id)! }
			: src.buildings.length === 1 && old.buildings.length > 1
				? { level: 'building', id: bMap.get(src.buildings[0].id)! }
				: { level: 'all' };
	const scope = (s: Scope): Scope => (s.level === 'all' ? wide : { level: s.level, id: (s.level === 'building' ? bMap : eMap).get(s.id) ?? s.id });
	/** Познава записите по номер, а въведените на ръка — по съдържание. Всеки се брои веднъж. */
	function matcher<T extends { id: string }>(all: T[], mark: (x: T) => unknown) {
		const free = new Map(all.map((x) => [x.id, x]));
		return {
			take(x: T): T | undefined {
				const hit = free.get(x.id) ?? [...free.values()].find((y) => same(mark(y), mark(x)));
				if (hit) free.delete(hit.id);
				return hit;
			},
			free
		};
	}
	const bill = (x: Expense) => [x.month, x.categoryId, x.amount, x.scope, x.period, x.doc, x.note];
	const spent = matcher(old.expenses, bill);
	const news: Expense[] = [];
	for (const x of src.expenses) {
		const paid = x.paid.from === 'unit' ? x.paid : { ...x.paid, holder: holder(x.paid.holder), ...(x.paid.from === 'cash' && x.paid.refundTo ? { refundTo: uMap.get(x.paid.refundTo) } : {}) };
		const r = { ...x, categoryId: cMap.get(x.categoryId)!, scope: scope(x.scope), paid } as Expense;
		const hit = spent.take(r);
		if (!hit) {
			rows.set(x.id, { state: 'new', changes: [] });
			news.push(r);
			continue;
		}
		const words = (e: Expense): Array<[string, string]> => [['месец', monthLabel(e.month)], ['категория', nameOf.get(e.categoryId) ?? ''], ['сума', formatEur(e.amount)], ['период', e.period || 'няма'], ['документ', e.doc || 'няма'], ['бележка', e.note || 'няма'], ['платена', e.unpaid ? 'не' : (e.paidOn ?? 'да')], ['обхват', flat(e.scope)], ['кой плати', flat(e.paid)]];
		const [was, now] = [words(hit), words(r)];
		const changes = was.flatMap(([what, from], i) => (from === now[i][1] ? [] : [/обхват|кой/.test(what) ? { what, from: '', to: 'сменено' } : { what, from, to: now[i][1] }]));
		if (touched.has(x.id) && changes.length) {
			count.fixed++;
			rows.set(x.id, { state: 'changed', changes });
			todo.push({ sheet: X, op: { t: 'put', c: 'expenses', r: { ...hit, ...r, id: hit.id, unpaid: r.unpaid, paidOn: r.paidOn } }, text: `Поправен разход „${nameOf.get(r.categoryId)}“ за ${r.month}: ${formatEur(r.amount)} (при внасяне)` });
			continue;
		}
		if (changes.length) differ++;
		rows.set(x.id, { state: 'same', changes });
		count.known++;
	}
	for (const r of news) {
		count.expenses++;
		const twin = [...spent.free.values()].find((y) => y.month === r.month && y.categoryId === r.categoryId && same(y.scope, r.scope) && (y.note ?? '') === (r.note ?? ''));
		if (twin) add('warn', X, `„${nameOf.get(r.categoryId)}“ за ${monthLabel(r.month)} вече я има с ${formatEur(twin.amount)}, а във файла е ${formatEur(r.amount)}. Ще станат две сметки. Ако е поправка, след внасянето изтрийте старата.`);
		todo.push({ sheet: X, op: { t: 'put', c: 'expenses', r }, text: `Разход „${nameOf.get(r.categoryId)}“ за ${r.month}: ${formatEur(r.amount)} (от Excel)` });
	}

	// ── Плащания ──────────────────────────────────────────────
	const P = 'Плащания';
	const slip = (p: Payment) => [p.unitId, p.date, p.amount, !!p.forFund];
	const paid = matcher(old.payments, slip);
	let receipt = nextReceipt(old);
	for (const p of src.payments) if (!given.autoReceipt.has(p.id)) receipt = Math.max(receipt, p.receipt + 1);
	const taken = new Set(old.payments.map((p) => p.receipt));
	const moved = new Map<number, number>();
	const units = new Map([...old.units, ...src.units].map((u) => [u.id, u]));
	const gap = (was: Payment, now: Payment): Change[] => {
		const words = (p: Payment): Array<[string, string]> => [['имот', unitName(units.get(p.unitId)!)], ['дата', p.date.split('-').reverse().join('.')], ['сума', formatEur(p.amount)], ['начин', p.method === 'bank' ? 'по банка' : 'в брой'], ['бележка', p.note || 'няма']];
		const next = words(now);
		return words(was).flatMap(([what, from], i) => (from === next[i][1] ? [] : [{ what, from, to: next[i][1] }]));
	};
	for (const p of src.payments) {
		const r: Payment = { ...p, unitId: uMap.get(p.unitId)!, holder: holder(p.holder) };
		const hit = paid.take(r);
		if (hit && touched.has(p.id) && !hit.reversed && !same([...slip(hit), hit.method, hit.note], [...slip(r), r.method, r.note])) {
			// Като „Поправи“ в програмата: старото се сторнира, новото е с нов номер.
			const next: Payment = { ...hit, ...r, id: contentId('p', [hit.id, slip(r), r.method, r.note]), receipt: receipt++ };
			count.fixed++;
			rows.set(p.id, { state: 'changed', changes: gap(hit, r) });
			todo.push({ sheet: P, op: { t: 'reverse', id: hit.id, reason: 'поправено при внасяне', at: `${today}T12:00:00.000Z` }, text: `Сторнирана разписка № ${hit.receipt}: поправена при внасяне` });
			todo.push({ sheet: P, op: { t: 'put', c: 'payments', r: next }, text: `Плащане от ${low(unitName(units.get(r.unitId)!))}: ${formatEur(r.amount)}, разписка № ${next.receipt} (поправено при внасяне)` });
			continue;
		}
		if (hit) {
			const changes = hit.reversed ? [] : gap(hit, r);
			if (changes.length) differ++;
			rows.set(p.id, { state: 'same', changes });
			count.known++;
			continue;
		}
		rows.set(p.id, { state: 'new', changes: [] });
		if (given.autoReceipt.has(p.id)) r.receipt = receipt++;
		else if (taken.has(p.receipt)) {
			if (!moved.has(p.receipt)) {
				moved.set(p.receipt, receipt++);
				add('warn', P, `Разписка № ${p.receipt} вече я има. Плащането от файла става № ${moved.get(p.receipt)}.`);
			}
			r.receipt = moved.get(p.receipt)!;
		}
		count.payments++;
		todo.push({ sheet: P, op: { t: 'put', c: 'payments', r }, text: `Плащане от ${low(unitName(units.get(r.unitId)!))}: ${formatEur(r.amount)}, разписка № ${r.receipt} (от Excel)` });
	}
	if (differ) add('info', X, differ === 1 ? '1 ред се различава от това, което вече е внесено от него. Остава, както е в сградата.' : `${differ} реда се различават от това, което вече е внесено от тях. Остават, както са в сградата.`);
	if (count.known) add('info', X, count.known === 1 ? '1 запис вече го има в сградата и се пропуска.' : `${count.known} сметки и плащания вече ги има в сградата и се пропускат.`);

	let book = old;
	const items: Merge['items'] = [];
	for (const x of todo) {
		const err = beforeStart(book, x.op) ?? check(book, x.op, today);
		if (err) {
			add('error', x.sheet, `${x.text}: ${err}`);
			continue;
		}
		book = apply(book, x.op);
		items.push({ op: x.op, text: x.text });
	}
	const before = new Set([...checks(old), ...checks(src)].map((i) => i.text));
	for (const i of checks(book)) if (!i.missingParts && !before.has(i.text)) add('warn', X, i.text);
	const rank: Record<Level, number> = { error: 0, warn: 1, info: 2 };
	issues.sort((a, b) => rank[a.level] - rank[b.level]);
	return { issues, items, book, ok: !issues.some((i) => i.level === 'error'), count, rows, settings, differ, unitIds: uMap };
}
