/**
 * Съхранение в браузъра (IndexedDB). Всяка етажна собственост е един запис
 * с целия си дневник на операциите. Нищо не напуска устройството.
 * В Domovapp Server същите функции питат сървъра (remote.ts).
 */
import type { Entry } from '../core/ops.ts';
import { demo, DEMO, inDemo, markDemo, restartDemo } from './demo.ts';
import { inStore, openDb } from './idb.ts';
import type { People } from './people.ts';
import { remote, SERVER, type BookRole, type Passing } from './remote.ts';

export interface StoredBook {
	id: string;
	name: string;
	entries: Entry[];
	/** Имена и телефони — отделно от историята, за да се трият наистина (RG-41). */
	people?: People;
	updatedAt: string;
	/** Кога е изтеглен последният архив. */
	lastBackup?: string;
	/** Брой записи към последния архив — за напомнянето (EF-12). */
	backupEntries?: number;
	/** Расте с всеки запис. Така два раздела не си презаписват данните. */
	rev?: number;
	/** Какъв е този човек за книгата — само в Domovapp Server. */
	role?: BookRole;
	/** В списъка на сървъра: колко неща чакат там този човек (RG-162). */
	waits?: number;
	/** Чака ли се новият домоуправител да приеме — само в Domovapp Server. */
	passing?: Passing | null;
}

/** Книгата е променена другаде (друг раздел) след последното зареждане. */
export class ConflictError extends Error {}

const DB = 'domovapp';
const STORE = 'books';

const open = () => openDb(DB, (db) => void db.createObjectStore(STORE, { keyPath: 'id' }));
const tx = <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>) => inStore(open, STORE, mode, fn);

/**
 * Имената на книгите на това устройство, най-скоро отваряната първа. Сайтът пита при всяко посещение,
 * затова не прави празна база, когато няма нищо.
 */
export async function savedNames(): Promise<string[]> {
	if (SERVER || (indexedDB.databases && !(await indexedDB.databases()).some((d) => d.name === DB))) return [];
	return (await listBooks()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map((b) => b.name);
}
export const listBooks = () => SERVER ? remote.list() : tx<StoredBook[]>('readonly', (s) => s.getAll() as IDBRequest<StoredBook[]>);
export const getBook = (id: string): Promise<StoredBook | undefined> => SERVER ? remote.get(id) : id === DEMO ? demo().then((d) => d.rec) : tx<StoredBook | undefined>('readonly', (s) => s.get(id) as IDBRequest<StoredBook | undefined>);

/**
 * Записва книгата. expected е номерът на версията, върху която е направена промяната:
 * ако в базата има друга, не записва нищо. Четенето и записът са в една транзакция.
 * Без expected заменя каквото има (нова книга, възстановяване от архив).
 */
export async function saveBook(b: StoredBook, expected?: number): Promise<StoredBook> {
	if (SERVER) {
		await remote.create(b, true);
		return b;
	}
	if (b.id === DEMO) {
		const d = await demo();
		if (expected !== undefined && (d.rec.rev ?? 0) !== expected) throw new ConflictError();
		return (d.rec = { ...plain(b), rev: (d.rec.rev ?? 0) + 1 });
	}
	const db = await open();
	const saved = await new Promise<StoredBook>((resolve, reject) => {
		const t = db.transaction(STORE, 'readwrite');
		const s = t.objectStore(STORE);
		let next: StoredBook;
		let error: unknown;
		const get = s.get(b.id) as IDBRequest<StoredBook | undefined>;
		get.onsuccess = () => {
			const rev = get.result?.rev ?? 0;
			try {
				if (expected !== undefined && (!get.result || rev !== expected)) throw new ConflictError();
				next = { ...plain(b), rev: rev + 1 };
				s.put(next);
			} catch (e) {
				error = e;
				t.abort();
			}
		};
		t.oncomplete = () => resolve(next);
		t.onabort = t.onerror = () => reject(error ?? t.error ?? new Error('Записът не успя'));
	}).finally(() => db.close());
	announce(b.id);
	return saved;
}

const CHANNEL = 'domovapp';

/** Казва на другите отворени раздели, че книгата е променена. */
function announce(id: string) {
	if (typeof BroadcastChannel === 'undefined') return;
	const c = new BroadcastChannel(CHANNEL);
	c.postMessage(id);
	c.close();
}

/** Извиква fn, когато друг раздел запише книга. Връща функция за спиране. */
export function onOtherTab(fn: (id: string) => void): () => void {
	if (SERVER) return remote.watch(currentId, fn);
	if (typeof BroadcastChannel === 'undefined') return () => {};
	const c = new BroadcastChannel(CHANNEL);
	c.onmessage = (e) => fn(e.data as string);
	return () => c.close();
}
export const deleteBook = (id: string): Promise<unknown> => SERVER ? remote.remove(id) : id === DEMO ? restartDemo() : tx('readwrite', (s) => s.delete(id));

/** Обикновено копие, без прокси обекти — за запис в IndexedDB. */
function plain<T>(v: T): T {
	return JSON.parse(JSON.stringify(v));
}

/** Моли браузъра да не трие данните (Safari и почистване). */
export async function requestPersist(): Promise<boolean> {
	if (!navigator.storage?.persist) return false;
	if (await navigator.storage.persisted?.()) return true;
	return navigator.storage.persist();
}

export async function isPersisted(): Promise<boolean> {
	return (await navigator.storage?.persisted?.()) ?? false;
}

const CURRENT = 'domovapp.current';
export const currentId = () => (inDemo() ? DEMO : localStorage.getItem(CURRENT));
export function setCurrentId(id: string): void {
	markDemo(id === DEMO);
	if (id !== DEMO) localStorage.setItem(CURRENT, id);
}
export const clearCurrentId = () => (inDemo() ? markDemo(false) : localStorage.removeItem(CURRENT));
