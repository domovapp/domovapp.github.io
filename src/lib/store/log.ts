/**
 * Технически лог (RG-56): какво е правено в приложението на това устройство. Промените в книгата
 * са в нейната история; тук са действията около нея и грешките. Не влиза в архива и не излиза
 * от браузъра, освен ако Администраторът не изтегли файла.
 */
import { explain } from '../core/log.ts';
import type { Entry } from '../core/ops.ts';
import { currentId } from './db.ts';
import { role } from './role.svelte.ts';

export type LogKind = 'app' | 'page' | 'book' | 'archive' | 'file' | 'role' | 'refused' | 'error';
export interface LogEvent {
	at: string;
	kind: LogKind;
	text: string;
	by?: 'admin';
	/** Коя книга е била отворена. */
	book?: string;
}

const DB = 'domovapp-log';
const STORE = 'events';
/** Пазят се последните толкова действия. */
export const LOG_KEEP = 20_000;

function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
	return new Promise((resolve, reject) => {
		const open = indexedDB.open(DB, 1);
		open.onupgradeneeded = () => open.result.createObjectStore(STORE, { autoIncrement: true });
		open.onerror = () => reject(open.error);
		open.onsuccess = () => {
			const db = open.result;
			const t = db.transaction(STORE, mode);
			const req = fn(t.objectStore(STORE));
			t.oncomplete = () => (db.close(), resolve(req.result));
			t.onabort = t.onerror = () => (db.close(), reject(t.error));
		};
	});
}

/** Записва действие. Никога не пречи на работата: ако не успее, просто го няма в лога. */
export function log(kind: LogKind, text: string): void {
	try {
		const e: LogEvent = { at: new Date().toISOString(), kind, text: text.slice(0, 2000), book: currentId() ?? undefined, ...(role.admin ? { by: 'admin' as const } : {}) };
		tx('readwrite', (s) => s.add(e)).catch(() => undefined);
	} catch {
		// Частен режим или спряно хранилище.
	}
}

/** Маха най-старите действия над LOG_KEEP. Вика се веднъж при отваряне. */
export async function trimLog(): Promise<void> {
	const keys = await tx('readonly', (s) => s.getAllKeys()).catch(() => []);
	if (keys.length > LOG_KEEP) await tx('readwrite', (s) => s.delete(IDBKeyRange.upperBound(keys[keys.length - LOG_KEEP - 1])) as IDBRequest).catch(() => undefined);
}

/** Администраторът може всичко (RG-56), и да изчисти действията. Остава ред, че логът е изчистен. */
export async function clearLog(): Promise<void> {
	await tx('readwrite', (s) => s.clear() as IDBRequest);
	log('role', 'Логът на действията е изчистен');
}

/** Действията за тази книга и общите за приложението. */
export async function readLog(book: string): Promise<LogEvent[]> {
	const all = (await tx('readonly', (s) => s.getAll() as IDBRequest<LogEvent[]>).catch(() => [])) as LogEvent[];
	return all.filter((e) => !e.book || e.book === book);
}

export interface LogRow {
	at: string;
	kind: LogKind | 'data';
	by: string;
	text: string;
	details: string;
}

/** Промените и действията заедно, по време. */
export function logRows(entries: Entry[], events: LogEvent[]): LogRow[] {
	const by = (x: { by?: 'admin' }) => (x.by ? 'Администратор' : 'Домоуправител');
	return [
		...explain(entries).map((e): LogRow => ({ at: e.at, kind: 'data', by: by(e), text: `№ ${e.n} ${e.text}`, details: [e.what, ...e.changes].join(' | ') })),
		...events.map((e): LogRow => ({ at: e.at, kind: e.kind, by: by(e), text: e.text, details: '' }))
	].sort((a, b) => a.at.localeCompare(b.at));
}

/** Лог файл: едно действие на ред. */
export const logText = (rows: LogRow[]) => rows.map((r) => [r.at, r.kind.toUpperCase(), r.by, r.text, r.details].filter(Boolean).join('\t').replace(/[\r\n]+/g, ' ')).join('\n') + '\n';
