/**
 * Лични данни (RG-41): имена, телефони и имейли стоят отделно от историята.
 * Историята само се допълва и нищо в нея не се трие, а контакт трябва да може да изчезне наистина.
 * Ключът е имотът, за бивш собственик — записът за смяната, за основанието и името от банката — движението,
 * а за текста на сигнал — сигналът.
 */
import type { Entry, Op } from '../core/ops.ts';
import type { Book, Issue, Movement, OwnerChange, Unit } from '../core/types.ts';

export interface Person {
	name?: string;
	phone?: string;
	email?: string;
	/** Основание на превод (RG-69) или текстът на сигнал (RG-84). */
	note?: string;
}
export type People = Record<string, Person>;

type Item = { op: Op; text: string };

function clean(p: Person | undefined): Person | undefined {
	const out: Person = {};
	for (const k of ['name', 'phone', 'email', 'note'] as const) if (p?.[k]?.trim()) out[k] = p[k]!.trim();
	return Object.keys(out).length ? out : undefined;
}

/** Маха личните данни от една операция и ги записва в people. */
function detachOp(op: Op, people: People): Op {
	const set = (id: string, p: Person | undefined) => {
		const c = clean(p);
		if (c) people[id] = c;
		else delete people[id];
	};
	if (op.t === 'del' && (op.c === 'units' || op.c === 'ownerChanges' || op.c === 'movements' || op.c === 'issues')) delete people[op.id];
	if (op.t !== 'put') return op;
	if (op.c === 'units') {
		const { contact, ...r } = op.r as Unit;
		set(r.id, contact);
		return { ...op, r };
	}
	if (op.c === 'ownerChanges') {
		const { formerName, ...r } = op.r as OwnerChange;
		set(r.id, { name: formerName });
		return { ...op, r };
	}
	if (op.c === 'movements') {
		const { text, name, ...r } = op.r as Movement;
		set(r.id, { name, note: text });
		return { ...op, r };
	}
	if (op.c === 'issues') {
		const { text, ...r } = op.r as Issue;
		set(r.id, { note: text });
		return { ...op, r };
	}
	return op;
}

export function detach<T extends Item>(items: T[], people: People = {}): { items: T[]; people: People } {
	const next = { ...people };
	return { items: items.map((x) => ({ ...x, op: detachOp(x.op, next) })), people: next };
}

/** За стари книги и архиви: изнася контактите от цялата история. */
export function extract(entries: Entry[]): { entries: Entry[]; people: People } {
	const r = detach(entries);
	return { entries: r.items, people: r.people };
}

/** Връща контактите в книгата за показване. Не се записва така. */
export function attach(book: Book | null, people: People = {}): Book | null {
	if (!book) return null;
	return {
		...book,
		units: book.units.map((u) => (people[u.id] ? { ...u, contact: people[u.id] } : u)),
		ownerChanges: book.ownerChanges.map((o) => (people[o.id]?.name ? { ...o, formerName: people[o.id].name } : o)),
		movements: book.movements.map((m) => (people[m.id] ? { ...m, name: people[m.id].name, text: people[m.id].note } : m)),
		issues: book.issues.map((i) => (people[i.id]?.note ? { ...i, text: people[i.id].note } : i))
	};
}
