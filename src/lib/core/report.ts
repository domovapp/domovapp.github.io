/**
 * Месечният отчет на входа по образеца към чл. 23, ал. 1, т. 3а от ЗУЕС (RG-50) и извлечението за
 * всеки имот (RG-53). Всичко се смята от книгата, каквато е била в края на месеца.
 */
import { accounts, allCharges, cashOnHand, chargesForMonth, fundIsSeparate, fundState, hasFund, inScope, type Account } from './ledger.ts';
import { formatEur, type Cents } from './money.ts';
import { addMonths, lastDayOf, monthOf, monthRange, monthsText } from './months.ts';
import { isClosed } from './ops.ts';
import { fundAt } from './timeline.ts';
import type { Book, Category, Expense, IncomeKind, Month, Payment, ReportGroup, Unit } from './types.ts';
import { entranceFull, entranceName } from './names.ts';

/** Приходите в образеца. I и II са вноските на имотите. */
const INCOME_ROWS: Array<[string, string, IncomeKind | null]> = [
	['I', 'Приходи от вноски за управление и поддържане на общите части', null],
	['II', 'Приходи във фонд „Ремонт и обновяване“', null],
	['III', 'Приходи от отдаване под наем на общи части', 'rent'],
	['IV', 'Приходи от поставени рекламни и технически съоръжения върху сградата', 'ads'],
	['V', 'Приходи от общински, държавен или европейски бюджет, безвъзмездна помощ и субсидии', 'grant'],
	['VI', 'Приходи от средства, взети на кредит', 'loan'],
	['VII', 'Приходи от ВЕИ инсталации', 'energy'],
	['VIII', 'Приходи от дарения в полза на етажната собственост', 'donation'],
	['IX', 'Други приходи', 'other']
];

/** Разходите в образеца: раздел, име, точки. */
const EXPENSE_ROWS: Array<[string, string, Array<[ReportGroup, string]>]> = [
	['I', 'Разходи за управление на етажната собственост', [
		['1.1', 'Възнаграждение на управителен съвет (управител)'],
		['1.2', 'Възнаграждение на контролен съвет (контрольор)'],
		['1.3', 'Възнаграждение на касиер'],
		['1.4', 'Възнаграждение на професионален управител'],
		['1.5', 'Консумативни материали за управлението']
	]],
	['II', 'Разходи за поддържане на общите части на сградата', [
		['2.1', 'Почистване на общите части'],
		['2.2', 'Абонаментно поддържане на асансьор'],
		['2.3', 'Електрическа енергия в общите части'],
		['2.4', 'Водоснабдяване в общите части'],
		['2.5', 'Дезинсекция и дератизация'],
		['2.6', 'Озеленяване и поддържане на междублоковото пространство'],
		['2.7', 'Други разходи за поддържане']
	]],
	['III', 'Разходи за ремонт, обновяване и поддържане на общи части', [
		['3.1', 'Необходим ремонт'],
		['3.2', 'Неотложен ремонт'],
		['3.3', 'Основно обновяване'],
		['3.4', 'Преустройство на общи части'],
		['3.5', 'Подмяна на общи инсталации'],
		['3.6', 'Полезни разходи']
	]],
	['IV', 'Разходи за предоставени услуги', [
		['4.1', 'Юридически услуги'],
		['4.2', 'Консултантски услуги'],
		['4.3', 'Съдебни производства'],
		['4.4', 'Банкови такси']
	]],
	['V', 'Други разходи', [['5', 'Други разходи']]]
];

/** За избор в категорията: „II.3 Електрическа енергия…“. */
export const GROUP_LABEL = Object.fromEntries(EXPENSE_ROWS.flatMap(([no, , rows]) => rows.map(([id, label]) => [id, `${no}${id.includes('.') ? id.slice(1) : ''}. ${label}`]))) as Record<ReportGroup, string>;

const GUESS: Array<[RegExp, ReportGroup]> = [
	[/контрол/, '1.2'],
	[/касиер/, '1.3'],
	[/възнагр|домоуправ|управител/, '1.1'],
	[/банк/, '4.4'],
	[/юрид|адвокат|нотар/, '4.1'],
	[/съд(?!ов)/, '4.3'],
	[/консулт|счетовод/, '4.2'],
	[/дезинс|дератиз|обезпаразит|гризач|хлебарк/, '2.5'],
	[/озелен|градин|косене|междублок/, '2.6'],
	[/почист|хигиен|препарат/, '2.1'],
	[/неотлож|авари/, '3.2'],
	[/саниран|обновяван/, '3.3'],
	[/асансьор.*(поддр|подр|преглед|регистр|абонам|ремонт)|(поддр|подр|преглед|регистр|абонам|ремонт).*асансьор/, '2.2'],
	[/(^|[^\p{L}])(ток|ел|електр\p{L}*)($|[^\p{L}])/u, '2.3'],
	[/асансьор/, '2.2'],
	[/вода|водосн|вик/, '2.4'],
	[/ремонт|покрив|фасад/, '3.1'],
	[/^друг/, '5']
];
export const guessGroup = (name: string): ReportGroup => GUESS.find(([re]) => re.test(name.toLowerCase()))?.[1] ?? '2.7';
export const groupOf = (c: Pick<Category, 'name' | 'group'>): ReportGroup => c.group ?? guessGroup(c.name);

/** Кога парите за сметката са излезли; null — още не са. */
export const paidDate = (e: Expense): string | null => (e.unpaid ? null : (e.paidOn ?? lastDayOf(e.month)));

/** Книгата, каквато е била в края на месеца: без по-късните записи, а платеното по-късно още чака. */
export function snapshot(book: Book, month: Month): Book {
	const end = lastDayOf(month);
	const until = <T extends { date: string }>(list: T[]) => list.filter((x) => x.date <= end);
	return {
		...book,
		payments: until(book.payments),
		transfers: until(book.transfers),
		incomes: until(book.incomes),
		ownerChanges: until(book.ownerChanges).map((o) => (o.settled && o.settled.date > end ? { ...o, settled: undefined } : o)),
		expenses: book.expenses
			.filter((e) => e.month <= month || (paidDate(e) ?? '9') <= end)
			.map((e) => ((paidDate(e) ?? '9') > end ? { ...e, unpaid: true, paidOn: undefined } : e))
	};
}
const accountsAt = (snap: Book, month: Month) => accounts(snap, allCharges(snap, month), new Date(`${lastDayOf(month)}T12:00:00`));

export interface ReportLine {
	text: string;
	amount: Cents;
}
export interface ReportRow {
	no: string;
	label: string;
	amount: Cents;
	lines: ReportLine[];
	note?: 'fundIncluded';
}
export interface ReportSection extends Omit<ReportRow, 'lines' | 'note'> {
	rows: ReportRow[];
}

export interface MonthReport {
	month: Month;
	closed: boolean;
	income: ReportRow[];
	incomeTotal: Cents;
	expenses: ReportSection[];
	expenseTotal: Cents;
	/** Колко се отделя за фонда от вноските, когато е включен в тях. */
	setAside: Cents;
	/** start + incomeTotal − expenseTotal + notPaid − earlier = end. */
	cash: { start: Cents; end: Cents; notPaid: Cents; earlier: Cents };
	/** Парите във фонда в началото и в края. null — няма фонд. */
	fund: { start: Cents; end: Cents } | null;
}

const sum = (list: Array<{ amount: Cents }>) => list.reduce((s, x) => s + x.amount, 0);
const inMonth = (iso: string | null, m: Month) => !!iso && monthOf(iso) === m;

/** „част от 60,00 € за януари–март 2027 г.“ — когато сметката е за няколко месеца (RG-169). */
export const spanText = (e: Pick<Expense, 'span'>): string => (e.span ? `част от ${formatEur(e.span.total)} за ${monthsText(monthRange(e.span.from, e.span.to))}` : '');

/** Името на сметката: категория, за кого е и за кой период. В документ входът е с цяла дума (entranceFull). */
export function billName(book: Book, e: Expense, entrance = entranceName): string {
	const cat = book.categories.find((c) => c.id === e.categoryId)?.name ?? 'Разход';
	const scope = e.scope;
	const where = scope.level === 'entrance' ? entrance(book.entrances.find((x) => x.id === scope.id)) : scope.level === 'building' ? book.buildings.find((x) => x.id === scope.id)?.name : '';
	return [cat, [where, e.period, spanText(e)].filter(Boolean).join(', ')].filter(Boolean).join(' — ');
}

export function monthReport(book: Book, month: Month): MonthReport {
	const before = snapshot(book, addMonths(month, -1));
	const after = snapshot(book, month);
	const pays = book.payments.filter((p) => !p.reversed && inMonth(p.date, month));
	const bills = book.expenses.filter((e) => e.month === month);
	const separate = fundIsSeparate(book);
	const settled = book.ownerChanges.filter((o) => o.mode === 'reset' && o.settled && inMonth(o.settled.date, month));

	const upkeep: ReportLine[] = [{ text: 'Вноски от имотите', amount: sum(pays.filter((p) => !(separate && p.forFund))) }];
	// Записи от v0.2: съсед е платил сметката вместо вноска.
	const own = sum(book.expenses.filter((e) => e.paid.from === 'unit' && inMonth(paidDate(e), month)));
	if (own) upkeep.push({ text: 'Сметки, платени лично от съсед вместо вноска', amount: own });
	const debts = settled.reduce((s, o) => s + Math.max(0, -o.balance), 0);
	const income: ReportRow[] = INCOME_ROWS.map(([no, label, kind]) => {
		const other = book.incomes.filter((i) => inMonth(i.date, month));
		let lines: ReportLine[];
		if (no === 'I') lines = upkeep;
		else if (no === 'II') lines = [{ text: 'Вноски от имотите', amount: separate ? sum(pays.filter((p) => p.forFund)) : 0 }, ...other.filter((i) => i.toFund).map((i) => ({ text: i.note || INCOME[i.kind], amount: i.amount }))];
		else lines = other.filter((i) => i.kind === kind && !i.toFund).map((i) => ({ text: i.note || INCOME[i.kind], amount: i.amount }));
		if (no === 'IX' && debts) lines.push({ text: 'Платени стари задължения от бивши собственици', amount: debts });
		lines = lines.filter((l) => l.amount);
		return { no, label, amount: sum(lines), lines };
	});
	const setAside = !separate && fundAt(book.settings, month).method !== 'off' ? sum(chargesForMonth(book, month).filter((c) => c.source === 'fund')) : 0;
	if (setAside) income[1].note = 'fundIncluded';

	const refunds = settled.reduce((s, o) => s + Math.max(0, o.balance), 0);
	const cats = new Map(book.categories.map((c) => [c.id, c]));
	const expenses: ReportSection[] = EXPENSE_ROWS.map(([no, label, rows]) => {
		const list = rows.map(([id, name]): ReportRow => {
			const lines = bills.filter((e) => groupOf(cats.get(e.categoryId) ?? { name: '' }) === id).map((e) => ({ text: billName(book, e, entranceFull), amount: e.amount }));
			if (id === '5' && refunds) lines.push({ text: 'Върнати надплатени суми на бивши собственици', amount: refunds });
			return { no: id.includes('.') ? id.slice(2) : '', label: name, amount: sum(lines), lines };
		});
		return { no, label, amount: sum(list), rows: list };
	});

	const fundAtEnd = (snap: Book, m: Month) => fundState(snap, accountsAt(snap, m)).inHand;
	return {
		month,
		closed: isClosed(book, month),
		income,
		incomeTotal: sum(income),
		expenses,
		expenseTotal: sum(expenses),
		setAside,
		cash: {
			start: cashOnHand(before),
			end: cashOnHand(after),
			notPaid: sum(bills.filter((e) => !inMonth(paidDate(e), month))),
			earlier: sum(book.expenses.filter((e) => e.month !== month && inMonth(paidDate(e), month)))
		},
		fund: hasFund(book) ? { start: fundAtEnd(before, addMonths(month, -1)), end: fundAtEnd(after, month) } : null
	};
}

export const INCOME: Record<IncomeKind, string> = {
	rent: 'Наем от общи части',
	ads: 'Реклама или техническо съоръжение',
	grant: 'Субсидия или безвъзмездна помощ',
	loan: 'Кредит',
	energy: 'ВЕИ инсталация',
	donation: 'Дарение',
	other: 'Друг приход'
};

export interface StatementBill {
	id: string;
	name: string;
	/** Цялата сметка. */
	total: Cents;
	/** Дял по имоти; без запис — не участва. */
	shares: Map<string, { amount: Cents; weight: number; totalWeight: number }>;
	fromFund: boolean;
}

/** Извлечение за месеца: един имот или всички имоти на един собственик (RG-33). */
export interface Statement {
	units: Unit[];
	bills: StatementBill[];
	/** Вноска за фонда по имоти. */
	fund: Map<string, Cents>;
	payments: Payment[];
	opening: Cents;
	charged: Cents;
	paid: Cents;
	/** Прехвърлено към бивш собственик през месеца. */
	moved: Cents;
	/** opening − charged + paid + moved. */
	closing: Cents;
	byUnit: Map<string, Account>;
}

export function statements(book: Book, month: Month): Statement[] {
	const prev = addMonths(month, -1);
	const before = accountsAt(snapshot(book, prev), prev);
	const after = accountsAt(snapshot(book, month), month);
	const charges = chargesForMonth(book, month);
	const bills = book.expenses.filter((e) => e.month === month);
	const groups = new Map<string, Unit[]>();
	for (const u of book.units) {
		const k = u.owner ? `o:${u.owner}` : u.id;
		groups.set(k, [...(groups.get(k) ?? []), u]);
	}
	return [...groups.values()].map((units) => {
		const ids = new Set(units.map((u) => u.id));
		const total = (f: (now: Account, was: Account) => Cents) => units.reduce((s, u) => s + f(after.get(u.id)!, before.get(u.id)!), 0);
		return {
			units,
			bills: bills
				.filter((e) => units.some((u) => inScope(book, u, e.scope)))
				.map((e) => ({ id: e.id, name: billName(book, e, entranceFull), total: e.amount, fromFund: e.paid.from === 'fund', shares: new Map(charges.filter((c) => c.expenseId === e.id && ids.has(c.unitId)).map((c) => [c.unitId, { amount: c.amount, weight: c.weight, totalWeight: c.totalWeight }])) })),
			fund: new Map(charges.filter((c) => c.source === 'fund' && ids.has(c.unitId)).map((c) => [c.unitId, c.amount])),
			payments: book.payments.filter((p) => ids.has(p.unitId) && !p.reversed && inMonth(p.date, month)),
			opening: total((_, was) => was.balance),
			charged: total((now, was) => now.charged + now.fund - was.charged - was.fund),
			paid: total((now, was) => now.paid + now.paidExpenses - was.paid - was.paidExpenses),
			moved: total((now, was) => now.moved - was.moved),
			closing: total((now) => now.balance),
			byUnit: after
		};
	});
}
