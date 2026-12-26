/**
 * Стойности, които се сменят „от кой месец“ (RG-39): живущи, освобождаване, правило, фонд.
 * В записа стои последната стойност, а в past — какво е важало преди всяка смяна.
 */
import { addMonths } from './months.ts';
import type { Book, Category, FundSettings, Month, Settings, SharesSettings, Unit } from './types.ts';

/** was е важало за месеците преди before. */
export interface Past<T> {
	before: Month;
	was: T;
}

/** Това, което в имота може да е различно по месеци. */
export const UNIT_STATE = ['residents', 'kidsUnder6', 'pets', 'occupancy', 'participates', 'exempt', 'excludedFrom'] as const;
export type UnitState = Pick<Unit, (typeof UNIT_STATE)[number]>;
export const CATEGORY_RULE = ['method', 'onlyKinds', 'onlyUnits', 'exceptFloors', 'decision', 'noPets'] as const;
export type CategoryRule = Pick<Category, (typeof CATEGORY_RULE)[number]>;
export const FUND_RULE = ['method', 'amount', 'onlyKinds', 'floor'] as const;
export type FundRule = Pick<FundSettings, (typeof FUND_RULE)[number]>;
export const SHARES_RULE = ['exempt', 'excluded'] as const;
export type SharesRule = Pick<SharesSettings, (typeof SHARES_RULE)[number]>;
/** Без избор: останалите имоти поемат дела, както е било преди RG-45. */
export const SHARES_DEFAULT: SharesSettings = { exempt: 'others', excluded: 'others' };

/** Само изброените полета, и празните — за да не „прозира“ сегашната стойност през старата. */
function pick<T extends object, K extends keyof T>(from: T, keys: readonly K[]): Pick<T, K> {
	const out = {} as Pick<T, K>;
	for (const k of keys) out[k] = from[k];
	return out;
}

const valueAt = <T>(past: Array<Past<T>> | undefined, now: T, month: Month): T => past?.find((p) => month < p.before)?.was ?? now;

export function unitAt(unit: Unit, month: Month): Unit {
	const was = unit.past?.find((p) => month < p.before)?.was;
	return was ? { ...unit, ...pick(was as UnitState, UNIT_STATE) } : unit;
}

export function categoryAt(category: Category, month: Month): Category {
	const was = category.past?.find((p) => month < p.before)?.was;
	return was ? { ...category, ...pick(was as CategoryRule, CATEGORY_RULE) } : category;
}

export function fundAt(settings: Settings, month: Month): FundSettings {
	return { ...settings.fund, ...pick(valueAt<FundRule>(settings.fund.past, settings.fund, month), FUND_RULE) };
}

export function sharesAt(settings: Settings, month: Month): SharesRule {
	const now = settings.shares ?? SHARES_DEFAULT;
	return pick(valueAt<SharesRule>(now.past, now, month) as SharesSettings, SHARES_RULE);
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Прилага промяна от месец from нататък, а с to — само до края на to. Извън него всичко остава както е било.
 * По-късни промени на други полета се пазят (напр. вече въведен край на освобождаване).
 */
type Patch<T> = Partial<T> | ((value: T) => Partial<T>);
function change<T extends object, K extends keyof T>(now: T, past: Array<Past<Pick<T, K>>> | undefined, keys: readonly K[], from: Month, start: Month, patch: Patch<Pick<T, K>>, to?: Month): { now: Pick<T, K>; past: Array<Past<Pick<T, K>>> | undefined } {
	// Отсечки: [начало, стойност]; първата важи от началото.
	const list: Array<{ from: Month; value: Pick<T, K> }> = [];
	let begin = start;
	for (const p of past ?? []) {
		if (p.before > start) list.push({ from: begin, value: pick(p.was as unknown as T, keys) as Pick<T, K> });
		if (p.before > begin) begin = p.before;
	}
	list.push({ from: begin, value: pick(now, keys) });
	const at = from < start ? start : from;
	const end = to && addMonths(to, 1);
	const cut = (m: Month) => {
		const i = list.findLastIndex((x) => x.from <= m);
		if (list[i].from < m) list.splice(i + 1, 0, { from: m, value: list[i].value });
	};
	cut(at);
	if (end && end > at) cut(end);
	const next = list.map((x) => (x.from >= at && (!end || x.from < end) ? { from: x.from, value: { ...x.value, ...(typeof patch === 'function' ? patch(x.value) : patch) } } : x)).filter((x, n, all) => n === 0 || !same(x.value, all[n - 1].value));
	const out = next.slice(1).map((x, n) => ({ before: x.from, was: next[n].value }));
	return { now: next[next.length - 1].value, past: out.length ? out : undefined };
}

export function changeUnit(unit: Unit, patch: Patch<UnitState>, from: Month, start: Month, to?: Month): Unit {
	const c = change<Unit, (typeof UNIT_STATE)[number]>(unit, unit.past, UNIT_STATE, from, start, patch, to);
	return { ...unit, ...c.now, past: c.past };
}

export function changeCategory(category: Category, patch: Partial<CategoryRule>, from: Month, start: Month): Category {
	const c = change<Category, (typeof CATEGORY_RULE)[number]>(category, category.past, CATEGORY_RULE, from, start, patch);
	return { ...category, ...c.now, past: c.past };
}

export function changeFund(fund: FundSettings, patch: Partial<FundRule>, from: Month, start: Month): FundSettings {
	const c = change<FundSettings, (typeof FUND_RULE)[number]>(fund, fund.past, FUND_RULE, from, start, patch);
	return { ...fund, ...c.now, past: c.past };
}

export function changeShares(shares: SharesSettings | undefined, patch: Partial<SharesRule>, from: Month, start: Month): SharesSettings {
	const now = shares ?? SHARES_DEFAULT;
	const c = change<SharesSettings, (typeof SHARES_RULE)[number]>(now, now.past, SHARES_RULE, from, start, patch);
	return { ...c.now, past: c.past };
}

/** Само различните полета между две състояния. */
export function diff<T extends object>(before: T, after: T, keys: ReadonlyArray<keyof T>): Partial<T> {
	const out: Partial<T> = {};
	for (const k of keys) if (!same(before[k], after[k])) out[k] = after[k];
	return out;
}

/** Първият неприключен месец — по-рано промяна няма смисъл. */
export function firstOpenMonth(book: Book): Month {
	const last = book.closures.reduce((m, c) => (c.month > m ? c.month : m), '');
	return last ? addMonths(last, 1) : book.settings.startMonth;
}

/** Предложен месец „важи от“: началото, докато се наливат данните, после текущият. */
export function defaultFrom(book: Book, now: Month): Month {
	const first = firstOpenMonth(book);
	const setup = !book.closures.length && !book.expenses.some((e) => e.month < now);
	return setup || now < first ? first : now;
}

/** Последният месец на освобождаването, ако краят му вече е записан. */
export function exemptUntil(unit: Unit, from: Month): Month | undefined {
	if (!unitAt(unit, from).exempt) return undefined;
	const next = unit.past?.find((p) => p.before > from && !unitAt(unit, p.before).exempt);
	return next && addMonths(next.before, -1);
}
