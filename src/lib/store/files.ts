/**
 * Самите файлове към документи и сигнали. В Personal са в отделна база на браузъра,
 * в Domovapp Server — в папка на сървъра. Книгата пази само отпечатъците им (RG-82).
 */
import { extOf, fileKey, IMAGES, matches, MAX_FILE, TYPES, usedFiles } from '../core/files.ts';
import type { Book, FileRef } from '../core/types.ts';
import { t } from '../texts/index.ts';
import { DEMO } from './demo.ts';
import { inStore, openDb } from './idb.ts';
import { api, ApiError, SERVER, upload } from './remote.ts';

const DB = 'domovapp-files';
const STORE = 'files';
type Row = { key: string; blob: Blob };

const tx = <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>) => inStore(() => openDb(DB, (db) => void db.createObjectStore(STORE, { keyPath: 'key' })), STORE, mode, fn);
const at = (book: string, key: string) => `${book}/${key}`;
const range = (book: string) => IDBKeyRange.bound(`${book}/`, `${book}/\uffff`);
/** Къде са файловете на книгата: в базата на браузъра, а на демото — в паметта (RG-168). */
const place = async (book: string) =>
	!SERVER && book === DEMO
		? (await import('../sample/neighbor.ts')).demoFiles
		: {
				get: (key: string) => tx<Row | undefined>('readonly', (s) => s.get(at(book, key))).then((r) => r?.blob),
				put: (key: string, blob: Blob) => tx('readwrite', (s) => s.put({ key: at(book, key), blob } satisfies Row)),
				keys: async () => (await tx('readonly', (s) => s.getAllKeys(range(book)))).map((k) => String(k).slice(book.length + 1)),
				drop: (key: string) => tx('readwrite', (s) => s.delete(at(book, key)))
			};

/** Снимка от телефон е 5–10 MB и носи мястото, където е направена. Смалена е под 1 MB и без него. */
async function shrink(file: File): Promise<{ blob: Blob; ext: string }> {
	const side = 2000;
	const img = await createImageBitmap(file, { imageOrientation: 'from-image' });
	const k = Math.min(1, side / Math.max(img.width, img.height));
	const c = document.createElement('canvas');
	c.width = Math.round(img.width * k);
	c.height = Math.round(img.height * k);
	const g = c.getContext('2d')!;
	// Прозрачното в PNG става бяло, а не черно.
	g.fillStyle = '#fff';
	g.fillRect(0, 0, c.width, c.height);
	g.drawImage(img, 0, 0, c.width, c.height);
	img.close();
	const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/jpeg', 0.82));
	if (!blob) throw new Error('canvas');
	return { blob, ext: 'jpg' };
}

/** Подготвя избран файл: проверява вида и съдържанието, смалява снимките. */
async function prepare(file: File, imagesOnly: boolean): Promise<{ blob: Blob; ext: string }> {
	const ext = extOf(file.name);
	if (IMAGES.includes(ext) || file.type.startsWith('image/')) {
		try {
			return await shrink(file);
		} catch {
			throw new Error(t.files.badImage(file.name));
		}
	}
	if (imagesOnly || !Object.hasOwn(TYPES, ext)) throw new Error(t.files.badType(file.name));
	if (file.size > MAX_FILE) throw new Error(t.files.tooBig(file.name));
	if (!matches(new Uint8Array(await file.slice(0, 4096).arrayBuffer()), ext)) throw new Error(t.files.badType(file.name));
	return { blob: file, ext };
}

async function hash(blob: Blob): Promise<string> {
	const h = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
	return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** root: 'books' за домоуправителя, 'home' за съседа. */
export type Root = 'books' | 'home';
const base = (root: Root, book: string) => `${root}/${encodeURIComponent(book)}`;

async function store(book: string, blob: Blob, ext: string, root: Root): Promise<FileRef> {
	if (SERVER) return upload<FileRef>(`${base(root, book)}/files?ext=${ext}`, blob);
	const ref = { id: await hash(blob), ext, size: blob.size };
	try {
		await (await place(book)).put(fileKey(ref), blob);
	} catch (e) {
		throw new Error((e as Error | null)?.name === 'QuotaExceededError' ? t.files.full : t.files.failed);
	}
	return ref;
}
export async function addFile(book: string, file: File, o: { root?: Root; imagesOnly?: boolean } = {}): Promise<FileRef> {
	const p = await prepare(file, !!o.imagesOnly);
	return store(book, p.blob, p.ext, o.root ?? 'books');
}

/** Адрес, от който файлът се показва или сваля. Временният адрес се освобождава от done(). */
export async function fileUrl(book: string, f: FileRef, name: string, root: Root = 'books'): Promise<{ url: string; done: () => void } | null> {
	if (SERVER) return { url: `/api/${base(root, book)}/file?f=${fileKey(f)}&n=${encodeURIComponent(name)}`, done: () => undefined };
	const blob = await (await place(book)).get(fileKey(f)).catch(() => undefined);
	if (!blob) return null;
	const url = URL.createObjectURL(new Blob([blob], { type: TYPES[f.ext] }));
	return { url, done: () => URL.revokeObjectURL(url) };
}

export const fileKeys = async (book: string): Promise<Set<string>> =>
	SERVER ? new Set(await api<string[]>('GET', `books/${encodeURIComponent(book)}/files`)) : new Set(await (await place(book)).keys());

/** Personal: файл, който вече не е към нищо, се трие. На сървъра го прави сървърът. */
export async function dropUnused(id: string, book: Book): Promise<void> {
	if (SERVER) return;
	const used = usedFiles(book);
	for (const k of await fileKeys(id)) if (!used.has(k)) await (await place(id)).drop(k);
}
export const dropAll = (id: string): Promise<unknown> => (SERVER ? Promise.resolve() : tx('readwrite', (s) => s.delete(range(id))).catch(() => undefined));

/** Съдържанието на един файл — за архива. */
export async function fileBlob(book: string, key: string): Promise<Blob | null> {
	if (!SERVER) return (await (await place(book)).get(key)) ?? null;
	const r = await fetch(`/api/${base('books', book)}/file?f=${key}`);
	if (r.status === 404) return null;
	if (!r.ok) throw new ApiError(r.status, t.login.offline);
	return r.blob();
}

/**
 * Връща файлове от архив: всеки се познава по съдържанието си, а не по името.
 * wanted — кои липсват; връща колко са намерени.
 */
export async function restoreFiles(book: string, files: Array<{ ext: string; blob: Blob }>, wanted: Set<string>): Promise<number> {
	let n = 0;
	for (const f of files) {
		if (SERVER) {
			// Отпечатъкът се смята на сървъра: на адрес без https браузърът не може.
			if (![...wanted].some((k) => k.endsWith(`.${f.ext}`))) continue;
			const ref = await store(book, f.blob, f.ext, 'books');
			if (wanted.has(fileKey(ref))) n++;
			continue;
		}
		if (!wanted.has(`${await hash(f.blob)}.${f.ext}`)) continue;
		await store(book, f.blob, f.ext, 'books');
		n++;
	}
	return n;
}
