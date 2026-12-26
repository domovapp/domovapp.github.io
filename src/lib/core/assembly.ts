/**
 * Общо събрание на собствениците (RG-90…RG-98): срокове, кворум, мнозинства и решения.
 * Правилата са тези, които важат на датата на събранието; старо събрание не се преизчислява по нов закон.
 */
import { addDays, hoursBetween, isDate, isDayOff, isTime, nextWorkday } from './days.ts';
import { newId } from './id.ts';
import type { Op } from './ops.ts';
import { nextRuling } from './polls.ts';
import type { AgendaItem, Assembly, Attend, Book, Choice, ItemKind, Ruling, Shares, Unit, UnitKind } from './types.ts';

/** Колко гласа трябват (чл. 17). of: от представените, от всички идеални части или от броя на имотите. */
export interface Majority {
	of: 'present' | 'all' | 'units';
	/** Дроб: [51, 100]. */
	part: [number, number];
	/** „Повече от“, а не „поне“. */
	over?: boolean;
	/** Може и с декларация до 7 дни след събранието (чл. 17а, ал. 1). */
	remote?: boolean;
	/** Не иска кворум (чл. 15, ал. 1): мнозинството е от всички идеални части, а не от дошлите. */
	free?: boolean;
	law: string;
}

/** Нов закон = нов ред отгоре с датата, от която важи. Старите редове остават. */
const LAW: Array<{ from: string; rules: Record<ItemKind, Majority | null> }> = [
	{
		// ДВ, бр. 82 от 2023 г.; последните членове за събранието са в сила от 31.12.2023 г.
		from: '2023-12-31',
		rules: {
			usual: { of: 'present', part: [50, 100], over: true, law: 'чл. 17, ал. 3' },
			manager: { of: 'all', part: [50, 100], over: true, free: true, law: 'чл. 17, ал. 2, т. 7' },
			split: { of: 'all', part: [51, 100], law: 'чл. 17, ал. 2, т. 8' },
			renovation: { of: 'all', part: [51, 100], remote: true, law: 'чл. 17, ал. 2, т. 5' },
			devices: { of: 'all', part: [50, 100], over: true, remote: true, law: 'чл. 17, ал. 2, т. 6' },
			useful: { of: 'all', part: [75, 100], remote: true, free: true, law: 'чл. 17, ал. 2, т. 3' },
			forgive: { of: 'all', part: [75, 100], remote: true, free: true, law: 'чл. 17, ал. 2, т. 4' },
			evict: { of: 'all', part: [75, 100], free: true, law: 'чл. 17, ал. 2, т. 2' },
			build: { of: 'all', part: [100, 100], free: true, law: 'чл. 17, ал. 2, т. 1' },
			parts: { of: 'units', part: [2, 3], law: 'чл. 17, ал. 6' },
			talk: null
		}
	}
];
/** Преди тази дата законът е бил друг и програмата не смята такива събрания. */
export const FIRST_DAY = LAW.at(-1)!.from;
export const ITEM_KINDS = Object.keys(LAW[0].rules) as ItemKind[];
export const majority = (kind: ItemKind, on: string): Majority | null => (LAW.find((l) => l.from <= on) ?? LAW.at(-1)!).rules[kind];

// ── Идеални части ──
const LIVING: UnitKind[] = ['apartment', 'shop', 'office', 'studio'];
const sum = (l: number[]) => l.reduce((a, b) => a + b, 0);
/** Един собственик с няколко имота гласува с всичките си части. */
export const ownerOf = (u: Unit): string => u.owner ?? u.id;
export const sameOwner = (book: Book, unitId: string): string[] => {
	const u = book.units.find((x) => x.id === unitId);
	return u ? book.units.filter((x) => ownerOf(x) === ownerOf(u)).map((x) => x.id) : [];
};

/**
 * С какви части се гласува. Гараж или мазе без свои идеални части са към апартамента и не се броят.
 * Ако сборът не е 100 %, законът ги смята по площ (чл. 17, ал. 4 и 5). Без площи — пропорционално, с бележка.
 */
export function sharesNow(book: Book): { shares?: Shares; missing: Unit[] } {
	const take = (val: (u: Unit) => number, how: Shares['how']): Shares => {
		const parts = Object.fromEntries(book.units.map((u) => [u.id, val(u)] as const).filter(([, n]) => n > 0));
		return { how, parts, total: sum(Object.values(parts)) };
	};
	const has = (val: (u: Unit) => number) => book.units.some((u) => LIVING.includes(u.kind)) && book.units.every((u) => !LIVING.includes(u.kind) || val(u) > 0);
	const byIdeal = (u: Unit) => Math.round((u.idealPart ?? 0) * 10000);
	const byArea = (u: Unit) => Math.round((u.areaM2 ?? 0) * 100);
	const ideal = has(byIdeal) ? take(byIdeal, 'ideal') : undefined;
	// До половин процент е закръгляне в документите, а не липсващ имот.
	if (ideal && Math.abs(ideal.total - 1_000_000) <= 5000) return { shares: ideal, missing: [] };
	if (has(byArea)) return { shares: take(byArea, 'area'), missing: [] };
	if (ideal) return { shares: { ...ideal, how: 'scaled' }, missing: [] };
	return { missing: book.units.filter((u) => LIVING.includes(u.kind) && !byIdeal(u)) };
}
export const sharesOf = (book: Book, a: Assembly): Shares | undefined => a.closed?.shares ?? sharesNow(book).shares;
export const pct = (part: number, total: number): number => (total ? Math.round((part / total) * 100000) / 1000 : 0);

// ── Срокове ──
/** Последният ден за поставяне на поканата: събранието е най-рано на осмия ден след нея (чл. 13, ал. 1). */
export const postBy = (a: Pick<Assembly, 'on' | 'urgent'>): string => addDays(a.on, a.urgent ? -1 : -8);
/** Денят, в който наистина е проведено. */
export const heldOn = (a: Pick<Assembly, 'on' | 'start'>): string => (a.start === 'next' ? nextWorkday(a.on) : a.on);
/** До кога се приемат гласове с декларация (чл. 17а, ал. 3). */
export const lateBy = (a: Assembly): string => addDays(heldOn(a), 7);
/** До кога трябва да е готов протоколът и да е сложено съобщението за него (чл. 16, ал. 6 и 7). */
export const minutesBy = (a: Assembly): string => addDays(a.remote ? lateBy(a) : heldOn(a), 7);

export type Phase = 'draft' | 'posted' | 'held' | 'closed' | 'cancelled';
export const phase = (a: Assembly): Phase => (a.cancelled ? 'cancelled' : a.closed ? 'closed' : a.present?.length ? 'held' : a.posted ? 'posted' : 'draft');

export type Warning = 'missing' | 'scaled' | 'area' | 'holiday' | 'soon' | 'urgentSoon' | 'email' | 'big' | 'draft';
/** Какво не е по закона. Програмата казва, но не спира домоуправителя. */
export function warnings(book: Book, a: Assembly, today: string): Warning[] {
	const out: Warning[] = [];
	const s = sharesNow(book);
	if (!s.shares) out.push('missing');
	else if (s.shares.how !== 'ideal') out.push(s.shares.how);
	if (!a.urgent && isDate(a.on) && isDayOff(a.on)) out.push('holiday');
	if (isDate(a.on) && isTime(a.at)) {
		if (!a.urgent && (a.posted?.date ?? today) > postBy(a)) out.push('soon');
		if (a.urgent && a.posted && hoursBetween(a.posted, { date: a.on, at: a.at }) < 24) out.push('urgentSoon');
	}
	if (!a.email?.trim()) out.push('email');
	if (a.remote && a.items.some((i) => majority(i.kind, a.on)?.remote && !i.draft?.trim())) out.push('draft');
	if (s.shares && bigOwner(book, s.shares)) out.push('big');
	return out;
}

// ── Кворум ──
/** Един собственик има над 51 % (чл. 15, ал. 4): тогава трябват поне 75 % и законът не дава по-малък кворум след час. */
export function bigOwner(book: Book, s: Shares): boolean {
	const by = new Map<string, number>();
	for (const u of book.units) by.set(ownerOf(u), (by.get(ownerOf(u)) ?? 0) + (s.parts[u.id] ?? 0));
	return [...by.values()].some((n) => n * 100 > 51 * s.total);
}
export interface Quorum {
	have: number;
	total: number;
	/** Нужният процент; 0 — колкото и да са. */
	need: number;
	ok: boolean;
}
export function quorum(book: Book, a: Assembly): Quorum {
	const s = sharesOf(book, a);
	if (!s) return { have: 0, total: 0, need: 51, ok: false };
	const have = sum((a.present ?? []).map((p) => s.parts[p.unitId] ?? 0));
	const need = bigOwner(book, s) ? 75 : a.start === 'next' ? 0 : a.start === 'hour' ? 26 : 51;
	return { have, total: s.total, need, ok: have > 0 && have * 100 >= need * s.total };
}

/**
 * Може ли да се гласува по точката с дошлите. Без кворум — само по въпросите, за които законът не го иска;
 * при собственик с над 51 % и за тях трябват 75 % (чл. 15, ал. 4).
 */
export function votable(book: Book, a: Assembly, i: AgendaItem): boolean {
	const q = quorum(book, a);
	return q.ok || (q.have > 0 && q.need !== 75 && !!majority(i.kind, a.on)?.free);
}

/** Един човек представлява най-много трима собственици (чл. 14, ал. 4). Връща имотите, които са в повече. */
export function overProxied(book: Book, present: Attend[]): string[] {
	const by = new Map<string, Map<string, string[]>>();
	for (const p of present) {
		if (p.how !== 'proxy') continue;
		const holder = book.units.find((u) => u.id === p.byUnit);
		const key = holder ? ownerOf(holder) : p.name?.trim().toLowerCase().replace(/\s+/g, ' ');
		const u = book.units.find((x) => x.id === p.unitId);
		if (!key || !u) continue;
		const m = by.get(key) ?? new Map<string, string[]>();
		m.set(ownerOf(u), [...(m.get(ownerOf(u)) ?? []), u.id]);
		by.set(key, m);
	}
	return [...by.values()].filter((m) => m.size > 3).flatMap((m) => [...m.values()].flat());
}

// ── Гласове ──
const CHOICES: Choice[] = ['yes', 'no', 'abstain'];
/** Имотите, които не гласуват по точката: на собственика, за чието изваждане се решава. */
export const barred = (book: Book, i: AgendaItem): string[] => (i.kind === 'evict' && i.unitId ? sameOwner(book, i.unitId) : []);

export interface ItemResult {
	rule: Majority;
	/** Части и имоти по отговори, заедно с гласовете с декларация. */
	parts: Record<Choice, number>;
	units: Record<Choice, string[]>;
	/** От колко се смята мнозинството. */
	base: number;
	passed: boolean;
	voted: boolean;
}
export function itemResult(book: Book, a: Assembly, i: AgendaItem): ItemResult | null {
	const rule = majority(i.kind, a.on);
	const s = sharesOf(book, a);
	if (!rule || !s) return null;
	const out = barred(book, i);
	const all = { ...(rule.remote && a.remote ? i.late : {}), ...i.votes };
	const parts: Record<Choice, number> = { yes: 0, no: 0, abstain: 0 };
	const units: Record<Choice, string[]> = { yes: [], no: [], abstain: [] };
	for (const u of book.units) {
		const c = all[u.id];
		if (!c || out.includes(u.id) || !s.parts[u.id]) continue;
		parts[c] += s.parts[u.id];
		units[c].push(u.id);
	}
	const inAll = s.total - sum(out.map((id) => s.parts[id] ?? 0));
	const base = rule.of === 'units' ? Object.keys(s.parts).length : rule.of === 'all' ? inAll : quorum(book, a).have;
	const yes = rule.of === 'units' ? units.yes.length : parts.yes;
	const [n, d] = rule.part;
	return { rule, parts, units, base, passed: base > 0 && (rule.over ? yes * d > n * base : yes * d >= n * base), voted: CHOICES.some((c) => units[c].length > 0) };
}

// ── Проверки при запис ──
const clean = (s?: string) => (s ?? '').trim();
/** Поканеното: след като е на входа, не се променя (чл. 16, ал. 3). */
const asked = (a: Assembly) => JSON.stringify([a.on, a.at, a.place, !!a.urgent, a.by, a.items.map((i) => [i.id, i.kind, i.title, i.draft ?? '', i.unitId ?? ''])]);
const stamp = (x: { date: string; at: string } | undefined) => !x || (isDate(x.date) && isTime(x.at));

export function checkAssembly(book: Book, a: Assembly, was: Assembly | undefined, today: string): string | null {
	const known = (id?: string) => book.units.some((u) => u.id === id);
	if (!isDate(a.on) || !isTime(a.at)) return 'Напишете ден и час на събранието.';
	if (a.on < FIRST_DAY) return 'Законът преди 2024 г. е друг. Запишете старото събрание като решение и документ.';
	if (!clean(a.place)) return 'Напишете къде е събранието.';
	if (!['manager', 'control', 'owners', 'owner'].includes(a.by)) return 'Изберете кой свиква събранието.';
	if (!Array.isArray(a.items) || !a.items.length || a.items.length > 40) return 'Добавете поне една точка в дневния ред.';
	if (new Set(a.items.map((i) => i.id)).size !== a.items.length) return 'Дневният ред е невалиден.';
	for (const [n, i] of a.items.entries()) {
		if (!clean(i.title)) return `Напишете въпроса по точка ${n + 1}.`;
		if (!ITEM_KINDS.includes(i.kind)) return `Изберете какъв е въпросът по точка ${n + 1}.`;
		if (i.kind === 'evict' && !known(i.unitId)) return `Изберете за кой имот е точка ${n + 1}.`;
	}
	if (!stamp(a.posted) || !stamp(a.told)) return 'Напишете ден и час.';
	if ((a.posted && a.posted.date > today) || (a.told && a.told.date > today)) return 'Датата е в бъдещето.';
	if (a.posted && a.posted.date > a.on) return 'Поканата не може да е сложена след събранието.';
	if (was?.cancelled) return 'Събранието е отменено.';
	if (a.cancelled && !clean(a.cancelled.reason)) return 'Нужна е причина.';
	if (was?.closed) {
		const same = (x: Assembly) => JSON.stringify({ ...x, told: undefined });
		if (a.closed && same(a) !== same(was)) return 'Протоколът е готов и не се променя. Първо го отворете за поправка.';
		if (!a.closed && book.rulings.some((r) => r.assemblyId === a.id)) return 'Първо махнете решенията от това събрание.';
	}
	if (was?.posted && a.posted && asked(was) !== asked(a)) return 'Поканата вече е на входа и не се променя. Свалете я и сложете нова.';
	const present = a.present ?? [];
	if (!present.length) {
		if (was?.present?.length && !a.cancelled && a.items.some((i) => i.votes)) return 'Вече има гласове. Отбележете кой е на събранието.';
		return a.closed ? 'Отбележете кой е на събранието.' : null;
	}
	if (!a.posted) return 'Първо отбележете кога е сложена поканата.';
	if (heldOn(a) > today) return 'Събранието още не е започнало.';
	const s = sharesNow(book).shares;
	if (!s) return 'Първо въведете идеалните части на имотите.';
	const ids = present.map((p) => p.unitId);
	if (new Set(ids).size !== ids.length || !ids.every((id) => known(id) && (s.parts[id] ?? a.closed?.shares.parts[id]))) return 'Списъкът на присъстващите е невалиден.';
	if (!present.every((p) => ['self', 'online', 'proxy'].includes(p.how) && (!p.byUnit || (known(p.byUnit) && !sameOwner(book, p.unitId).includes(p.byUnit))))) return 'Пълномощникът е невалиден.';
	if (overProxied(book, present).length) return 'Един човек може да представлява най-много трима собственици.';
	const may = a.items.map((i) => votable(book, a, i));
	const voted = a.items.some((i, n) => !may[n] && Object.keys(i.votes ?? {}).length + Object.keys(i.late ?? {}).length);
	if (voted || (a.closed && !quorum(book, a).ok && !may.includes(true))) return 'Няма кворум. Събранието се отлага с един час, а после за следващия работен ден.';
	for (const [n, i] of a.items.entries()) {
		const r = majority(i.kind, a.on);
		const off = barred(book, i);
		const good = (v: Record<string, Choice> | undefined, may: (id: string) => boolean) => Object.entries(v ?? {}).every(([id, c]) => CHOICES.includes(c) && known(id) && may(id) && !off.includes(id));
		if (!r && (Object.keys(i.votes ?? {}).length || Object.keys(i.late ?? {}).length)) return `По точка ${n + 1} не се гласува.`;
		if (!good(i.votes, (id) => ids.includes(id))) return `По точка ${n + 1} гласува имот, който не е на събранието.`;
		if (Object.keys(i.late ?? {}).length && (!r?.remote || !a.remote)) return `По точка ${n + 1} не може да се гласува с декларация.`;
		if (!good(i.late, (id) => !ids.includes(id))) return `По точка ${n + 1}: с декларация гласуват само имотите, които не са били на събранието.`;
		if (a.closed && r && may[n] && !Object.keys(i.votes ?? {}).length) return `По точка ${n + 1} няма гласове.`;
	}
	return null;
}

/** Протоколът е готов: частите се замразяват, а приетото влиза в регистъра на решенията (RG-97). */
export function closeOps(book: Book, a: Assembly, today: string): Op[] {
	const shares = sharesNow(book).shares!;
	const done: Assembly = { ...a, closed: { date: today, shares } };
	let no = nextRuling(book);
	const rulings = a.items
		.filter((i) => itemResult(book, a, i)?.passed)
		.map((i): Ruling => ({ id: newId('r'), no: no++, date: heldOn(a), kind: 'assembly', title: clean(i.title), text: clean(i.decision) || clean(i.draft) || undefined, assemblyId: a.id }));
	return [{ t: 'put', c: 'assemblies', r: done }, ...rulings.map((r): Op => ({ t: 'put', c: 'rulings', r }))];
}
/** Поправка на протокола: решенията от него се махат с причината и се пишат наново. */
export function reopenOps(book: Book, a: Assembly, reason: string): Op[] {
	const { closed: _, told: __, ...open } = a;
	return [...book.rulings.filter((r) => r.assemblyId === a.id).map((r): Op => ({ t: 'del', c: 'rulings', id: r.id, reason })), { t: 'put', c: 'assemblies', r: open }];
}

/** Следващото, което домоуправителят трябва да направи, с последния ден (RG-98). */
export type Todo = { what: 'post' | 'meet' | 'minutes' | 'tell'; by: string };
export function todo(a: Assembly, today: string): Todo | null {
	const p = phase(a);
	if (p === 'cancelled') return null;
	if (p === 'closed') return a.told ? null : { what: 'tell', by: minutesBy(a) };
	if (p === 'held' || (p === 'posted' && today > a.on)) return { what: 'minutes', by: minutesBy(a) };
	return p === 'draft' ? { what: 'post', by: postBy(a) } : { what: 'meet', by: a.on };
}

/** Събранията, по които има работа за домоуправителя до два дни: покана, протокол, съобщение. */
export const pressing = (book: Book, today: string): Assembly[] =>
	book.assemblies.filter((a) => {
		const d = todo(a, today);
		return !!d && d.what !== 'meet' && d.by <= addDays(today, 2);
	});
