/**
 * Дневник на операциите: всяка промяна е запис, който само се добавя.
 * Текущото състояние се получава, като всички записи се приложат поред.
 * Така историята е пълна (RG-17), а синхронизацията по-късно е проста.
 */
import { checkAssembly } from './assembly.ts';
import { checkHandover } from './handover.ts';
import { addMonths, lastDayOf, monthOf, todayIso } from './months.ts';
import { low, unitName } from './names.ts';
import { isIban, isPrefix, withCodes } from './paycode.ts';
import { isRef, MAX_FILES } from './files.ts';
import { voteId, voters } from './polls.ts';
export { newId } from './id.ts';
import type {
	Assembly,
	Book,
	Building,
	Category,
	Charge,
	Doc,
	DocKind,
	Entrance,
	Expense,
	Handover,
	Holder,
	Income,
	Issue,
	IssueState,
	Month,
	Movement,
	OwnerChange,
	Payment,
	Poll,
	Post,
	Ruling,
	Settings,
	Transfer,
	Unit,
	Vote
} from './types.ts';

export type Coll = 'buildings' | 'entrances' | 'units' | 'categories' | 'expenses' | 'payments' | 'transfers' | 'incomes' | 'ownerChanges' | 'movements' | 'posts' | 'polls' | 'votes' | 'rulings' | 'docs' | 'issues' | 'assemblies' | 'handovers';
type RecordOf<C extends Coll> = Book[C][number];

export type Op =
	| { t: 'init'; settings: Settings }
	| { t: 'settings'; settings: Partial<Settings> }
	| { t: 'put'; c: Coll; r: Building | Entrance | Unit | Category | Expense | Payment | Transfer | Income | OwnerChange | Movement | Post | Poll | Vote | Ruling | Doc | Issue | Assembly | Handover }
	| { t: 'del'; c: Coll; id: string; reason?: string }
	| { t: 'reverse'; id: string; reason: string; at: string }
	| { t: 'close'; month: Month; at: string; charges: Charge[] }
	| { t: 'reopen'; month: Month; at: string; reason: string };

/** Запис в историята. */
export interface Entry {
	n: number;
	at: string;
	text: string;
	/** Направено в режим „Администратор“ (RG-55). Без стойност — домоуправителят. */
	by?: 'admin';
	/** Името на човека — само за показване, дава го Domovapp Server. Не влиза в архива. */
	who?: string;
	op: Op;
}

/**
 * 2: държатели на парите, предаване, смяна на собственика (v0.3).
 * 3: общ собственик, фонд отделно или включен, етажи без категория, отваряне на месец.
 * 4: промени „от месец“, дата на разхода и неплатени сметки, вноска „за година“,
 *    контактите са извън историята.
 * 5: кой поема дела на тези, които не плащат; дял за касата в приключен месец.
 * 6: други приходи, ред в месечния отчет.
 * 7: движения по банката, кодове за плащане, цвят на сградата.
 * 8: обяви, допитвания, гласове, решения.
 * 9: документи и сигнали с файлове.
 * 10: общи събрания.
 * 11: предаване на управлението.
 * 12: фонд по идеални части с долна граница; „по живущи“ без животните.
 * 13: сметка за следващи месеци и за няколко месеца. По-стара версия би сметнала друго. Чете и старите.
 */
export const FORMAT_VERSION = 13;

/** Ако не е избрано друго, парите са у домоуправителя. */
export const DEFAULT_HOLDER: Holder = { id: 'main', name: 'Домоуправител' };

export function holdersOf(settings: Settings): Holder[] {
	return settings.holders?.length ? settings.holders : [DEFAULT_HOLDER];
}

/** Държателят на запис; без посочен — първият. */
export function holderOrFirst(settings: Settings, id?: string): string {
	return id ?? holdersOf(settings)[0].id;
}

export function emptyBook(settings: Settings): Book {
	return {
		settings,
		buildings: [],
		entrances: [],
		units: [],
		categories: [],
		expenses: [],
		payments: [],
		transfers: [],
		incomes: [],
		ownerChanges: [],
		closures: [],
		movements: [],
		posts: [],
		polls: [],
		votes: [],
		rulings: [],
		docs: [],
		issues: [],
		assemblies: [],
		handovers: [],
		payCodes: {}
	};
}

/** Най-много толкова месеца напред: повече е сгрешена година. */
const AHEAD = 24;
/**
 * Толкова месеца преди началото още се приемат пари (RG-172): книгата се прави през декември за януари, а някой плаща веднага.
 * По-ранното вече е в „Пари в касата при старта“ и „Пренесено“.
 */
const EARLY = 3;
const tooEarly = (book: Book, m: Month) => m < addMonths(book.settings.startMonth, -EARLY);
/** Парите отпреди началото са част от него: заключват се с първия месец. */
export const isLocked = (book: Book, m: Month): boolean => isClosed(book, m < book.settings.startMonth ? book.settings.startMonth : m);

/** За внасяне от файл: там запис отпреди началото вече е в началните суми и би се броил два пъти. */
export function beforeStart(book: Book | null, op: Op): string | null {
	if (!book || op.t !== 'put') return null;
	const months = [monthOfRecord(op.c, op.r), op.c === 'expenses' && (op.r as Expense).paidOn ? monthOf((op.r as Expense).paidOn!) : null];
	const m = months.find((x) => x && x < book.settings.startMonth);
	return m ? `Месецът ${m} е преди началото на воденето.` : null;
}

export function isClosed(book: Book, month: Month): boolean {
	return book.closures.some((c) => c.month === month);
}

/** Месецът, за който е записът — за проверката на заключените месеци. */
function monthOfRecord(c: Coll, rec: object): Month | null {
	const r = rec as { month?: string; date?: string };
	if (c === 'expenses' && r.month) return r.month;
	if ((c === 'payments' || c === 'transfers' || c === 'incomes' || c === 'ownerChanges') && r.date) return monthOf(r.date);
	return null;
}

/**
 * Проверява дали операцията е позволена. Връща текст на грешката или null.
 * Правилата идват от спецификацията v0.2 (RG-13…RG-16).
 * today: ако е подадено, записи с бъдеща дата или месец не се приемат (RG-36).
 */
export function check(book: Book | null, op: Op, today?: string): string | null {
	if (op.t === 'init') return book ? 'Етажната собственост вече е създадена.' : null;
	if (!book) return 'Няма етажна собственост.';

	if (op.t === 'put' || op.t === 'del') {
		const coll = (book[op.c] ?? []) as Array<{ id: string; month?: string; date?: string }>;
		const existing = coll.find((x) => x.id === (op.t === 'put' ? op.r.id : op.id));
		if (op.t === 'del' && !existing) return 'Записът не съществува.';
		// Уреждането на стара смяна на собственика се проверява по датата на уреждането (в checkRecord).
		// Плащането на стара неплатена сметка — също: променя касата сега, а не дяловете тогава (RG-40).
		const settling = op.t === 'put' && !!existing && (op.c === 'ownerChanges' || (op.c === 'expenses' && onlyPays(existing as unknown as Expense, op.r as Expense)));
		for (const rec of settling ? [] : [existing, op.t === 'put' ? op.r : undefined]) {
			const m = rec ? monthOfRecord(op.c, rec) : null;
			if (m && isLocked(book, m)) return `Месецът ${m} е приключен и не може да се променя.`;
			if (m && (op.c === 'expenses' ? m < book.settings.startMonth : tooEarly(book, m))) return `Месецът ${m} е преди началото на воденето.`;
		}
		if (today && op.t === 'put') {
			const r = op.r as { date?: string; month?: string };
			const on = (op.r as Expense).paidOn;
			// Може да се плати за следващи месеци (RG-169), но трябва да се знае кога, а далечен месец е сгрешена година.
			if (op.c === 'expenses' && r.month && r.month > monthOf(today)) {
				if (r.month > addMonths(monthOf(today), AHEAD)) return `Месецът ${r.month} е твърде напред. Проверете годината.`;
				if (!on && !(op.r as Expense).unpaid) return `Месецът ${r.month} още не е започнал. Напишете кога е платена сметката.`;
			}
			if (op.c === 'expenses' && on && on > today) return `Датата ${on.split('-').reverse().join('.')} е в бъдещето.`;
			if (op.c !== 'expenses' && r.date && r.date > today) return `Датата ${r.date.split('-').reverse().join('.')} е в бъдещето.`;
		}
		if (op.t === 'del' && op.c === 'payments') return 'Плащане не се изтрива — сторнира се с причина.';
		if (op.t === 'put' && op.c === 'payments' && existing) return 'Плащане не се променя — сторнира се и се въвежда ново.';
		if (op.t === 'put' && (op.c === 'expenses' || op.c === 'payments' || op.c === 'transfers' || op.c === 'incomes')) {
			const amount = (op.r as Expense | Payment | Transfer | Income).amount;
			if (!Number.isInteger(amount) || amount <= 0) return 'Сумата трябва да е по-голяма от нула.';
		}
		if (op.t === 'put') {
			const err = checkRecord(book, op.c, op.r, existing) ?? checkSocial(book, op.c, op.r, existing, today);
			if (err) return err;
		}
		if (op.t === 'del' && (op.c === 'transfers' || op.c === 'incomes' || op.c === 'ownerChanges') && !op.reason) return 'Нужна е причина.';
		if (op.t === 'del' && op.c === 'ownerChanges' && (existing as OwnerChange).settled)
			return 'Сметката на бившия собственик е уредена. Смяната не може да се изтрие.';
		if (op.t === 'del' && op.c === 'movements' && bankUse(book, op.id)) return 'Движението вече е записано. Първо махнете записа.';
		if (op.t === 'del' && op.c === 'units') {
			if (book.payments.some((p) => p.unitId === op.id)) return 'Имотът има плащания и не може да се изтрие.';
			if (book.ownerChanges.some((o) => o.unitId === op.id)) return 'Имотът има записана смяна на собственика.';
			if (book.closures.some((cl) => cl.charges.some((ch) => ch.unitId === op.id)))
				return 'Имотът участва в приключен месец и не може да се изтрие.';
			if (book.assemblies.some((a) => a.present?.some((p) => p.unitId === op.id))) return 'Имотът е бил на общо събрание и не може да се изтрие.';
			if (book.expenses.some(({ paid: p }) => (p.from === 'unit' ? p.unitId : p.from === 'cash' && p.refundTo) === op.id)) return 'Съседът от имота е платил сметка и имотът не може да се изтрие.';
		}
		if (op.t === 'del' && op.c === 'categories' && book.expenses.some((e) => e.categoryId === op.id))
			return 'Категорията има разходи и не може да се изтрие.';
		if (op.t === 'del' && op.c === 'entrances' && book.units.some((u) => u.entranceId === op.id))
			return 'Входът има имоти. Първо преместете или изтрийте имотите.';
		if (op.t === 'del' && op.c === 'buildings' && book.entrances.some((e) => e.buildingId === op.id))
			return 'Сградата има входове.';
		if (op.t === 'del' && op.c === 'expenses' && !op.reason) return 'Нужна е причина.';
		if (op.t === 'del' && op.c === 'polls' && book.votes.some((v) => v.pollId === op.id)) return 'Вече има гласове. Допитването не се изтрива, а се спира с причина.';
		if (op.t === 'del' && op.c === 'assemblies' && (existing as Assembly).posted) return 'Поканата вече е била на входа. Събранието не се изтрива, а се отменя с причина.';
		if (op.t === 'del' && op.c === 'handovers' && (existing as Handover).accepted) return 'Предаването е прието и не се изтрива.';
		if (op.t === 'del' && op.c === 'votes') return 'Глас не се изтрива, а се сменя.';
		if (op.t === 'del' && op.c === 'rulings') {
			if (!op.reason) return 'Нужна е причина.';
			if (book.expenses.some((e) => e.decision === op.id)) return 'Има сметки по това решение.';
		}
		return null;
	}
	if (op.t === 'reverse') {
		const p = book.payments.find((x) => x.id === op.id);
		if (!p) return 'Плащането не съществува.';
		if (p.reversed) return 'Плащането вече е сторнирано.';
		if (!op.reason.trim()) return 'Нужна е причина.';
		if (isLocked(book, monthOf(p.date))) return 'Плащането е в приключен месец.';
		return null;
	}
	if (op.t === 'close') {
		if (isClosed(book, op.month)) return 'Месецът вече е приключен.';
		if (op.month < book.settings.startMonth) return 'Месецът е преди началото на воденето.';
		if (todayIso(new Date(op.at)) < lastDayOf(op.month)) return 'Месецът още не е свършил. Приключва се от последния му ден нататък.';
		const open = lastOpenBefore(book, op.month);
		if (open) return `Първо приключете ${open}.`;
		return null;
	}
	if (op.t === 'reopen') {
		if (!isClosed(book, op.month)) return 'Месецът не е приключен.';
		if (isClosed(book, addMonths(op.month, 1))) return 'Отваря се само последният приключен месец. Първо отворете следващия.';
		if (!op.reason.trim()) return 'Нужна е причина.';
		return null;
	}
	if (op.t === 'settings') {
		const begin = op.settings.startMonth;
		if (begin !== undefined && begin !== book.settings.startMonth) {
			if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(begin)) return 'Началото е въведено грешно.';
			// Началото може да се премести, но не и след вече въведен запис (RG-106).
			const first = (['expenses', 'payments', 'transfers', 'incomes', 'ownerChanges'] as const).flatMap((c) => book[c].map((r) => monthOfRecord(c, r)!)).sort()[0];
			if (first && first < begin) return `Има записи от ${first}. Началото не може да е след тях.`;
		}
		if (book.closures.length) {
			const st = book.settings;
			const n = op.settings;
			if (n.startMonth && n.startMonth !== st.startMonth) return 'Началото не се променя след първото приключване.';
			const holder = (id?: string) => id ?? holdersOf(st)[0].id;
			if (
				(n.openingCash !== undefined && n.openingCash !== st.openingCash) ||
				(n.openingHolder !== undefined && st.openingCash && holder(n.openingHolder) !== holder(st.openingHolder)) ||
				(n.fund && (n.fund.opening ?? 0) !== (st.fund.opening ?? 0))
			)
				return LOCKED;
		}
		if (op.settings.group && !/^https:\/\/[^\s"'<>]+$/.test(op.settings.group)) return 'Връзката към групата трябва да започва с https://';
		const pay = op.settings.pay;
		if (pay) {
			if (!isPrefix(pay.prefix)) return 'Началото на кода за плащане е невалидно.';
			if (book.settings.pay && book.settings.pay.prefix !== pay.prefix) return 'Кодовете за плащане не се сменят: съседите вече ги ползват.';
			if (pay.on && !(op.settings.holders ?? holdersOf(book.settings)).some((h) => h.bank)) return 'Въведете банковата сметка на входа.';
		}
		if (op.settings.fund && (op.settings.fund.amount < 0 || (op.settings.fund.opening ?? 0) < 0)) return 'Сумата за фонда не може да е отрицателна.';
		if (op.settings.holders) {
			const next = op.settings.holders;
			if (!next.length) return 'Трябва да има поне един човек, у когото са парите.';
			if (next.some((h) => !h.name.trim())) return 'Въведете име.';
			for (const h of next) {
				if (h.bank && !isIban(h.bank.iban)) return `„${h.name}“: IBAN номерът не е верен.`;
				if (h.bank && !h.bank.title.trim()) return `„${h.name}“: въведете титуляря на сметката.`;
			}
			const ids = new Set(next.map((h) => h.id));
			const used = usedHolders(book);
			for (const h of holdersOf(book.settings)) {
				if (!ids.has(h.id) && used.has(h.id)) return `„${h.name}“ има записани пари и не може да се махне.`;
			}
		}
		if (op.settings.openingHolder) {
			const list = op.settings.holders ?? holdersOf(book.settings);
			if (!list.some((h) => h.id === op.settings.openingHolder)) return 'Няма такъв човек.';
		}
		const a = op.settings.annual;
		if (a && (a.occupied < 0 || a.empty < 0 || a.dueMonth < 1 || a.dueMonth > 12)) return 'Годишната вноска е въведена грешно.';
		return null;
	}
	return null;
}

const LOCKED = 'Началните суми са заключени, защото има приключен месец. За поправка първо го отворете.';

const key = (number: string) => number.trim().toLowerCase();

/** Проверки на отделни видове записи (RG-20…RG-24). */
function checkRecord(book: Book, c: Coll, rec: object, existing: object | undefined): string | null {
	const holders = new Set(holdersOf(book.settings).map((h) => h.id));
	const badHolder = (id?: string) => id !== undefined && !holders.has(id);
	const hasUnit = (id: string) => book.units.some((u) => u.id === id);
	if (c === 'units') {
		// Два еднакви имота във вход са грешка: разписките и бележките им не биха се различавали.
		const same = (a: Unit, b?: Unit) => a.kind === b?.kind && a.entranceId === b.entranceId && key(a.number) === key(b.number);
		const u = rec as Unit;
		if (!same(u, existing as Unit | undefined) && book.units.some((x) => x.id !== u.id && same(x, u))) return `В този вход вече има ${low(unitName({ ...u, number: u.number.trim() }))}.`;
	}
	if (c === 'units' && book.closures.length) {
		if ((rec as Unit).opening !== ((existing as Unit | undefined)?.opening ?? 0)) return LOCKED;
	}
	if (c === 'movements') {
		const m = rec as Movement;
		if (!holdersOf(book.settings).some((h) => h.id === m.holder && h.bank)) return 'Няма такава банкова сметка.';
		if (!Number.isInteger(m.amount) || !m.amount) return 'Сумата на движението е невалидна.';
		if (!/^\d{4}-\d{2}-\d{2}$/.test(m.date)) return 'Датата на движението е невалидна.';
		if (m.ignored !== undefined && !m.ignored.trim()) return 'Нужна е причина.';
		const was = existing as Movement | undefined;
		if (was && (was.amount !== m.amount || was.date !== m.date || was.holder !== m.holder)) return 'Движението от банката не се променя.';
		if (m.ignored && bankUse(book, m.id)) return 'Движението вече е записано. Първо махнете записа.';
	}
	const bank = (rec as { bank?: string }).bank;
	if (bank && (c === 'payments' || c === 'expenses' || c === 'incomes' || c === 'transfers') && (existing as { bank?: string } | undefined)?.bank !== bank) {
		const m = book.movements.find((x) => x.id === bank);
		if (!m) return 'Движението от банката го няма.';
		if (m.ignored) return 'Движението е отбелязано, че не е за входа.';
		const amount = (rec as { amount: number }).amount;
		const used = bankUse(book, bank);
		// Един превод може да е за няколко имота; всичко друго е точно едно към едно.
		const paid = book.payments.reduce((s, p) => s + (p.bank === bank && !p.reversed ? p.amount : 0), 0);
		if (c === 'payments' ? used > paid || paid + amount > m.amount : used || amount !== Math.abs(m.amount)) return 'Движението от банката вече е записано.';
		if (c === 'incomes' && m.amount < 0) return 'Парите са излезли от сметката, а не влезли.';
		if (c === 'expenses' && m.amount > 0) return 'Парите са влезли в сметката, а не излезли.';
	}
	if (c === 'payments') {
		const p = rec as Payment;
		if (p.forFund && book.settings.fund.collect !== 'separate') return 'Фонд „Ремонт“ не се събира отделно.';
		if (!hasUnit(p.unitId)) return 'Няма такъв имот.';
		if (badHolder(p.holder)) return 'Няма такъв човек, у когото са парите.';
	}
	if (c === 'expenses') {
		const x = rec as Expense;
		const paid = x.paid;
		if (x.unpaid && x.paidOn) return 'Сметката е или платена на дата, или още не е платена.';
		const was = existing as Expense | undefined;
		if (was && !was.unpaid && isLocked(book, was.paidOn ? monthOf(was.paidOn) : was.month)) return 'Месецът, в който е платена, е приключен.';
		if (x.unpaid && paid.from === 'unit') return 'Сметка, платена от съсед, не може да е неплатена.';
		if (x.paidOn) {
			// Платена преди началото: парите се вадят от началната каса, затова тя трябва да е отпреди това плащане.
			const m = monthOf(x.paidOn);
			if (tooEarly(book, m)) return `Платена е много преди началото на воденето (${book.settings.startMonth}). Такъв разход вече е извън началната каса.`;
			if (isLocked(book, m)) return `Месецът на плащането ${m} е приключен.`;
		}
		if (paid.from !== 'unit' && badHolder(paid.holder)) return 'Няма такъв човек, у когото са парите.';
		if (paid.from === 'unit' && !hasUnit(paid.unitId)) return 'Няма такъв имот.';
		if (paid.from === 'cash' && paid.refundTo && !hasUnit(paid.refundTo)) return 'Няма такъв имот.';
	}
	if (c === 'transfers') {
		const t = rec as Transfer;
		if (badHolder(t.from) || badHolder(t.to)) return 'Няма такъв човек, у когото са парите.';
		if (t.from === t.to) return 'Изберете двама различни души.';
		if (existing) return 'Предаването не се променя — изтрийте го с причина и въведете ново.';
	}
	if (c === 'incomes') {
		const i = rec as Income;
		if (badHolder(i.holder)) return 'Няма такъв човек, у когото са парите.';
		if (i.toFund && book.settings.fund.method === 'off') return 'Няма фонд „Ремонт“.';
		if (existing) return 'Приходът не се променя — изтрийте го с причина и въведете нов.';
	}
	if (c === 'ownerChanges') {
		const o = rec as OwnerChange;
		if (!hasUnit(o.unitId)) return 'Няма такъв имот.';
		if (!Number.isInteger(o.balance)) return 'Сумата е невалидна.';
		if (o.settled && badHolder(o.settled.holder)) return 'Няма такъв човек, у когото са парите.';
		if (existing) {
			// Променя се само уреждането на сметката на бившия собственик.
			const before = existing as OwnerChange;
			const same = { ...o, settled: undefined, formerName: undefined, note: undefined };
			const was = { ...before, settled: undefined, formerName: undefined, note: undefined };
			if (JSON.stringify(same) !== JSON.stringify(was)) return 'Смяната на собственика не се променя — изтрийте я с причина.';
			if (before.settled) return 'Сметката вече е уредена.';
			if (o.settled) {
				const m = monthOf(o.settled.date);
				if (isClosed(book, m)) return `Месецът ${m} е приключен и не може да се променя.`;
				if (o.settled.date < o.date) return 'Уреждането не може да е преди смяната.';
			}
		}
		if (o.mode === 'reset' && o.balance === 0 && o.settled) return 'Няма какво да се урежда.';
	}
	return null;
}

export const DOC_KINDS: DocKind[] = ['protocol', 'contract', 'invoice', 'rules', 'passport', 'insurance', 'letter', 'other'];
/** Договорите и фактурите също са за всички, освен ако домоуправителят не реши друго (RG-133). Писмата и другото може да носят лични данни. */
export const SHARED_DOCS: DocKind[] = ['protocol', 'rules', 'contract', 'invoice'];
export const sharedKinds = (s: Settings): DocKind[] => s.docKinds ?? SHARED_DOCS;
export const ISSUE_STATES: IssueState[] = ['new', 'work', 'done'];
const clean = (s?: string) => (s ?? '').trim();
/** Обяви, допитвания, гласове, решения и общи събрания (RG-73…RG-76, RG-90…). */
function checkSocial(book: Book, c: Coll, rec: object, existing: object | undefined, today = todayIso()): string | null {
	if (c === 'posts') {
		const p = rec as Post;
		if (!clean(p.title)) return 'Напишете заглавие.';
		if (p.when && !/^\d{4}-\d{2}-\d{2}$/.test(p.when)) return 'Изберете ден на събитието.';
		if (p.at && (!p.when || !/^([01]\d|2[0-3]):[0-5]\d$/.test(p.at))) return 'Изберете ден и час на събитието.';
		return p.urgent && !p.until ? 'Напишете до кога важи спешната обява.' : null;
	}
	if (c === 'docs' || c === 'issues') {
		const files = (rec as Doc | Issue).files;
		if (!clean((rec as Doc | Issue).title)) return 'Напишете заглавие.';
		if (!Array.isArray(files) || files.length > MAX_FILES || !files.every(isRef)) return `Файловете са до ${MAX_FILES} и до 20 MB всеки.`;
	}
	if (c === 'docs') {
		const d = rec as Doc;
		if (!DOC_KINDS.includes(d.kind)) return 'Изберете вид на документа.';
		if (d.until && d.until < d.date) return 'Срокът е преди датата на документа.';
		const was = existing as Doc | undefined;
		// Изтрито по-късно решение или сметка не пречи на документа.
		if (d.ruling && d.ruling !== was?.ruling && !book.rulings.some((r) => r.id === d.ruling)) return 'Няма такова решение.';
		if (d.expense && d.expense !== was?.expense && !book.expenses.some((e) => e.id === d.expense)) return 'Няма такава сметка.';
	}
	if (c === 'issues') {
		const i = rec as Issue;
		if (!ISSUE_STATES.includes(i.state) || !Array.isArray(i.steps) || !i.steps.every((x) => ISSUE_STATES.includes(x.state))) return 'Състоянието е невалидно.';
		if (i.unitId && !book.units.some((u) => u.id === i.unitId)) return 'Няма такъв имот.';
	}
	if (c === 'polls') {
		const p = rec as Poll;
		const was = existing as Poll | undefined;
		if (!clean(p.title)) return 'Напишете въпроса.';
		if (!/^\d{4}-\d{2}-\d{2}$/.test(p.until) || p.until < p.date) return 'Срокът е преди началото.';
		if (p.stopped && !clean(p.stopped.reason)) return 'Нужна е причина.';
		if (was?.stopped) return 'Допитването е спряно.';
		// Гласувано е за този въпрос: може да се удължи или спре, но не и да се промени.
		const asked = (x: Poll) => JSON.stringify([x.title, x.text ?? '', x.amount ?? 0, x.onlyKinds ?? [], x.date]);
		if (was && asked(was) !== asked(p) && book.votes.some((v) => v.pollId === p.id)) return 'Вече има гласове и въпросът не може да се промени.';
	}
	if (c === 'votes') {
		const v = rec as Vote;
		const p = book.polls.find((x) => x.id === v.pollId);
		if (!p) return 'Няма такова допитване.';
		if (v.id !== voteId(v.pollId, v.unitId)) return 'Гласът е невалиден.';
		if (!['yes', 'no', 'abstain'].includes(v.choice)) return 'Гласът е невалиден.';
		if (!voters(book, p).some((u) => u.id === v.unitId)) return 'Този имот не гласува.';
		if (p.stopped) return 'Допитването е спряно.';
		// Гласът на хартия може да се впише и след срока, докато няма решение по допитването.
		if (!v.paper && today > p.until) return 'Срокът за гласуване е изтекъл.';
		if (book.rulings.some((r) => r.pollId === p.id)) return 'По допитването вече има решение.';
	}
	if (c === 'rulings') {
		const r = rec as Ruling;
		if (!clean(r.title)) return 'Напишете решението.';
		if (!Number.isInteger(r.no) || r.no < 1) return 'Номерът на решението е невалиден.';
		if (book.rulings.some((x) => x.no === r.no && x.id !== r.id)) return `Вече има решение № ${r.no}.`;
		if (r.pollId && !book.polls.some((p) => p.id === r.pollId)) return 'Няма такова допитване.';
		if (r.assemblyId && !book.assemblies.some((a) => a.id === r.assemblyId)) return 'Няма такова събрание.';
	}
	if (c === 'handovers') return checkHandover(rec as Handover, existing as Handover | undefined);
	if (c === 'assemblies') return checkAssembly(book, rec as Assembly, existing as Assembly | undefined, today);
	if (c === 'expenses' && (rec as Expense).decision && !book.rulings.some((r) => r.id === (rec as Expense).decision)) return 'Няма такова решение.';
	return null;
}

/** Разликата е само в това дали, кога и от кого е платена сметката. */
function onlyPays(before: Expense, after: Expense): boolean {
	// Платеното от фонда не се дели между имотите (RG-49), затова смяната му променя дяловете.
	if (!!before.unpaid === !!after.unpaid || before.paid.from !== after.paid.from) return false;
	const rest = (e: Expense) => JSON.stringify({ ...e, unpaid: undefined, paidOn: undefined, doc: undefined, paid: undefined, bank: undefined, decision: undefined });
	return rest(before) === rest(after);
}

/** Каква част от движението вече е записана като плащане, приход, сметка или прехвърляне. */
export function bankUse(book: Book, id: string): number {
	let sum = 0;
	for (const p of book.payments) if (p.bank === id && !p.reversed) sum += p.amount;
	for (const l of [book.expenses, book.incomes, book.transfers]) for (const x of l) if (x.bank === id) sum += x.amount;
	return sum;
}

/** Държателите, които имат записани пари — тях не може да ги махнем. */
function usedHolders(book: Book): Set<string> {
	const first = holdersOf(book.settings)[0].id;
	const used = new Set<string>();
	if (book.settings.openingCash) used.add(book.settings.openingHolder ?? first);
	for (const p of book.payments) used.add(p.holder ?? first);
	for (const e of book.expenses) if (e.paid.from !== 'unit') used.add(e.paid.holder ?? first);
	for (const t of book.transfers) used.add(t.from).add(t.to);
	for (const i of book.incomes) used.add(i.holder ?? first);
	for (const m of book.movements) used.add(m.holder);
	for (const o of book.ownerChanges) if (o.settled) used.add(o.settled.holder ?? first);
	return used;
}

/** Най-ранният неприключен месец преди month (RG-16). */
function lastOpenBefore(book: Book, month: Month): Month | null {
	let m = book.settings.startMonth;
	while (m < month) {
		if (!isClosed(book, m)) return m;
		const [y, mo] = m.split('-').map(Number);
		m = mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`;
	}
	return null;
}

/**
 * Изключена настройка (RG-110). Празната стойност изчезва, когато операцията се запише или прати като текст,
 * и настройката би останала включена. Затова пътува като null, а тук се маха наистина.
 */
export function portable(op: Op): Op {
	if (op.t !== 'settings' || !Object.values(op.settings).some((v) => v === undefined)) return op;
	return { ...op, settings: Object.fromEntries(Object.entries(op.settings).map(([k, v]) => [k, v ?? null])) as Partial<Settings> };
}
function merged(now: Settings, patch: Partial<Settings>): Settings {
	const next = { ...now, ...patch } as Record<string, unknown>;
	for (const [k, v] of Object.entries(patch)) if (v === null || v === undefined) delete next[k];
	return next as unknown as Settings;
}

/** Прилага операция и връща нова книга. Не проверява — за това е check(). */
export function apply(book: Book | null, op: Op): Book {
	if (op.t === 'init') return emptyBook(op.settings);
	if (!book) throw new Error('Няма етажна собственост');
	switch (op.t) {
		case 'settings':
			return withCodes({ ...book, settings: merged(book.settings, op.settings) });
		case 'put': {
			const coll = (book[op.c] ?? []) as Array<RecordOf<Coll>>;
			const i = coll.findIndex((x) => x.id === op.r.id);
			const next = i === -1 ? [...coll, op.r] : coll.map((x, j) => (j === i ? op.r : x));
			const put = { ...book, [op.c]: next };
			return op.c === 'units' ? withCodes(put) : put;
		}
		case 'del': {
			const coll = book[op.c] as Array<RecordOf<Coll>>;
			return { ...book, [op.c]: coll.filter((x) => x.id !== op.id) };
		}
		case 'reverse':
			return {
				...book,
				payments: book.payments.map((p) =>
					p.id === op.id ? { ...p, reversed: { reason: op.reason, at: op.at } } : p
				)
			};
		case 'close':
			return { ...book, closures: [...book.closures, { month: op.month, at: op.at, charges: op.charges }] };
		case 'reopen':
			return { ...book, closures: book.closures.filter((c) => c.month !== op.month) };
	}
}

export function replay(entries: Entry[]): Book | null {
	let book: Book | null = null;
	for (const e of entries) book = apply(book, e.op);
	return book;
}

/** Номер за нова разписка. Плащане за няколко имота ползва един номер за всички редове. */

export function nextReceipt(book: Book): number {
	return book.payments.reduce((m, p) => Math.max(m, p.receipt), 0) + 1;
}
