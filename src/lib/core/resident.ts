/**
 * Какво вижда съседът (RG-79). Прави се на сървъра и съдържа само неговите имоти и общото за входа:
 * чужди сметки, имена и телефони не напускат сървъра, а не само не се показват.
 */
import { accounts, chargesNow, fundState, cashOnHand, hasFund, type Account, type Status } from './ledger.ts';
import { emptyBook, holdersOf } from './ops.ts';
import { heldOn, itemResult, majority, pct, phase, quorum, sharesOf } from './assembly.ts';
import { pollState, tally, voters, type PollState } from './polls.ts';
import { unitLabel } from './names.ts';
import { groupOf } from './report.ts';
import type { Cents } from './money.ts';
import type { AgendaItem, Assembly, Book, Charge, Choice, Doc, Issue, Poll, Post, Ruling, Settings, Unit, UnitKind } from './types.ts';

export interface PollView {
	poll: Poll;
	state: PollState;
	total: number;
	voted: number;
	/** Резултатът се вижда след края, за да не влияе на гласуването. */
	count?: Record<Choice, number>;
	ideal?: Record<Choice, number> & { voted: number; total: number };
	/** Моите имоти, които гласуват, и какво са избрали. */
	mine: Array<{ unitId: string; number: string; choice?: Choice }>;
}

/** Общо събрание за съседа: поканата и после какво е прието. Кой как е гласувал и имената са в протокола. */
export interface AssemblyView {
	a: Pick<Assembly, 'id' | 'on' | 'at' | 'place' | 'urgent' | 'remote' | 'cancelled'>;
	held?: { on: string; pct: number };
	items: Array<Pick<AgendaItem, 'id' | 'title' | 'kind' | 'draft' | 'decision'> & { result?: { passed: boolean } & Record<Choice, number>; vote: boolean }>;
	mine: Array<{ unitId: string; number: string; pct: number }>;
}

export interface ResidentView {
	/** Книга само с моите имоти: екраните я четат като обикновена. */
	book: Book;
	accounts: Account[];
	charges: Charge[];
	/** За фасадата: номер, етаж и — ако е решено да се вижда — дали дължи. */
	facade: Array<{ id: string; entranceId: string; kind: UnitKind; number: string; floor: number; status?: Status }>;
	cash: Cents;
	fund: Cents | null;
	posts: Post[];
	polls: PollView[];
	rulings: Ruling[];
	/** Поканените, отменените преди деня си и тези с готов протокол. */
	assemblies: AssemblyView[];
	/** Само споделените, без вътрешната бележка и сметката. */
	docs: Doc[];
	/** Моите и споделените с всички. */
	issues: Array<Omit<Issue, 'from'> & { mine: boolean }>;
	/** Гласува ли този човек: наемателят вижда допитванията, но гласува собственикът (RG-87). */
	votes: boolean;
	/** Парите се събират и от касиер. */
	cashier?: boolean;
	/** Последните му искания за промяна на данните (RG-135). Добавя ги сървърът. */
	asks?: Ask[];
	/** Имотите, на които е собственик: само за тях сменя телефона и имейла за връзка. */
	owned?: string[];
}

/** Какво съседът иска да се промени за имота си. Само смененото. */
export interface AskData {
	residents?: number;
	kidsUnder6?: number;
	pets?: number;
	phone?: string;
	email?: string;
	note?: string;
}
export interface Ask {
	id: number;
	unit: string;
	data: AskData;
	state: 'wait' | 'yes' | 'no';
	at: string;
	reason?: string;
	/** Кой го иска — само при домоуправителя. */
	name?: string;
}

function publicSettings(s: Settings): Settings {
	const banks = s.pay?.on ? holdersOf(s).filter((h) => h.bank) : [];
	return {
		name: s.name,
		address: s.address,
		theme: s.theme,
		startMonth: s.startMonth,
		openingCash: 0,
		fund: s.fund,
		minWage: s.minWage,
		annual: s.annual,
		shares: s.shares,
		showDebts: s.showDebts,
		group: s.group,
		callPhone: s.callPhone,
		callName: s.callName,
		phones: s.phones,
		...(banks.length ? { holders: banks, pay: { on: true, prefix: s.pay!.prefix, auto: false } } : {})
	};
}

export function pollView(book: Book, poll: Poll, mine: Set<string>, today: string): PollView {
	const t = tally(book, poll);
	const state = pollState(poll, today);
	return {
		poll,
		state,
		total: t.total,
		voted: t.voted,
		...(state === 'ended' ? { count: t.count, ideal: t.ideal } : {}),
		mine: voters(book, poll).filter((u) => mine.has(u.id)).map((u) => ({ unitId: u.id, number: unitLabel(book, u), choice: t.byUnit.get(u.id)?.choice }))
	};
}

function assemblyView(book: Book, a: Assembly, mine: Set<string>): AssemblyView {
	const s = sharesOf(book, a);
	const done = phase(a) === 'closed';
	const q = quorum(book, a);
	return {
		a: { id: a.id, on: a.on, at: a.at, place: a.place, urgent: a.urgent, remote: a.remote, cancelled: a.cancelled },
		...(done ? { held: { on: heldOn(a), pct: pct(q.have, q.total) } } : {}),
		items: a.items.map((i) => {
			const r = done ? itemResult(book, a, i) : null;
			const of = r && s ? (r.rule.of === 'all' ? r.base : r.rule.of === 'present' ? r.base : s.total) : 0;
			return {
				id: i.id,
				title: i.title,
				kind: i.kind,
				draft: i.draft,
				vote: !!majority(i.kind, a.on),
				...(done ? { decision: i.decision } : {}),
				...(r ? { result: { passed: r.passed, yes: pct(r.parts.yes, of), no: pct(r.parts.no, of), abstain: pct(r.parts.abstain, of) } } : {})
			};
		}),
		mine: s ? book.units.filter((u) => mine.has(u.id) && s.parts[u.id]).map((u) => ({ unitId: u.id, number: unitLabel(book, u), pct: pct(s.parts[u.id], s.total) })) : []
	};
}

/** unitIds: имотите на този съсед; owned: тези, на които е собственик; userId: профилът му. */
export function residentView(book: Book, unitIds: string[], today: string, owned = unitIds, userId?: string): ResidentView {
	const mine = new Set(unitIds.filter((id) => book.units.some((u) => u.id === id)));
	const voting = new Set(owned.filter((id) => mine.has(id)));
	const noon = new Date(`${today}T12:00:00`);
	const charges = chargesNow(book, noon);
	const all = accounts(book, charges, noon);
	const own = <T extends { unitId: string }>(list: T[]) => list.filter((x) => mine.has(x.unitId));
	const plain = (u: Unit): Unit => {
		const { contact: _, ...rest } = u;
		return rest;
	};
	const reduced: Book = {
		...emptyBook(publicSettings(book.settings)),
		buildings: book.buildings,
		entrances: book.entrances,
		units: book.units.filter((u) => mine.has(u.id)).map(plain),
		categories: book.categories.map((c) => ({ id: c.id, name: c.name, method: c.method, group: groupOf(c) })),
		// Бележката и кой е прибрал парите са за домоуправителя.
		payments: own(book.payments).map(({ note: _, holder: __, bank: ___, ...p }) => p),
		// Само платеното лично от този имот: влиза в сметката му.
		expenses: book.expenses.filter((e) => e.paid.from === 'unit' && mine.has(e.paid.unitId)),
		payCodes: Object.fromEntries(Object.entries(book.payCodes).filter(([id]) => mine.has(id)))
	};
	const byDate = <T extends { date: string }>(l: T[]) => [...l].sort((a, b) => b.date.localeCompare(a.date));
	return {
		book: reduced,
		accounts: [...all.values()].filter((a) => mine.has(a.unitId)),
		charges: own(charges),
		facade: book.units.map((u) => ({ id: u.id, entranceId: u.entranceId, kind: u.kind, number: u.number, floor: u.floor, ...(book.settings.showDebts || mine.has(u.id) ? { status: all.get(u.id)!.status } : {}) })),
		cash: cashOnHand(book),
		fund: hasFund(book) ? fundState(book, all).inHand : null,
		posts: byDate(book.posts.filter((p) => !p.until || p.until >= today)).sort((a, b) => Number(!!b.urgent) - Number(!!a.urgent)),
		polls: byDate(book.polls).map((p) => pollView(book, p, voting, today)),
		rulings: byDate(book.rulings),
		assemblies: [...book.assemblies]
			.filter((a) => a.posted && (phase(a) !== 'cancelled' || a.on >= today))
			.sort((x, y) => y.on.localeCompare(x.on))
			.map((a) => assemblyView(book, a, voting)),
		docs: byDate(book.docs.filter((d) => d.shared)).map(({ note: _, expense: __, ...d }) => d),
		issues: byDate(book.issues.filter((i) => i.shared || (!!userId && i.from === userId))).map(({ from, ...i }) => ({ ...i, mine: !!userId && from === userId })),
		votes: voting.size > 0,
		...(holdersOf(book.settings).filter((h) => !h.bank).length > 1 ? { cashier: true } : {})
	};
}

/** На кой имейл отива поканата за имота: неговият, а за гараж без имейл — този от другите имоти на собственика (RG-175). */
export function inviteTo(units: Unit[], u: Unit, email: (x: Unit) => string | undefined): string {
	const of = (x: Unit) => email(x)?.trim().toLowerCase() ?? '';
	return of(u) || ((u.owner && units.filter((x) => x.owner === u.owner).map(of).find(Boolean)) || '');
}
