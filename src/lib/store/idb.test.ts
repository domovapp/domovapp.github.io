import { afterEach, describe, expect, it, vi } from 'vitest';
import { inStore, openDb } from './idb.ts';

type Req = { result?: unknown; error?: unknown; onsuccess?: () => void; onerror?: () => void; onupgradeneeded?: () => void };
/** Хранилище, което при всяко отваряне прави каквото му е казано. */
function storage(...plan: Array<'ok' | 'fail' | 'silent'>) {
	const dbs: Array<{ closed: number; close: () => void }> = [];
	const waiting: Req[] = [];
	const answer = (r: Req) => {
		const db = { closed: 0, close: () => void db.closed++ };
		dbs.push(db);
		r.result = db;
		r.onsuccess?.();
	};
	const open = vi.fn(() => {
		const r: Req = {};
		const what = plan.shift() ?? 'ok';
		if (what === 'silent') waiting.push(r);
		else queueMicrotask(() => (what === 'ok' ? answer(r) : ((r.error = new Error('връзката е загубена')), r.onerror?.())));
		return r;
	});
	vi.stubGlobal('indexedDB', { open });
	return { open, dbs, late: () => waiting.forEach(answer) };
}
afterEach(() => {
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

describe('хранилището на браузъра', () => {
	it('загубена връзка се отваря пак, а трайна грешка се казва', async () => {
		const s = storage('fail', 'fail', 'ok');
		await openDb('x', () => undefined);
		expect(s.open).toHaveBeenCalledTimes(3);
		const bad = storage('fail', 'fail', 'fail', 'ok');
		await expect(openDb('x', () => undefined)).rejects.toThrow('загубена');
		expect(bad.open).toHaveBeenCalledTimes(3);
	});
	it('мълчащо отваряне не чака вечно, а закъснялата връзка се затваря', async () => {
		vi.useFakeTimers();
		const s = storage('silent', 'ok');
		const got = openDb('x', () => undefined);
		await vi.advanceTimersByTimeAsync(3500);
		expect(await got).toBe(s.dbs[0]);
		s.late();
		expect(s.dbs.map((d) => d.closed)).toEqual([0, 1]);
	});
	it('прекъснато четене се повтаря веднъж, запис — не', async () => {
		let n = 0;
		const db = (breaks: number) => ({
			close: () => undefined,
			transaction: () => {
				const x: { error: unknown; onabort?: () => void; oncomplete?: () => void; objectStore: () => object } = { error: null, objectStore: () => ({}) };
				queueMicrotask(() => (n++ < breaks ? x.onabort?.() : x.oncomplete?.()));
				return x;
			}
		}) as unknown as IDBDatabase;
		const read = () => ({ result: 7 }) as IDBRequest<number>;
		expect(await inStore(async () => db(1), 's', 'readonly', read)).toBe(7);
		n = 0;
		await expect(inStore(async () => db(1), 's', 'readwrite', read)).rejects.toThrow('прекъснат');
		expect(n).toBe(1);
	});
});
