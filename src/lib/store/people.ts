/**
 * Лични данни (RG-41): имена, телефони и имейли стоят отделно от историята.
 * Историята само се допълва и нищо в нея не се трие, а контакт трябва да може да изчезне наистина.
 * Ключът е имотът, за бивш собственик — записът за смяната, за основанието и името от банката — движението,
 * за текста на сигнал — сигналът, а за общо събрание и предаване — „запис|кой“.
 */
import type { Entry, Op } from '../core/ops.ts';
import type { Assembly, Book, Handover, Issue, Movement, OwnerChange, Unit } from '../core/types.ts';

export interface Person {
	name?: string;
	phone?: string;
	email?: string;
	/** Основание на превод (RG-69) или текстът на сигнал (RG-84). */
	note?: string;
}
export type People = Record<string, Person>;
/** Ключът на телефона за съседите (RG-128) и началото на ключовете за важните телефони (RG-134). */
const CALL = 'call';
const TEL = 'tel|';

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
	// От събранието и предаването нищо не остава: и имената, и изказванията са с този ключ отпред.
	if (op.t !== 'reverse' && 'c' in op && (op.c === 'assemblies' || op.c === 'handovers')) {
		const id = op.t === 'put' ? op.r.id : op.id;
		for (const k of Object.keys(people)) if (k === id || k.startsWith(`${id}|`)) delete people[k];
	}
	if ((op.t === 'settings' || op.t === 'init') && ['callPhone', 'callName', 'phones'].some((k) => k in op.settings)) {
		const { callPhone, callName, phones, ...settings } = op.settings;
		set(CALL, { ...people[CALL], ...('callPhone' in op.settings ? { phone: callPhone } : {}), ...('callName' in op.settings ? { name: callName } : {}) });
		if ('phones' in op.settings) {
			for (const k of Object.keys(people)) if (k.startsWith(TEL)) delete people[k];
			(phones ?? []).slice(0, 30).forEach((p, i) => set(`${TEL}${String(i).padStart(2, '0')}`, { name: p.name, phone: p.phone, note: p.note }));
		}
		return { ...op, settings } as Op;
	}
	if (op.t !== 'put') return op;
	if (op.c === 'handovers') {
		const { from, to, note, ...r } = op.r as Handover;
		set(r.id, { note });
		set(`${r.id}|from`, { name: from });
		set(`${r.id}|to`, { name: to });
		return { ...op, r };
	}
	if (op.c === 'assemblies') {
		const { email, chair, clerk, ...r } = op.r as Assembly;
		set(r.id, { email });
		set(`${r.id}|chair`, { name: chair });
		set(`${r.id}|clerk`, { name: clerk });
		const present = r.present?.map(({ name, ...p }) => (set(`${r.id}|p|${p.unitId}`, { name }), p));
		const items = r.items.map(({ said, ...i }) => (set(`${r.id}|i|${i.id}`, { note: said }), i));
		return { ...op, r: { ...r, items, ...(present ? { present } : {}) } };
	}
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
	const phones = Object.keys(people).filter((k) => k.startsWith(TEL)).sort().map((k) => ({ name: people[k].name ?? '', phone: people[k].phone ?? '', ...(people[k].note ? { note: people[k].note } : {}) }));
	const call = people[CALL];
	return {
		...book,
		...(call || phones.length ? { settings: { ...book.settings, ...(call?.phone ? { callPhone: call.phone } : {}), ...(call?.name ? { callName: call.name } : {}), ...(phones.length ? { phones } : {}) } } : {}),
		units: book.units.map((u) => (people[u.id] ? { ...u, contact: people[u.id] } : u)),
		ownerChanges: book.ownerChanges.map((o) => (people[o.id]?.name ? { ...o, formerName: people[o.id].name } : o)),
		movements: book.movements.map((m) => (people[m.id] ? { ...m, name: people[m.id].name, text: people[m.id].note } : m)),
		issues: book.issues.map((i) => (people[i.id]?.note ? { ...i, text: people[i.id].note } : i)),
		handovers: book.handovers.map((h) => ({
			...h,
			...(people[h.id]?.note ? { note: people[h.id].note } : {}),
			...(people[`${h.id}|from`]?.name ? { from: people[`${h.id}|from`].name } : {}),
			...(people[`${h.id}|to`]?.name ? { to: people[`${h.id}|to`].name } : {})
		})),
		assemblies: book.assemblies.map((a) => ({
			...a,
			...(people[a.id]?.email ? { email: people[a.id].email } : {}),
			...(people[`${a.id}|chair`]?.name ? { chair: people[`${a.id}|chair`].name } : {}),
			...(people[`${a.id}|clerk`]?.name ? { clerk: people[`${a.id}|clerk`].name } : {}),
			...(a.present ? { present: a.present.map((p) => (people[`${a.id}|p|${p.unitId}`]?.name ? { ...p, name: people[`${a.id}|p|${p.unitId}`].name } : p)) } : {}),
			items: a.items.map((i) => (people[`${a.id}|i|${i.id}`]?.note ? { ...i, said: people[`${a.id}|i|${i.id}`].note } : i))
		}))
	};
}
