/**
 * Внасяне във вече създадена сграда (RG-104). Файлът допълва и сменя само това, което пише в него:
 * празна клетка не изтрива нищо, а имотите, категориите и записите се познават по номер и съдържание.
 * Нищо не се записва тук; всяка операция минава през check(), както при ръчно въвеждане.
 */
import { checks } from '../core/ledger.ts';
import { formatEur } from '../core/money.ts';
import { monthLabel } from '../core/months.ts';
import { cap, entranceName, low, unitName } from '../core/names.ts';
import { apply, check, holdersOf, nextReceipt, type Op } from '../core/ops.ts';
import { DEFAULT_CATEGORIES } from '../core/setup.ts';
import { changeUnit, firstOpenMonth, SHARES_DEFAULT, type UnitState } from '../core/timeline.ts';
import type { Book, Category, Expense, Payment, Scope, Settings, Unit } from '../core/types.ts';
import { idKey, list, nameKey, notPaying, type ImportResult, type Issue, type Level } from './importer.ts';

export interface Merge {
	issues: Issue[];
	items: ImportResult['items'];
	/** Сградата, каквато би станала. */
	book: Book;
	ok: boolean;
	count: { added: number; changed: number; expenses: number; payments: number; known: number };
}

/** В сградата още няма пари и сметки: файлът може да зададе и началото, и правилата. */
export const isFresh = (b: Book): boolean => ![b.expenses, b.payments, b.incomes, b.transfers, b.closures, b.ownerChanges, b.movements].some((l) => l.length);

const flat = (x: unknown): string => JSON.stringify(x, (_, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([, y]) => y !== undefined).sort(([a], [b]) => a.localeCompare(b))) : v)) ?? '';
const same = (a: unknown, b: unknown) => flat(a) === flat(b);

const FIELD: Partial<Record<keyof Unit, string>> = { kind: 'вид', floor: 'етаж', areaM2: 'площ', idealPart: 'идеални части', residents: 'живущи', kidsUnder6: 'деца под 6 г.', pets: 'животни', occupancy: 'статус', participates: 'участие в разходите', exempt: 'освобождаване', excludedFrom: 'категории, които не плаща', owner: 'общ собственик', opening: 'пренесено', contact: 'контакт', past: '' };
/** Това, което може да важи „от месец“: ако имотът има такива промени, файлът не ги презаписва. */
const STATE = ['residents', 'kidsUnder6', 'pets', 'occupancy', 'participates'] as const;

export function mergeBook(old: Book, file: ImportResult, today: string): Merge {
	const issues: Issue[] = file.issues.filter((i) => !/номер на разписка/.test(i.text));
	const add = (level: Level, sheet: string, text: string) => void issues.push({ level, sheet, text });
	const count = { added: 0, changed: 0, expenses: 0, payments: 0, known: 0 };
	const src = file.book;
	if (!src) return { issues, items: [], book: old, ok: false, count };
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
	const start = patch.startMonth ?? now.startMonth;
	const holders = new Set(holdersOf({ ...now, ...patch }).map((h) => h.id));
	const holder = (id?: string) => (id && holders.has(id) ? id : undefined);

	// ── Сгради и входове ──────────────────────────────────────
	const bMap = new Map<string, string>();
	for (const b of src.buildings) {
		const hit = old.buildings.find((x) => idKey(x.name) === idKey(b.name)) ?? (src.buildings.length === 1 && old.buildings.length === 1 ? old.buildings[0] : undefined);
		bMap.set(b.id, hit?.id ?? b.id);
		if (!hit) todo.push({ sheet: 'Входове', op: { t: 'put', c: 'buildings', r: b }, text: `Сграда „${b.name}“` });
	}
	const eMap = new Map<string, string>();
	for (const e of src.entrances) {
		const near = old.entrances.filter((x) => x.buildingId === bMap.get(e.buildingId));
		const alone = src.entrances.filter((x) => x.buildingId === e.buildingId).length === 1 && near.length === 1;
		const hit = near.find((x) => idKey(x.name) === idKey(e.name)) ?? (alone ? near[0] : undefined);
		eMap.set(e.id, hit?.id ?? e.id);
		if (!hit) todo.push({ sheet: 'Входове', op: { t: 'put', c: 'entrances', r: { ...e, buildingId: bMap.get(e.buildingId)! } }, text: `Нов ${low(cap(entranceName(e)))}` });
	}

	// ── Категории: първо кои са същите, защото имотите сочат към тях ──
	const C = 'Категории';
	const cMap = new Map<string, string>();
	const uMap = new Map<string, string>();
	const cats: typeof todo = [];
	for (const c of src.categories) cMap.set(c.id, old.categories.find((x) => nameKey(x.name) === nameKey(c.name))?.id ?? c.id);

	// ── Имоти ─────────────────────────────────────────────────
	const U = 'Обекти';
	const find = (u: Unit) => old.units.find((x) => x.entranceId === eMap.get(u.entranceId) && idKey(x.number) === idKey(u.number));
	for (const u of src.units) uMap.set(u.id, find(u)?.id ?? u.id);
	/** Собственикът от файла е този, който имотите вече имат. */
	const wMap = new Map<string, string>();
	for (const u of src.units) if (u.owner && find(u)?.owner && !wMap.has(u.owner)) wMap.set(u.owner, find(u)!.owner!);
	const owner = (w?: string) => (w ? (wMap.get(w) ?? w) : undefined);
	const from = [start, old.closures.length ? firstOpenMonth(old) : start].sort()[1];
	const state = <T extends Partial<UnitState>>(v: T): T => (v.excludedFrom ? { ...v, excludedFrom: v.excludedFrom.map((c) => cMap.get(c) ?? c) } : v);
	const byMonths: string[] = [];
	for (const u of src.units) {
		const was = find(u);
		if (!was) {
			count.added++;
			const r: Unit = { ...state(u), entranceId: eMap.get(u.entranceId)!, owner: owner(u.owner), past: u.past?.map((p) => ({ ...p, was: state(p.was) })) };
			todo.push({ sheet: U, op: { t: 'put', c: 'units', r }, text: `Нов имот: ${low(unitName(r))}` });
			continue;
		}
		const set = given.units.get(u.id) ?? new Set<keyof Unit>();
		let next: Unit = { ...was };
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
		if (same(next, was)) continue;
		count.changed++;
		const what = (Object.keys(FIELD) as Array<keyof Unit>).filter((k) => FIELD[k] && !same(next[k], was[k])).map((k) => FIELD[k]);
		todo.push({ sheet: U, op: { t: 'put', c: 'units', r: next }, text: `${unitName(was)}, от Excel: ${what.join(', ') || 'промени по месеци'}` });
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
			take(x: T): boolean {
				const hit = free.get(x.id) ?? [...free.values()].find((y) => same(mark(y), mark(x)));
				if (hit) free.delete(hit.id);
				return !!hit;
			},
			free
		};
	}
	const spent = matcher(old.expenses, (x: Expense) => [x.month, x.categoryId, x.amount, x.scope, x.period, x.doc, x.note]);
	const news: Expense[] = [];
	for (const x of src.expenses) {
		const paid = x.paid.from === 'unit' ? x.paid : { ...x.paid, holder: holder(x.paid.holder), ...(x.paid.from === 'cash' && x.paid.refundTo ? { refundTo: uMap.get(x.paid.refundTo) } : {}) };
		const r = { ...x, categoryId: cMap.get(x.categoryId)!, scope: scope(x.scope), paid } as Expense;
		if (spent.take(r)) count.known++;
		else news.push(r);
	}
	const nameOf = new Map([...old.categories, ...src.categories].map((c) => [c.id, c.name]));
	for (const r of news) {
		count.expenses++;
		const twin = [...spent.free.values()].find((y) => y.month === r.month && y.categoryId === r.categoryId && same(y.scope, r.scope) && (y.note ?? '') === (r.note ?? ''));
		if (twin) add('warn', X, `„${nameOf.get(r.categoryId)}“ за ${monthLabel(r.month)} вече я има с ${formatEur(twin.amount)}, а във файла е ${formatEur(r.amount)}. Ще станат две сметки. Ако е поправка, след внасянето изтрийте старата.`);
		todo.push({ sheet: X, op: { t: 'put', c: 'expenses', r }, text: `Разход „${nameOf.get(r.categoryId)}“ за ${r.month}: ${formatEur(r.amount)} (от Excel)` });
	}

	// ── Плащания ──────────────────────────────────────────────
	const P = 'Плащания';
	const paid = matcher(old.payments, (p: Payment) => [p.unitId, p.date, p.amount, !!p.forFund]);
	let receipt = nextReceipt(old);
	for (const p of src.payments) if (!given.autoReceipt.has(p.id)) receipt = Math.max(receipt, p.receipt + 1);
	const taken = new Set(old.payments.map((p) => p.receipt));
	const moved = new Map<number, number>();
	const units = new Map([...old.units, ...src.units].map((u) => [u.id, u]));
	for (const p of src.payments) {
		const r: Payment = { ...p, unitId: uMap.get(p.unitId)!, holder: holder(p.holder) };
		if (paid.take(r)) {
			count.known++;
			continue;
		}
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
	if (count.known) add('info', X, count.known === 1 ? '1 запис вече го има в сградата и се пропуска.' : `${count.known} сметки и плащания вече ги има в сградата и се пропускат.`);

	let book = old;
	const items: Merge['items'] = [];
	for (const x of todo) {
		const err = check(book, x.op, today);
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
	return { issues, items, book, ok: !issues.some((i) => i.level === 'error'), count };
}
