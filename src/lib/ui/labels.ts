import { cap, entranceName, entrancesOf, low, unitDoc, unitFull, unitLabel, unitName } from '../core/names.ts';
import { formatEur } from '../core/money.ts';
import { lastDayOf, monthLabel } from '../core/months.ts';
import type { Op } from '../core/ops.ts';
import type { Statement } from '../core/report.ts';
import { fundAt, sharesAt, unitAt, type SharesRule, type UnitState } from '../core/timeline.ts';
import type { Book, Category, FundMethod, FundSettings, Method, Occupancy, Settings, ShareTo, Unit, UnitKind } from '../core/types.ts';
import type { Status } from '../core/ledger.ts';
import { bankHolders, payOn } from '../core/bank.ts';
import { showIban } from '../core/paycode.ts';
import { t } from '../texts/index.ts';

export const KIND: Record<UnitKind, string> = {
	apartment: 'Апартамент',
	shop: 'Магазин',
	office: 'Офис',
	studio: 'Ателие',
	garage: 'Гараж',
	parking: 'Паркомясто',
	storage: 'Мазе / склад',
	other: 'Друго'
};

export const METHOD: Record<Method, string> = {
	equal: 'По равно на имот',
	perResident: 'По брой живущи',
	idealParts: 'По идеални части',
	none: 'Не се разпределя (от касата)'
};

export const OCCUPANCY: Record<Occupancy, string> = {
	occupied: 'Обитаван',
	empty: 'Необитаван',
	unknown: 'Не се знае'
};

export const FUND: Record<FundMethod, string> = {
	off: 'Без фонд „Ремонт“',
	fixed: 'Фиксирана сума на имот на месец',
	idealParts: 'Обща сума на месец, по идеални части',
	legalMin: 'Законовият минимум: 1% от минималната заплата, еднакво за всеки имот'
};

export const COLLECT: Record<'included' | 'separate', string> = {
	included: 'Включен е в това, което имотът внася',
	separate: 'Събира се отделно и има своя сметка'
};

/** Кой поема дела на тези, които не плащат (RG-45). */
export const SHARE_TO: Record<ShareTo, string> = {
	others: 'се поема от останалите: те плащат малко повече',
	cash: 'остава за касата: останалите плащат само своя дял'
};
const SHARE_SHORT: Record<ShareTo, string> = { others: 'от останалите', cash: 'от касата' };
export const sharesText = (s: SharesRule) => `делът на освободените ${SHARE_SHORT[s.exempt]}, на етаж без категория ${SHARE_SHORT[s.excluded]}`;
export const sharesHistory = (s: Settings) => (s.shares?.past ?? []).map((p) => `преди ${monthLabel(p.before)}: ${sharesText(p.was)}, после: ${sharesText(sharesAt(s, p.before))}`);

export const STATUS_TEXT: Record<Status, string> = { paid: 'Платено', owes: 'Дължи', exempt: 'Освободен' };
export const STATUS_SIGN: Record<Status, string> = { paid: '✓', owes: '!', exempt: '—' };

/** Дата като "5.12.2026". */
export const dateBg = (iso: string) => new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString('bg-BG');
export { todayIso } from '../core/months.ts';

export { cap, entranceName, entrancesOf, low, unitDoc, unitFull, unitLabel, unitName };

/** Как да се плати по банка, ако модулът е включен (RG-72). */
function payLines(book: Book, units: Unit[]): string[] {
	const a = payOn(book) ? bankHolders(book)[0]?.bank : undefined;
	return a ? ['', t.pay.shareLine(showIban(a.iban), a.title, units.map((u) => book.payCodes[u.id]).join(' '))] : [];
}

/** Извлечението като кратък текст за съобщение (RG-53). */
export function statementText(book: Book, month: string, s: Statement): string {
	const share = (b: Statement['bills'][number]) => [...b.shares.values()].reduce((t, x) => t + x.amount, 0);
	const fund = [...s.fund.values()].reduce((t, x) => t + x, 0);
	return [
		`${book.settings.name}, ${monthLabel(month)}`,
		s.units.map((u) => unitDoc(book, u)).join(', '),
		'',
		`Отпреди: ${formatEur(s.opening, { sign: true })}`,
		...(s.paid ? [`Платено: ${formatEur(s.paid, { sign: true })}`] : []),
		`Дял за месеца: ${formatEur(s.charged)}`,
		...s.bills.filter((b) => b.shares.size).map((b) => `  ${b.name}: ${formatEur(share(b))} от ${formatEur(b.total)}`),
		...(fund ? [`  Фонд „Ремонт“: ${formatEur(fund)}`] : []),
		...(s.moved ? [`Остава на бившия собственик: ${formatEur(s.moved, { sign: true })}`] : []),
		`Сметка към ${dateBg(lastDayOf(month))}: ${s.closing < 0 ? `${t.balance.youOwe} ` : s.closing > 0 ? `${t.balance.youAhead} ` : ''}${formatEur(Math.abs(s.closing))}`,
		...payLines(book, s.units)
	].join('\n');
}

/** Имената на месеците: MONTH_NAMES[6] = "юни". */
export const MONTH_NAMES = ['', 'януари', 'февруари', 'март', 'април', 'май', 'юни', 'юли', 'август', 'септември', 'октомври', 'ноември', 'декември'];

export const ANNUAL_TEXT: Record<'paid' | 'pending' | 'late', string> = {
	paid: 'Годишната вноска е внесена',
	pending: 'Годишната вноска предстои',
	late: 'Годишната вноска не е внесена'
};

/** Евро като текст за поле: 7000 → "70,00". */
export const eurInput = (c: number) => (c ? (c / 100).toLocaleString('bg-BG', { minimumFractionDigits: 2 }) : '');

/** Етажи като текст: [0, 1] → "0, 1". */
export const floorsText = (f?: number[]) => (f ?? []).join(', ');
/** "1" или "0, 1" → числа; null, ако не са числа. */
export function parseFloors(text: string): number[] | null {
	const parts = text.split(/[,;\s]+/).filter(Boolean);
	const nums = parts.map(Number);
	return nums.every((n) => Number.isInteger(n) && n >= -5 && n <= 99) ? [...new Set(nums)] : null;
}

/** Видовете имоти, които ги има, в обичайния ред. */
export const kindsIn = (units: Array<{ kind: UnitKind }>) => (Object.keys(KIND) as UnitKind[]).filter((k) => units.some((u) => u.kind === k));

/** Какво се е променило между две състояния на имота, с думи. */
export function stateChanges(was: UnitState, now: UnitState, categories: Category[] = []): string[] {
	const out: string[] = [];
	if (was.residents !== now.residents) out.push(`живущи ${was.residents} → ${now.residents}`);
	if (was.kidsUnder6 !== now.kidsUnder6) out.push(`деца под 6 г. ${was.kidsUnder6} → ${now.kidsUnder6}`);
	if (was.pets !== now.pets) out.push(`животни ${was.pets} → ${now.pets}`);
	if (was.occupancy !== now.occupancy) out.push(OCCUPANCY[now.occupancy].toLowerCase());
	if (was.participates !== now.participates) out.push(now.participates ? 'участва в разходите' : 'не участва в разходите');
	if (JSON.stringify(was.exempt) !== JSON.stringify(now.exempt)) out.push(now.exempt ? `освободен: ${now.exempt.reason}` : 'вече не е освободен');
	const a = was.excludedFrom ?? [];
	const b = now.excludedFrom ?? [];
	const name = (id: string) => categories.find((c) => c.id === id)?.name ?? '';
	const names = (ids: string[]) => ids.map(name).filter(Boolean).join(', ');
	const off = names(b.filter((x) => !a.includes(x)));
	const on = names(a.filter((x) => !b.includes(x)));
	if (off) out.push(`не участва в: ${off}`);
	if (on) out.push(`вече участва в: ${on}`);
	return out;
}

/** Промените на имота по месеци (RG-39), най-новите първи. */
export const unitHistory = (u: Unit, categories: Category[]) =>
	(u.past ?? []).map((p) => ({ month: p.before, text: stateChanges(p.was, unitAt(u, p.before), categories).join('; ') })).reverse();

export const fundText = (f: Pick<FundSettings, 'method' | 'amount' | 'floor'>) => (f.method === 'fixed' ? `${formatEur(f.amount)} на имот на месец` : f.method === 'idealParts' ? `${formatEur(f.amount)} на месец по идеални части${f.floor ? ', не под законовия минимум' : ''}` : FUND[f.method]);
export const fundHistory = (s: Settings) => (s.fund.past ?? []).map((p) => `преди ${monthLabel(p.before)}: ${fundText(p.was)}, после: ${fundText(fundAt(s, p.before))}`);

/** Записите за имоти, преместени на друг етаж. */
export function floorItems(book: Book, moved: Unit[]): Array<{ op: Op; text: string }> {
	const was = new Map(book.units.map((u) => [u.id, u.floor]));
	return moved.map((r) => ({ op: { t: 'put', c: 'units', r }, text: t.look.moved(unitName(r), was.get(r.id)!, r.floor) }));
}
