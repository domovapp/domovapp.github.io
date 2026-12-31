/**
 * Книгата като таблица за цяла година (RG-54): приходи и разходи по месеци и имоти по месеци.
 * Числата са същите като в месечния отчет и в извлеченията.
 */
import { accounts, chargesNow, lastMonth, type Status } from './ledger.ts';
import type { Cents } from './money.ts';
import { lastDayOf, monthOf, monthRange } from './months.ts';
import { monthReport, snapshot } from './report.ts';
import { CASH_SHARE, type Book, type Month } from './types.ts';

/** Последният месец, за който има нещо: сметка, плащане, приход или днешният. */
function lastUsed(book: Book, today: Date): Month {
	const dated = [...book.payments, ...book.incomes, ...book.ownerChanges].map((x) => monthOf(x.date));
	return dated.reduce((a, b) => (b > a ? b : a), lastMonth(book, today));
}

/** Годините, за които има таблица, най-новата първа. */
export function tableYears(book: Book, today: Date = new Date()): number[] {
	const from = Number(book.settings.startMonth.slice(0, 4));
	const to = Number(lastUsed(book, today).slice(0, 4));
	return Array.from({ length: to - from + 1 }, (_, i) => to - i);
}

export function tableMonths(book: Book, year: number, today: Date = new Date()): Month[] {
	const start = book.settings.startMonth;
	const last = lastUsed(book, today);
	return monthRange([`${year}-01`, start].sort()[1], [`${year}-12`, last].sort()[0]);
}

const total = (list: Cents[]) => list.reduce((s, x) => s + x, 0);

export interface SumRow {
	label: string;
	/** По месеци, в реда на months. */
	values: Cents[];
	/** За годината: сбор, а за касата и фонда — началото или края ѝ. */
	total: Cents;
}

/** start + incomeTotal − expenseTotal + notPaid − earlier = end, за всеки месец и за годината. */
export interface SummaryTable {
	year: number;
	months: Month[];
	start: SumRow;
	income: SumRow[];
	incomeTotal: SumRow;
	expenses: SumRow[];
	expenseTotal: SumRow;
	/** Сметки за месеца, които не са платени в него. */
	notPaid: SumRow;
	/** Платени през месеца сметки за друг месец. */
	earlier: SumRow;
	end: SumRow;
	/** Парите във фонда в края. null — няма фонд. */
	fund: SumRow | null;
}

const INCOME_NAME: Record<string, string> = {
	I: 'Вноски от имотите',
	II: 'Във фонд „Ремонт“',
	III: 'Наем от общи части',
	IV: 'Реклама и съоръжения',
	V: 'Субсидии и помощи',
	VI: 'Кредит',
	VII: 'ВЕИ инсталация',
	VIII: 'Дарения',
	IX: 'Други приходи'
};

export function summaryTable(book: Book, year: number, today: Date = new Date()): SummaryTable {
	const months = tableMonths(book, year, today);
	const reports = months.map((m) => monthReport(book, m));
	const row = (label: string, at: (r: (typeof reports)[number]) => Cents): SumRow => {
		const values = reports.map(at);
		return { label, values, total: total(values) };
	};
	const used = (r: SumRow) => r.values.some((v) => v !== 0);
	const bills = (m: Month, is: (categoryId: string) => boolean = () => true) => total(book.expenses.filter((e) => e.month === m && is(e.categoryId)).map((e) => e.amount));
	const known = new Set(book.categories.map((c) => c.id));

	const start = row('В касата в началото', (r) => r.cash.start);
	start.total = start.values[0] ?? 0;
	const end = row('В касата в края', (r) => r.cash.end);
	end.total = end.values.at(-1) ?? 0;
	const fund = reports.some((r) => r.fund) ? row('От тях във фонд „Ремонт“', (r) => r.fund?.end ?? 0) : null;
	if (fund) fund.total = fund.values.at(-1) ?? 0;
	return {
		year,
		months,
		start,
		income: Object.entries(INCOME_NAME).map(([no, label]) => row(label, (r) => r.income.find((x) => x.no === no)?.amount ?? 0)).filter(used),
		incomeTotal: row('Всичко приходи', (r) => r.incomeTotal),
		expenses: [
			...book.categories.map((c) => row(c.name, (r) => bills(r.month, (id) => id === c.id))),
			row('Без категория', (r) => bills(r.month, (id) => !known.has(id))),
			row('Върнати на бивши собственици', (r) => r.expenseTotal - bills(r.month))
		].filter(used),
		expenseTotal: row('Всичко разходи', (r) => r.expenseTotal),
		notPaid: row('Неплатени през същия месец', (r) => r.cash.notPaid),
		earlier: row('Платени за други месеци', (r) => r.cash.earlier),
		end,
		fund
	};
}

/** opening − charged + paid + moved = closing. */
export interface UnitYear {
	unitId: string;
	opening: Cents;
	/** Дял от сметките и фонда по месеци. */
	values: Cents[];
	charged: Cents;
	paid: Cents;
	/** Прехвърлено към бивш собственик през годината. */
	moved: Cents;
	closing: Cents;
	status: Status;
}

export interface UnitTable {
	year: number;
	months: Month[];
	rows: UnitYear[];
	/** Поето от касата по месеци (RG-45). */
	cash: Cents[];
}

export function unitTable(book: Book, year: number, today: Date = new Date()): UnitTable {
	const months = tableMonths(book, year, today);
	const charges = chargesNow(book, today);
	const at = (y: number) => {
		const end = `${y}-12`;
		const day = lastDayOf(end);
		const now = new Date(`${day}T12:00:00`);
		return accounts(snapshot(book, end), charges.filter((c) => c.month <= end), now < today ? now : today);
	};
	const before = at(year - 1);
	const after = at(year);
	const cell = new Map<string, Cents>();
	for (const c of charges) cell.set(`${c.unitId}|${c.month}`, (cell.get(`${c.unitId}|${c.month}`) ?? 0) + c.amount);
	const values = (id: string) => months.map((m) => cell.get(`${id}|${m}`) ?? 0);
	return {
		year,
		months,
		cash: values(CASH_SHARE),
		rows: book.units.map((u) => {
			const was = before.get(u.id)!;
			const now = after.get(u.id)!;
			return {
				unitId: u.id,
				opening: was.balance,
				values: values(u.id),
				charged: now.charged + now.fund - was.charged - was.fund,
				paid: now.paid + now.paidExpenses - was.paid - was.paidExpenses,
				moved: now.moved - was.moved,
				closing: now.balance,
				status: now.status
			};
		})
	};
}
