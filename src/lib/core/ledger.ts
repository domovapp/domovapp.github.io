import { allocate, turnOf } from './allocate.ts';
import type { Cents } from './money.ts';
import { lastDayOf, monthOf, monthRange, monthsText } from './months.ts';
import { holderOrFirst, holdersOf } from './ops.ts';
import { CASH_SHARE, type Book, type Category, type Charge, type Expense, type Method, type Month, type OwnerChange, type Scope, type Unit } from './types.ts';
import { categoryAt, fundAt, sharesAt, unitAt } from './timeline.ts';
import { MIN_WAGE } from './wage.ts';
import { low, unitName } from './names.ts';

/** Тегло на имот по правило (RG-04). 0 значи, че не участва. */
export function weightOf(unit: Unit, method: Method, noPets = false): number {
	switch (method) {
		case 'equal':
			return 1;
		case 'perResident':
			if (unit.occupancy !== 'occupied') return 1;
			return Math.max(1, unit.residents - unit.kidsUnder6 + (noPets ? 0 : unit.pets));
		case 'idealParts':
			return unit.idealPart && unit.idealPart > 0 ? unit.idealPart : 0;
		case 'none':
			return 0;
	}
}

export function inScope(book: Book, unit: Unit, scope: Scope): boolean {
	if (scope.level === 'all') return true;
	if (scope.level === 'entrance') return unit.entranceId === scope.id;
	const entrance = book.entrances.find((e) => e.id === unit.entranceId);
	return entrance?.buildingId === scope.id;
}

/** Имот, между който се дели. pays = false: брои се, но делът му остава за касата (RG-45). */
interface Sharer {
	unit: Unit;
	pays: boolean;
}

/** Имотите, между които се дели разходът (RG-03, RG-06, RG-45), както са били в месеца му (RG-39). */
function sharers(book: Book, expense: Expense, current: Category): Sharer[] {
	const category = categoryAt(current, expense.month);
	const to = sharesAt(book.settings, expense.month);
	const out: Sharer[] = [];
	for (const unit of book.units.map((u) => unitAt(u, expense.month))) {
		if (!unit.participates || !inScope(book, unit, expense.scope)) continue;
		if (category.onlyKinds?.length && !category.onlyKinds.includes(unit.kind)) continue;
		if (category.onlyUnits?.length && !category.onlyUnits.includes(unit.id)) continue;
		const excluded = !!unit.excludedFrom?.includes(category.id) || !!category.exceptFloors?.includes(unit.floor);
		// Не се брои изобщо, ако дела му го поемат останалите.
		if ((excluded && to.excluded === 'others') || (unit.exempt && to.exempt === 'others')) continue;
		out.push({ unit, pays: !excluded && !unit.exempt });
	}
	return out;
}

function spread(
	amount: Cents,
	units: Sharer[],
	weight: (u: Unit) => number,
	base: Omit<Charge, 'unitId' | 'amount' | 'weight' | 'totalWeight' | 'base'>
): Charge[] {
	const weights = units.map((x) => ({ ...x, w: weight(x.unit) })).filter((x) => x.w > 0);
	// Няма нито един платец: целият разход е за касата и няма какво да се дели (RG-05).
	if (!weights.some((x) => x.pays)) return [];
	const total = weights.reduce((s, x) => s + x.w, 0);
	const shares = allocate(amount, weights.map((x) => [x.unit.id, x.w] as const), turnOf(base.expenseId ?? base.month));
	const out: Charge[] = weights.filter((x) => x.pays).map((x) => ({ ...base, unitId: x.unit.id, amount: shares.get(x.unit.id) ?? 0, weight: x.w, totalWeight: total, base: amount }));
	const rest = weights.filter((x) => !x.pays);
	if (rest.length) out.push({ ...base, unitId: CASH_SHARE, amount: rest.reduce((s, x) => s + (shares.get(x.unit.id) ?? 0), 0), weight: rest.reduce((s, x) => s + x.w, 0), totalWeight: total, base: amount });
	return out.filter((c) => c.amount !== 0);
}

/** Каква част от разходите остава за касата заради имотите, които не плащат (RG-45). */
export const cashShare = (charges: Charge[]): Cents => charges.reduce((s, c) => s + (c.unitId === CASH_SHARE ? c.amount : 0), 0);

/** Минималната работна заплата за годината или последната известна преди нея. */
export function minWageFor(book: Book, year: number): Cents {
	const all = wages(book);
	const years = Object.keys(all).map(Number).filter((y) => y <= year).sort((a, b) => b - a);
	return years.length ? all[String(years[0])] : 0;
}

/** Фондът се смята по минималната заплата, а за тази година я няма. */
export function wageMissing(book: Book, today: string): boolean {
	const fund = fundAt(book.settings, monthOf(new Date(`${today}T12:00:00`)));
	return (fund.method === 'legalMin' || (fund.method === 'idealParts' && !!fund.floor)) && !wages(book)[today.slice(0, 4)];
}

/** МРЗ по години: вградената таблица, допълнена с въведеното в настройките. */
export function wages(book: Book): Record<string, Cents> {
	return { ...MIN_WAGE, ...book.settings.minWage };
}

/** Законовият минимум за фонда на имот на месец: 1% от МРЗ, закръглен нагоре („не по-малко от“). */
export const legalMinimum = (wage: Cents): Cents => Math.ceil(wage / 100);

function fundScope(book: Book, month: Month): Unit[] {
	const kinds = fundAt(book.settings, month).onlyKinds;
	return book.units.map((u) => unitAt(u, month)).filter((u) => u.participates && (!kinds?.length || kinds.includes(u.kind)));
}

/** Имотите, които плащат фонд „Ремонт“ за месеца. */
export const fundUnits = (book: Book, month: Month): Unit[] => fundScope(book, month).filter((u) => !u.exempt);
const exemptFromFund = (book: Book, month: Month): Unit[] => fundScope(book, month).filter((u) => u.exempt);

/** Вноските за фонд „Ремонт“ за месец (RG-07). */
export function fundCharges(book: Book, month: Month): Charge[] {
	const { method, amount, floor } = fundAt(book.settings, month);
	const units = fundUnits(book, month);
	const base = { month, source: 'fund' as const };
	if (method === 'fixed' && amount > 0) {
		return units.map((u) => ({ ...base, unitId: u.id, amount, weight: 1, totalWeight: units.length, base: amount * units.length }));
	}
	if (method === 'legalMin') {
		const perUnit = legalMinimum(minWageFor(book, Number(month.slice(0, 4))));
		if (perUnit <= 0) return [];
		return units.map((u) => ({ ...base, unitId: u.id, amount: perUnit, weight: 1, totalWeight: units.length, base: perUnit * units.length }));
	}
	if (method === 'idealParts' && amount > 0) {
		// Делът на освободените не се събира от другите, ако не те го поемат: фондът получава по-малко.
		const all: Sharer[] = units.map((unit) => ({ unit, pays: true }));
		if (sharesAt(book.settings, month).exempt === 'cash') all.push(...exemptFromFund(book, month).map((unit) => ({ unit, pays: false })));
		const out = spread(amount, all, (u) => weightOf(u, 'idealParts'), base).filter((c) => c.unitId !== CASH_SHARE);
		if (!floor) return out;
		// По идеални части, „но не по-малко от“ минимума: и имот без въведени части дължи поне него.
		const min = legalMinimum(minWageFor(book, Number(month.slice(0, 4))));
		const by = new Map(out.map((c) => [c.unitId, c]));
		return units.map((u): Charge => {
			const c = by.get(u.id) ?? { ...base, unitId: u.id, amount: 0, weight: 0, totalWeight: 0, base: amount };
			return c.amount < min ? { ...c, amount: min, floor: true } : c;
		}).filter((c) => c.amount > 0);
	}
	return [];
}

/** Дяловете за месец: от приключването, ако е приключен (RG-15), иначе изчислени сега. */
export function chargesForMonth(book: Book, month: Month, withFund = true): Charge[] {
	const closed = book.closures.find((c) => c.month === month);
	if (closed) return closed.charges;
	const categories = new Map(book.categories.map((c) => [c.id, c]));
	const out: Charge[] = [];
	for (const e of book.expenses.filter((x) => x.month === month)) {
		const current = categories.get(e.categoryId);
		if (!current) continue;
		const cat = categoryAt(current, month);
		// Платеното от фонда вече е събрано с вноските за него — не се дели втори път (RG-49).
		if (cat.method === 'none' || e.paid.from === 'fund') continue;
		out.push(
			...spread(e.amount, sharers(book, e, cat), (u) => weightOf(u, cat.method, cat.noPets), {
				month,
				source: 'expense',
				expenseId: e.id,
				categoryId: cat.id
			})
		);
	}
	if (withFund) out.push(...fundCharges(book, month));
	return out;
}

/** Последният месец, за който има какво да се покаже: текущият, а преди началото — първият. */
export function lastMonth(book: Book, today: Date = new Date()): Month {
	const now = monthOf(today);
	return now < book.settings.startMonth ? book.settings.startMonth : now;
}

/** Всички дялове до месец upTo. */
export function allCharges(book: Book, upTo: Month): Charge[] {
	return monthRange(book.settings.startMonth, upTo).flatMap((m) => chargesForMonth(book, m));
}

/** Дяловете към днес. За месец, който не е започнал, не се начислява нищо: нито фонд (RG-36), нито платена предварително сметка (RG-169). */
export function chargesNow(book: Book, today: Date = new Date()): Charge[] {
	return allCharges(book, monthOf(today));
}

/** Дяловете от сметки, платени за месеци, които още не са започнали: какво предстои на имота (RG-171). Без фонда. */
export function chargesAhead(book: Book, today: Date = new Date()): Charge[] {
	const now = monthOf(today);
	return [...new Set(book.expenses.filter((e) => e.month > now).map((e) => e.month))].sort().flatMap((m) => chargesForMonth(book, m, false));
}

export type Status = 'paid' | 'owes' | 'exempt';

export interface Account {
	unitId: string;
	opening: Cents;
	/** Дялове от разходите. */
	charged: Cents;
	/** Вноски за фонда. */
	fund: Cents;
	/** Плащания (без сторнираните). */
	paid: Cents;
	/** Разходи, платени лично от имота (RG-12). */
	paidExpenses: Cents;
	/** Прехвърлено към бивши собственици при нулиране (RG-24): + поет дълг, − поет надплатен остатък. */
	moved: Cents;
	balance: Cents;
	/** Когато фондът се събира отделно: внесено за фонда и сметката за фонда (част от balance). */
	fundPaid: Cents;
	fundBalance: Cents;
	/** Според общата сметка на собственика (RG-33). */
	status: Status;
}

/** Сметката на един собственик: един имот или няколко, свързани с общ собственик (RG-33). */
export interface OwnerAccount {
	unitIds: string[];
	balance: Cents;
	/** Сметката без фонда и само за фонда — когато той се събира отделно. */
	upkeep: Cents;
	fund: Cents;
	/** Колко дължи общо. */
	owes: Cents;
}

/** Има ли или е имало фонд „Ремонт“. */
export const hasFund = (book: Book) => book.settings.fund.method !== 'off' || !!book.settings.fund.past?.some((p) => p.was.method !== 'off');
export const fundIsSeparate = (book: Book) => hasFund(book) && book.settings.fund.collect === 'separate';

export function ownerAccounts(book: Book, byUnit: Map<string, Account>): OwnerAccount[] {
	const groups = new Map<string, OwnerAccount>();
	const separate = fundIsSeparate(book);
	for (const u of book.units) {
		const a = byUnit.get(u.id);
		if (!a) continue;
		const k = u.owner ? `o:${u.owner}` : u.id;
		const g = groups.get(k) ?? { unitIds: [], balance: 0, upkeep: 0, fund: 0, owes: 0 };
		g.unitIds.push(u.id);
		g.balance += a.balance;
		g.fund += a.fundBalance;
		groups.set(k, g);
	}
	for (const g of groups.values()) {
		g.upkeep = g.balance - g.fund;
		g.owes = separate ? Math.max(0, -g.upkeep) + Math.max(0, -g.fund) : Math.max(0, -g.balance);
	}
	return [...groups.values()];
}

export function accounts(book: Book, charges: Charge[] = chargesNow(book), today: Date = new Date()): Map<string, Account> {
	const out = new Map<string, Account>();
	for (const u of book.units) {
		out.set(u.id, { unitId: u.id, opening: u.opening, charged: 0, fund: 0, paid: 0, paidExpenses: 0, moved: 0, balance: 0, fundPaid: 0, fundBalance: 0, status: 'paid' });
	}
	for (const c of charges) {
		const a = out.get(c.unitId);
		if (!a) continue;
		if (c.source === 'fund') a.fund += c.amount;
		else a.charged += c.amount;
	}
	for (const p of book.payments) {
		const a = out.get(p.unitId);
		if (a && !p.reversed) {
			a.paid += p.amount;
			if (p.forFund) a.fundPaid += p.amount;
		}
	}
	for (const e of book.expenses) {
		if (e.paid.from === 'unit') {
			const a = out.get(e.paid.unitId);
			if (a) a.paidExpenses += e.amount;
		}
	}
	for (const o of book.ownerChanges) {
		const a = out.get(o.unitId);
		if (a && o.mode === 'reset') {
			a.moved -= o.balance;
			a.fundBalance -= o.fundPart ?? 0;
		}
	}
	const separate = fundIsSeparate(book);
	for (const a of out.values()) {
		a.balance = a.opening + a.paid + a.paidExpenses - a.charged - a.fund + a.moved;
		a.fundBalance = separate ? a.fundBalance + a.fundPaid - a.fund : 0;
	}
	const now = monthOf(today);
	const units = new Map(book.units.map((u) => [u.id, unitAt(u, now)]));
	for (const g of ownerAccounts(book, out)) {
		for (const id of g.unitIds) {
			const a = out.get(id)!;
			const exempt = !!units.get(id)?.exempt;
			// Освободен имот остава „Освободен“, ако дългът е от друг имот на същия собственик.
			a.status = g.owes > 0 && !(exempt && a.balance >= 0) ? 'owes' : exempt ? 'exempt' : 'paid';
		}
	}
	return out;
}

/** Парите при всеки държател (RG-10, RG-20). Сборът е касата. */
export function cashByHolder(book: Book): Map<string, Cents> {
	const st = book.settings;
	const out = new Map<string, Cents>(holdersOf(st).map((h) => [h.id, 0]));
	const add = (id: string | undefined, v: Cents) => {
		const k = holderOrFirst(st, id);
		out.set(k, (out.get(k) ?? 0) + v);
	};
	add(st.openingHolder, st.openingCash);
	for (const p of book.payments) if (!p.reversed) add(p.holder, p.amount);
	for (const e of book.expenses) if (e.paid.from !== 'unit' && !e.unpaid) add(e.paid.holder, -e.amount);
	for (const i of book.incomes) add(i.holder, i.amount);
	for (const t of book.transfers) {
		add(t.from, -t.amount);
		add(t.to, t.amount);
	}
	// Уредена сметка на бивш собственик: той е платил дълга (+) или ние сме му върнали (−).
	for (const o of book.ownerChanges) if (o.mode === 'reset' && o.settled) add(o.settled.holder, -o.balance);
	return out;
}

/** Каса (RG-10): всички пари на входа, у когото и да са. */
export function cashOnHand(book: Book): Cents {
	let sum = 0;
	for (const v of cashByHolder(book).values()) sum += v;
	return sum;
}

/** Сметки на бивши собственици (RG-24): + надплатено (дължим му), − дълг. */
export interface FormerAccount {
	change: OwnerChange;
	unit?: Unit;
	balance: Cents;
}

export function formerAccounts(book: Book): FormerAccount[] {
	return book.ownerChanges
		.filter((o) => o.mode === 'reset' && o.balance !== 0)
		.map((o) => ({ change: o, unit: book.units.find((u) => u.id === o.unitId), balance: o.settled ? 0 : o.balance }));
}

const lastDay = (year: number, month: number) => lastDayOf(`${year}-${String(month).padStart(2, '0')}`);

export type AnnualState = 'none' | 'paid' | 'pending' | 'late';

export interface AnnualStatus {
	year: number;
	/** Очаквана сума; 0 — имотът не дължи годишна вноска. */
	expected: Cents;
	/** Внесено през годината: плащания + разходи, платени лично. */
	paid: Cents;
	/** Краен срок: "2027-06-30". */
	due: string;
	state: AnnualState;
}

/**
 * Годишна вноска (RG-23): очаквана сума, не начисление. Не влиза в личната сметка
 * и не прави имота червен. Следи се дали през годината имотът е внесъл поне толкова.
 * „Не се знае“ се брои като обитаван.
 */
export function annualStatus(book: Book, current: Unit, year: number, today: string): AnnualStatus {
	const a = book.settings.annual;
	const due = lastDay(year, a?.dueMonth ?? 6);
	// Както е имотът сега, а за минала година — както е бил на срока.
	const unit = unitAt(current, monthOf(today < due ? today : due));
	const none: AnnualStatus = { year, expected: 0, paid: 0, due, state: 'none' };
	if (!a || !unit.participates || unit.exempt || (a.onlyKinds?.length && !a.onlyKinds.includes(unit.kind))) return none;
	if (book.settings.startMonth > due.slice(0, 7)) return none;
	const expected = unit.occupancy === 'empty' ? a.empty : a.occupied;
	if (expected <= 0) return none;
	const y = String(year);
	let paid = 0;
	// Отделно събираният фонд не е част от годишната вноска (RG-35).
	const separate = fundIsSeparate(book);
	for (const p of book.payments) if (p.unitId === unit.id && !p.reversed && (p.forYear ?? Number(p.date.slice(0, 4))) === year && !(separate && p.forFund)) paid += p.amount;
	for (const e of book.expenses) if (e.paid.from === 'unit' && e.paid.unitId === unit.id && e.month.startsWith(y)) paid += e.amount;
	const state: AnnualState = paid >= expected ? 'paid' : today > due ? 'late' : 'pending';
	return { year, expected, paid, due, state };
}

export interface AnnualSummary {
	year: number;
	due: string;
	/** Имоти, които дължат годишна вноска. */
	total: number;
	paid: number;
	pending: number;
	late: number;
	byUnit: Map<string, AnnualStatus>;
}

export function annualSummary(book: Book, year: number, today: string): AnnualSummary | null {
	if (!book.settings.annual) return null;
	const byUnit = new Map<string, AnnualStatus>();
	const sum: AnnualSummary = { year, due: lastDay(year, book.settings.annual.dueMonth), total: 0, paid: 0, pending: 0, late: 0, byUnit };
	for (const u of book.units) {
		const st = annualStatus(book, u, year, today);
		byUnit.set(u.id, st);
		if (st.state === 'none') continue;
		sum.total++;
		sum[st.state]++;
	}
	return sum.total ? sum : null;
}

/** Колко от участващите имоти са платили и колко дължат (RG-25). Освободените не се броят. */
export interface PaidShare {
	paid: number;
	owes: number;
	total: number;
	/** Процент платили, закръглен до цяло. */
	paidPct: number;
}

export function paidShare(book: Book, byUnit: Map<string, Account>, today: Date = new Date()): PaidShare {
	let paid = 0;
	let owes = 0;
	for (const u of book.units.map((x) => unitAt(x, monthOf(today)))) {
		if (!u.participates || u.exempt) continue;
		if (byUnit.get(u.id)?.status === 'owes') owes++;
		else paid++;
	}
	const total = paid + owes;
	return { paid, owes, total, paidPct: total ? Math.round((paid / total) * 100) : 100 };
}

/** Фонд „Ремонт“ (RG-11, RG-35): колко е събрано наистина, а не само начислено. */
export interface FundState {
	/** Събрано преди първия месец. */
	opening: Cents;
	/** Начислено на имотите. */
	charged: Cents;
	/** От начисленото: внесено и още дължимо. */
	collected: Cents;
	missing: Cents;
	/** Други приходи, насочени към фонда (RG-51). */
	other: Cents;
	/** Разходи, платени от фонда. */
	spent: Cents;
	/** Парите във фонда сега: opening + collected + other − spent. */
	inHand: Cents;
}

/**
 * Включен фонд: внесеното покрива първо поддръжката, после фонда — недостигът е за сметка на фонда.
 * Отделен фонд: събрано е точно това, което е платено за фонда.
 */
export function fundState(book: Book, byUnit: Map<string, Account> = accounts(book)): FundState {
	const separate = fundIsSeparate(book);
	const opening = book.settings.fund.opening ?? 0;
	const spent = book.expenses.reduce((s, e) => s + (e.paid.from === 'fund' && !e.unpaid ? e.amount : 0), 0);
	let charged = 0;
	let collected = 0;
	let missing = 0;
	for (const a of byUnit.values()) charged += a.fund;
	// Неуреден дълг на бивш собственик също е несъбран.
	const former = new Map<string, Cents>();
	for (const o of book.ownerChanges) {
		if (o.mode !== 'reset') continue;
		if (separate) {
			if (o.settled) collected -= o.fundPart ?? 0;
			else missing += Math.max(0, -(o.fundPart ?? 0));
		} else if (!o.settled && o.balance < 0) former.set(o.unitId, (former.get(o.unitId) ?? 0) - o.balance);
	}
	for (const g of ownerAccounts(book, byUnit)) {
		if (separate) {
			collected += g.unitIds.reduce((s, id) => s + byUnit.get(id)!.fundPaid, 0);
			missing += Math.max(0, -g.fund);
		} else {
			const due = g.unitIds.reduce((s, id) => s + byUnit.get(id)!.fund, 0);
			const debt = Math.max(0, -g.balance) + g.unitIds.reduce((s, id) => s + (former.get(id) ?? 0), 0);
			missing += Math.min(due, debt);
		}
	}
	if (!separate) collected = charged - missing;
	const other = book.incomes.reduce((s, i) => s + (i.toFund ? i.amount : 0), 0);
	return { opening, charged, collected, missing, other, spent, inHand: opening + collected + other - spent };
}

/** Чии са парите в касата (RG-52). Сборът е точно касата: ahead − owes + fund + former + waiting − prepaid + common. */
export interface CashOwners {
	/** Платено напред от имотите. */
	ahead: Cents;
	/** Още дължат. */
	owes: Cents;
	/** Фондът, заедно с дължимото за него (то е в owes). */
	fund: Cents;
	/** Неуредени сметки на бивши собственици: + за връщане, − дълг. */
	former: Cents;
	/** За сметки, които са разделени, но още не са платени. */
	waiting: Cents;
	/** Вече платено за месеци, които не са започнали: ще се раздели между имотите тогава (RG-169). */
	prepaid: Cents;
	/** Общи пари: от началото и други приходи, минус поетото от касата. */
	common: Cents;
}

/** upTo: до кой месец са дяловете в byUnit. */
export function cashOwners(book: Book, byUnit: Map<string, Account>, upTo: Month = monthOf(new Date())): CashOwners {
	let ahead = 0;
	let owes = 0;
	for (const a of byUnit.values()) {
		if (a.balance > 0) ahead += a.balance;
		else owes -= a.balance;
	}
	const f = fundState(book, byUnit);
	const fund = f.opening + f.charged + f.other - f.spent;
	const former = formerAccounts(book).reduce((s, x) => s + x.balance, 0);
	const split = book.expenses.filter((e) => e.paid.from !== 'fund');
	const waiting = split.reduce((s, e) => s + (e.unpaid && e.month <= upTo ? e.amount : 0), 0);
	const prepaid = split.reduce((s, e) => s + (!e.unpaid && e.month > upTo ? e.amount : 0), 0);
	return { ahead, owes, fund, former, waiting, prepaid, common: cashOnHand(book) - ahead + owes - fund - former - waiting + prepaid };
}

/** Ред от плащане: имот, сума, само за фонда или не. */
export interface PayLine {
	unitId: string;
	amount: Cents;
	forFund?: boolean;
}

/**
 * Разделя една сума между имотите на собственика (RG-33): първо дълговете за поддръжка,
 * после за отделно събиран фонд; остатъкът отива към избрания имот.
 */
export function splitForOwner(book: Book, byUnit: Map<string, Account>, unitId: string, total: Cents): PayLine[] {
	const g = ownerAccounts(book, byUnit).find((x) => x.unitIds.includes(unitId));
	if (!g) return [];
	const ids = [unitId, ...g.unitIds.filter((id) => id !== unitId)];
	const lines = new Map<string, PayLine>();
	let left = total;
	const put = (id: string, amount: Cents, forFund: boolean) => {
		if (amount <= 0) return;
		const k = `${id}|${forFund}`;
		const l = lines.get(k) ?? { unitId: id, amount: 0, forFund: forFund || undefined };
		l.amount += amount;
		lines.set(k, l);
		left -= amount;
	};
	for (const id of ids) {
		const a = byUnit.get(id)!;
		put(id, Math.min(left, Math.max(0, -(a.balance - a.fundBalance))), false);
	}
	for (const id of ids) put(id, Math.min(left, Math.max(0, -byUnit.get(id)!.fundBalance)), true);
	put(unitId, left, false);
	return [...lines.values()];
}

/** Сметки, които още не са платени (RG-40). */
export const unpaidExpenses = (book: Book): Expense[] => book.expenses.filter((e) => e.unpaid);

/** Записите на една сметка: един, а когато е за няколко месеца — по един за всеки (RG-169). */
export const partsOf = (book: Book, e: Expense): Expense[] => (e.span ? book.expenses.filter((x) => x.span?.id === e.span!.id).sort((a, b) => a.month.localeCompare(b.month)) : [e]);
/** По един запис за всяка сметка: за няколко месеца се взима първият. */
export const wholeBills = (list: Expense[]): Expense[] => list.filter((e, i) => !e.span || list.findIndex((x) => x.span?.id === e.span!.id) === i);
/** Цялата сума на сметката. */
export const billTotal = (e: Expense): Cents => e.span?.total ?? e.amount;

export function expensesByMonth(book: Book): Map<Month, Cents> {
	const out = new Map<Month, Cents>();
	for (const e of [...book.expenses].sort((a, b) => a.month.localeCompare(b.month))) {
		out.set(e.month, (out.get(e.month) ?? 0) + e.amount);
	}
	return out;
}

export interface Issue {
	text: string;
	/** Липсват идеални части — за да може импортът да го каже веднъж, а не за всеки месец. */
	missingParts?: boolean;
}

/** Проверки за целостта: сборът на дяловете = разхода; разходи без участници. */
export function checks(book: Book, month?: Month, today: Date = new Date()): Issue[] {
	const issues: Issue[] = [];
	const cats = new Map(book.categories.map((c) => [c.id, c]));
	const names = (us: Unit[]) => (us.length > 8 ? `${us.slice(0, 8).map((u) => low(unitName(u))).join(', ')} и още ${us.length - 8}` : us.map((u) => low(unitName(u))).join(', '));
	const now = month ?? monthOf(today);
	const fund = fundAt(book.settings, now);
	if (fund.method === 'idealParts') {
		const none = fundUnits(book, now).filter((u) => !u.idealPart);
		if (none.length) issues.push({ text: `Фонд „Ремонт“ се дели по идеални части, а без въведени са ${names(none)}. ${fund.floor ? 'Дотогава плащат законовия минимум.' : 'Делът им се плаща от другите.'}`, missingParts: true });
	}
	// Една и съща бележка за много месеци е един ред (RG-160).
	const seen = new Map<string, { months: Set<Month>; text: (when: string) => string; missingParts?: boolean }>();
	const note = (id: string, m: Month, text: (when: string) => string, missingParts?: boolean) => void (seen.get(id) ?? seen.set(id, { months: new Set(), text, missingParts }).get(id)!).months.add(m);
	for (const e of book.expenses.filter((x) => !month || x.month === month)) {
		const current = cats.get(e.categoryId);
		const cat = current && categoryAt(current, e.month);
		if (!cat) {
			note('без категория', e.month, (when) => `Разход без категория (${when}).`);
			continue;
		}
		const closed = book.closures.some((c) => c.month === e.month);
		// Платеното от фонда не се дели, затова и в приключен месец няма какво да липсва.
		if (cat.method === 'none' || e.paid.from === 'fund') continue;
		if (cat.method === 'idealParts' && !closed) {
			const all = sharers(book, e, cat).map((x) => x.unit);
			const none = all.filter((u) => !u.idealPart);
			if (none.length && none.length < all.length) note(`${cat.id}|части|${names(none)}`, e.month, (when) => `„${cat.name}“ (${when}): без идеални части са ${names(none)}. Делът им се плаща от другите.`, true);
		}
		const sum = chargesForMonth(book, e.month)
			.filter((c) => c.expenseId === e.id)
			.reduce((s, c) => s + c.amount, 0);
		if (sum === 0) note(`${cat.id}|никой`, e.month, (when) => `„${cat.name}“ (${when}) няма участващи имоти — плаща се само от касата. Кой я плаща, се избира в „Сметки“ при категориите и правилата.`);
		else if (sum !== e.amount) note(`${cat.id}|сбор`, e.month, (when) => `„${cat.name}“ (${when}): дяловете не се връзват със сумата.`);
	}
	for (const x of seen.values()) issues.push({ text: x.text(monthsText([...x.months])), ...(x.missingParts ? { missingParts: true } : {}) });
	return issues;
}

export function summarize(book: Book, today: Date = new Date()) {
	const charges = chargesNow(book, today);
	const byUnit = accounts(book, charges, today);
	const list = [...byUnit.values()];
	const owing = list.filter((a) => a.status === 'owes');
	const owners = ownerAccounts(book, byUnit);
	return {
		charges,
		accounts: byUnit,
		cash: cashOnHand(book),
		/** Поето от касата тази година (RG-45). */
		cashShare: cashShare(charges.filter((c) => c.month.startsWith(String(today.getFullYear())))),
		cashByHolder: cashByHolder(book),
		share: paidShare(book, byUnit, today),
		former: formerAccounts(book),
		whose: cashOwners(book, byUnit, monthOf(today)),
		fund: fundState(book, byUnit),
		owners,
		owingCount: owing.length,
		owingTotal: owners.reduce((s, g) => s + g.owes, 0),
		paidCount: list.filter((a) => a.status === 'paid').length,
		exemptCount: list.filter((a) => a.status === 'exempt').length,
		byMonth: expensesByMonth(book)
	};
}
