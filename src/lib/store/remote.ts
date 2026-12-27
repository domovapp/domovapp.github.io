/** Връзка с Domovapp Server. В Personal (SERVER = false) този код не се ползва. */
import { FORMAT_VERSION, type Entry, type Op } from '../core/ops.ts';
import { t } from '../texts/index.ts';
import type { StoredBook } from './db.ts';
import type { People } from './people.ts';

export const SERVER = __SERVER__;

export class ApiError extends Error {
	status: number;
	constructor(status: number, message: string) {
		super(message);
		this.status = status;
	}
}

export interface Me {
	id: string;
	name: string;
	email: string;
	/** Технически профил: пълни права. */
	admin: boolean;
	/** Може да създава етажни собствености. */
	manages: boolean;
	/** Включена втора защита (RG-66). */
	second: boolean;
	/** Има имот, на който е съсед. */
	resident: boolean;
}
export type BookRole = 'manager' | 'auditor';
export interface Member {
	id: number;
	name: string;
	email: string | null;
	role: BookRole;
	since: string;
	until: string | null;
	/** Последният ден на заместник (RG-88). */
	expires: string | null;
	pending: boolean;
	second: boolean;
}

/** Започнато предаване на управлението (RG-100). */
export interface Passing {
	id: string;
	me: 'from' | 'to' | null;
	from: string;
	to: string;
	stay: string | null;
	admin: boolean;
}

/** Къде да отиде човек, който вече не е влязъл. Слага се от src/routes/+layout.svelte. */
let onExpired = () => {};
export const whenExpired = (fn: () => void) => (onExpired = fn);

/**
 * Сървърът е на друга версия (RG-115): отворено приложение на телефона научава при първото питане, а не чак след десет минути.
 * must: сървърът отказва да даде книгата на тази версия.
 */
let onOther = (_must: boolean) => {};
export const whenOther = (fn: (must: boolean) => void) => (onOther = fn);
const FORMAT = { 'x-domovapp-format': String(FORMAT_VERSION) };

/** Качва файл както е, без да го превръща в текст. */
export async function upload<T>(path: string, blob: Blob): Promise<T> {
	let r: Response;
	try {
		r = await fetch(`/api/${path}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream', ...FORMAT }, body: blob });
	} catch {
		throw new ApiError(0, t.login.offline);
	}
	return answer<T>(r, path);
}

export async function api<T>(method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown): Promise<T> {
	// Без сървър тук идва само екранът на съседа в демото (RG-168).
	if (!SERVER) return (await import('../sample/neighbor.ts')).answer(method, path, body) as Promise<T>;
	let r: Response;
	try {
		r = await fetch(`/api/${path}`, { method, headers: { ...FORMAT, ...(method === 'POST' ? { 'content-type': 'application/json' } : {}) }, ...(method === 'POST' ? { body: JSON.stringify(body ?? {}) } : {}) });
	} catch {
		throw new ApiError(0, t.login.offline);
	}
	return answer<T>(r, path, method === 'GET');
}
async function answer<T>(r: Response, path: string, reading = false): Promise<T> {
	const version = r.headers.get('x-domovapp');
	// Недописана форма не се губи: само при четене приложението може да се презареди само.
	if (version && (version !== __VERSION__ || r.status === 426)) onOther(r.status === 426 && reading);
	const v = (await r.json().catch(() => ({}))) as T & { error?: string };
	if (r.ok) return v;
	if (r.status === 401 && path !== 'login' && path !== 'join') onExpired();
	throw new ApiError(r.status, v.error ?? t.login.offline);
}

/** Последната видяна версия на всяка книга — за да се познае чужда промяна. */
const seen = new Map<string, number>();

export const remote = {
	list: () => api<Array<{ id: string; name: string; updated: string; role: BookRole; waits?: number }>>('GET', 'books').then((l) => l.map((b): StoredBook => ({ id: b.id, name: b.name, updatedAt: b.updated, entries: [], role: b.role, waits: b.waits }))),
	async get(id: string): Promise<StoredBook | undefined> {
		try {
			const b = await api<StoredBook>('GET', `books/${encodeURIComponent(id)}`);
			seen.set(id, b.rev ?? 0);
			return b;
		} catch (e) {
			if (e instanceof ApiError && e.status === 404) return undefined;
			throw e;
		}
	},
	create: (b: StoredBook, replace: boolean) => api<{ id: string }>('POST', 'books', { id: b.id, entries: b.entries, people: b.people, replace }),
	remove: (id: string) => api('DELETE', `books/${encodeURIComponent(id)}`),
	/** Праща промените. Проверките, времето и номерата са на сървъра. */
	async send(b: StoredBook, items: Array<{ op: Op; text: string }>, admin: boolean): Promise<StoredBook | string> {
		const r = await api<{ error?: string; rev: number; name: string; updatedAt: string; people: People; added: Entry[] }>('POST', `books/${encodeURIComponent(b.id)}/ops`, { rev: b.rev, n: b.entries.length, items, admin });
		if (r.error) return r.error;
		seen.set(b.id, r.rev);
		return { ...b, rev: r.rev, name: r.name, updatedAt: r.updatedAt, people: r.people, entries: [...b.entries, ...r.added] };
	},
	/** Пита на 20 секунди и при връщане в прозореца дали някой друг е променил книгата. */
	watch(current: () => string | null, fn: (id: string) => void): () => void {
		const look = async () => {
			const id = current();
			if (!id || document.hidden || !seen.has(id)) return;
			const r = await api<{ rev: number }>('GET', `books/${encodeURIComponent(id)}/rev`).catch(() => null);
			if (r && r.rev > (seen.get(id) ?? 0)) fn(id);
		};
		const timer = setInterval(look, 20_000);
		addEventListener('focus', look);
		return () => {
			clearInterval(timer);
			removeEventListener('focus', look);
		};
	}
};
