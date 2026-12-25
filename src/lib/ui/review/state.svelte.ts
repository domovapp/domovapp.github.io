/** Отвореният за преглед файл: поправките, връщането назад и пазенето им при презареждане (RG-117). */
import { accounts, cashOnHand, chargesNow } from '../../core/ledger.ts';
import { todayIso } from '../../core/months.ts';
import type { Book } from '../../core/types.ts';
import { flags } from '../../import/doubts.ts';
import { emptyDraft, hasEdits, openFile, rebase, view as look, type Base, type Draft } from '../../import/draft.ts';
import type { Issue } from '../../import/importer.ts';
import { mergeBook } from '../../import/merge.ts';
import { compareBalances, compareDues, type Balance, type Due } from '../../import/tables.ts';
import type { Sheet } from '../../import/xlsx.ts';
import { currentId } from '../../store/db.ts';
import { session } from '../../store/session.svelte.ts';

export type Kind = 'excel' | 'ai' | 'other';
/** Какво още се знае, когато файлът не е по шаблона. */
export interface Source {
	/** „Разходи|5“ → „списък.xlsx, ред 12“. */
	origins: Record<string, string>;
	/** Какво е пропуснато от таблиците. Не спира внасянето: липсващото може да се добави на ръка. */
	notes: string[];
	dues: Due[];
	balances: Balance[];
	last: string | null;
}
interface Saved {
	who: string;
	name: string;
	example: boolean;
	base: Base;
	draft: Draft;
	stage: 'check' | 'build';
	into?: string | null;
	source?: Source;
}
/** sessionStorage живее, колкото раздела: имената и телефоните от файла не остават на устройството. */
const key = (kind: Kind) => `domovapp-vnasyane-${kind}`;
const who = () => session.me?.id ?? '';

export class Review {
	readonly today = todayIso();
	base = $state.raw<Base>(null!);
	draft = $state.raw<Draft>(emptyDraft());
	past = $state.raw<Draft[]>([]);
	stage = $state<'check' | 'build'>('check');
	/** Къде влизат данните; null — нова сграда, undefined — още не е избирано. */
	into = $state<string | null | undefined>();
	target = $state.raw<Book | null>(null);
	/** Прегледът е продължен след презареждане. */
	restored = $state(false);
	view = $derived(look(this.base, this.draft, this.today));
	merged = $derived(this.target && this.view.result.book ? mergeBook(this.target, this.view.result, this.today, this.view.touched) : null);
	flags = $derived.by(() => {
		const { book } = this.view.result;
		const s = this.source;
		const more: Issue[] = [...this.base.notes, ...(s?.notes ?? []).map((text): Issue => ({ level: 'warn', sheet: '', text }))];
		if (s && book) for (const c of [compareDues(book, s.dues), compareBalances(book, s.balances, s.last)]) if (c) more.push({ level: c.level, sheet: '', text: c.text });
		return flags(this.view, this.today, [...(this.merged ?? this.view.result).issues.filter((i) => !/^Листът .*липсва|^Листът е празен/.test(i.text)), ...more]);
	});
	/** Книгата, каквато става: новата сграда или отворената с добавеното. */
	book = $derived(this.merged?.book ?? this.view.result.book);
	accounts = $derived(this.book ? accounts(this.book, chargesNow(this.book)) : new Map());
	/** Касата и дълговете, каквито ще са след внасянето. */
	after = $derived(this.book ? { cash: cashOnHand(this.book), owes: -[...this.accounts.values()].reduce((s, a) => s + Math.min(0, a.balance), 0) } : null);
	/** Сборовете са само от файла, за да се сравняват с него. */
	sums = $derived.by(() => {
		const b = this.view.result.book;
		if (!b) return null;
		const all = [...accounts(b, chargesNow(b)).values()];
		return { units: b.units.length, bills: b.expenses.reduce((s, e) => s + e.amount, 0), pays: b.payments.reduce((s, p) => s + p.amount, 0), cash: cashOnHand(b), owes: -all.reduce((s, a) => s + Math.min(0, a.balance), 0), ahead: all.reduce((s, a) => s + Math.max(0, a.balance), 0) };
	});

	readonly kind: Kind;
	readonly name: string;
	readonly example: boolean;
	readonly source?: Source;
	constructor(kind: Kind, name: string, from: Sheet[] | Saved, example = false, source?: Source) {
		this.kind = kind;
		if (Array.isArray(from)) {
			[this.name, this.example, this.source] = [name, example, source];
			this.base = openFile(from, this.today);
		} else {
			[this.name, this.example, this.source] = [from.name, from.example, from.source];
			this.base = from.base;
			this.draft = from.draft;
			this.stage = from.stage;
			this.into = from.into;
			this.restored = true;
		}
		this.keep();
	}
	/** Прегледът, прекъснат от презареждане или от друга страница. */
	static restore(kind: Kind): Review | null {
		try {
			const s = JSON.parse(sessionStorage.getItem(key(kind)) ?? 'null') as Saved | null;
			if (!s) return null;
			// Дошъл е от друга сграда („Внеси от Excel“ в нея), а в оставения файл няма поправки: започва се на чисто.
			const elsewhere = new URLSearchParams(location.search).has('into') && s.into !== currentId() && !hasEdits(s.draft);
			if (s.who === who() && !elsewhere) return new Review(kind, s.name, s);
		} catch {
			/* Повредено или от друга версия: започва се наново. */
		}
		Review.forget(kind);
		return null;
	}
	static forget(kind?: Kind) {
		try {
			for (const k of kind ? [kind] : (['excel', 'ai', 'other'] as const)) sessionStorage.removeItem(key(k));
		} catch {
			/* Без хранилище няма и какво да се маха. */
		}
	}
	private keep() {
		const s: Saved = { who: who(), name: this.name, example: this.example, base: this.base, draft: this.draft, stage: this.stage, into: this.into, source: this.source };
		try {
			sessionStorage.setItem(key(this.kind), JSON.stringify(s));
		} catch {
			// Файлът е твърде голям за хранилището: прегледът работи, но не преживява презареждане.
			Review.forget(this.kind);
		}
	}
	change(next: Draft) {
		if (next === this.draft) return;
		this.past = [...this.past.slice(-99), this.draft];
		this.draft = next;
		this.keep();
	}
	undo() {
		const was = this.past.at(-1);
		if (!was) return;
		this.past = this.past.slice(0, -1);
		this.draft = was;
		this.keep();
	}
	go(stage: 'check' | 'build') {
		this.stage = stage;
		this.keep();
		window.scrollTo({ top: 0 });
	}
	aim(into: string | null, target: Book | null) {
		this.into = into;
		this.target = target;
		this.keep();
	}
	/** Друга основа: добавени са контакти. Поправките остават. */
	rebase(sheets: Sheet[]) {
		const base = openFile(sheets, this.today);
		this.draft = rebase(base, this.draft, this.base, this.today);
		this.past = [];
		this.base = base;
		this.keep();
	}
	/** Таблиците са проверени наново: взима поправките от предишния преглед. */
	inherit(from: Review) {
		this.draft = rebase(this.base, from.draft, from.base, this.today);
		this.keep();
	}
	get dirty() {
		return hasEdits(this.draft);
	}
}
