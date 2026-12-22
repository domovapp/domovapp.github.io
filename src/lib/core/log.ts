/** Историята с техническите подробности: кой запис е пипнат, старата и новата стойност (RG-56). */
import { apply, type Entry } from './ops.ts';
import type { Book } from './types.ts';

export interface EntryDetail {
	n: number;
	at: string;
	by?: 'admin';
	who?: string;
	text: string;
	/** „put expenses x12ab“ */
	what: string;
	/** „amount: 300 → 600“ */
	changes: string[];
}

const show = (v: unknown) => (v === undefined ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v));

function changed(was: object = {}, now: object = {}): string[] {
	const a = was as Record<string, unknown>;
	const b = now as Record<string, unknown>;
	return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => k !== 'id' && show(a[k]) !== show(b[k])).map((k) => (a[k] === undefined ? `${k}: ${show(b[k])}` : `${k}: ${show(a[k])} → ${show(b[k])}`));
}

export function explain(entries: Entry[]): EntryDetail[] {
	let book: Book | null = null;
	return entries.map(({ n, at, by, who, text, op }) => {
		const before: Book | null = book;
		const find = (c: string, id: string) => (((before as Record<string, unknown> | null)?.[c] ?? []) as Array<{ id: string }>).find((x) => x.id === id);
		let what: string = op.t;
		let changes: string[] = [];
		if (op.t === 'init') changes = changed({}, op.settings);
		else if (op.t === 'settings') changes = changed(before?.settings, { ...before?.settings, ...op.settings });
		else if (op.t === 'put') {
			what = `put ${op.c} ${op.r.id}`;
			changes = changed(find(op.c, op.r.id), op.r);
		} else if (op.t === 'del') {
			what = `del ${op.c} ${op.id}`;
			changes = [...changed(find(op.c, op.id)), ...(op.reason ? [`reason: ${op.reason}`] : [])];
		} else if (op.t === 'reverse') {
			what = `reverse payments ${op.id}`;
			changes = [`reason: ${op.reason}`];
		} else {
			what = `${op.t} ${op.month}`;
			changes = [op.t === 'close' ? `charges: ${op.charges.length}` : `reason: ${op.reason}`];
		}
		book = apply(book, op);
		return { n, at, ...(by ? { by } : {}), ...(who ? { who } : {}), text, what, changes };
	});
}
