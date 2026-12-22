/**
 * Автоматичен архив в папка (RG-48): след всяка промяна файлът за деня се презаписва.
 * Работи в Chrome и Edge на компютър (File System Access). Другаде остава напомнянето.
 * Изборът на папка е отделно от книгата: не е част от архива и не пречи на записа.
 */
import { usedFiles } from '../core/files.ts';
import { replay } from '../core/ops.ts';
import { backupFileName, backupText, FILES_DIR } from './backup.ts';
import { listBooks, type StoredBook } from './db.ts';
import { fileBlob } from './files.ts';
import { log } from './log.ts';
import { SERVER } from './remote.ts';

type Permission = 'granted' | 'denied' | 'prompt';
interface Folder extends FileSystemDirectoryHandle {
	queryPermission?(o: { mode: 'readwrite' }): Promise<Permission>;
	requestPermission?(o: { mode: 'readwrite' }): Promise<Permission>;
}
type Picker = (o: { id: string; mode: 'readwrite'; startIn: 'documents' }) => Promise<Folder>;

interface FolderRec {
	/** Книгата, за която е папката. */
	id: string;
	folder: Folder;
	/** Добавка към името, ако има друга книга със същото име. */
	tag: string;
	lastAt?: string;
	/** Брой записи в последния файл. */
	entries?: number;
}

const DB = 'domovapp-folders';
const STORE = 'folders';
function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
	return new Promise((resolve, reject) => {
		const open = indexedDB.open(DB, 1);
		open.onupgradeneeded = () => open.result.createObjectStore(STORE, { keyPath: 'id' });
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

/** off — не е избрана папка; on — работи; ask — браузърът иска разрешение пак; error — не успя. */
export type ArchiveState = 'off' | 'on' | 'ask' | 'error';

class Archive {
	state = $state<ArchiveState>('off');
	error = $state('');
	private rec = $state.raw<FolderRec | null>(null);
	private pending: StoredBook | null = null;
	private busy: Promise<void> | null = null;

	readonly folderName = $derived(this.rec?.folder.name ?? '');
	readonly lastAt = $derived(this.rec?.lastAt);
	get supported() {
		return !SERVER && typeof window !== 'undefined' && 'showDirectoryPicker' in window;
	}

	/** При отваряне на книга: има ли папка и позволено ли е да се пише в нея. */
	async load(book: StoredBook): Promise<void> {
		this.pending = null;
		this.error = '';
		this.rec = this.supported ? ((await tx<FolderRec | undefined>('readonly', (s) => s.get(book.id)).catch(() => undefined)) ?? null) : null;
		if (!this.rec) return void (this.state = 'off');
		const allowed = await this.rec.folder.queryPermission?.({ mode: 'readwrite' }).catch(() => 'prompt' as const);
		this.state = !allowed || allowed === 'granted' ? 'on' : 'ask';
		// Промени, които не са стигнали до папката (затворен браузър, спряно разрешение).
		if ((this.rec.entries ?? 0) < book.entries.length) this.write(book);
	}

	/** Избор на папка. Връща текст на грешката или null. */
	async choose(book: StoredBook): Promise<string | null> {
		let folder: Folder;
		try {
			folder = await (window as unknown as { showDirectoryPicker: Picker }).showDirectoryPicker({ id: 'domovapp', mode: 'readwrite', startIn: 'documents' });
		} catch (e) {
			// Затворен прозорец за избор не е грешка.
			return (e as Error).name === 'AbortError' ? null : 'Папката не може да се ползва. Изберете друга, например в „Документи“.';
		}
		const twin = (await listBooks()).some((b) => b.id !== book.id && b.name === book.name);
		this.rec = { id: book.id, folder, tag: twin ? `-${book.id.slice(-4)}` : '' };
		this.state = 'on';
		log('archive', `Избрана папка за автоматичен архив „${folder.name}“`);
		await this.write(book);
		return this.error || null;
	}

	/** Браузърът пита пак след рестарт. Вика се от натискане на бутон. */
	async resume(book: StoredBook): Promise<void> {
		if (!this.rec) return;
		const p = await this.rec.folder.requestPermission?.({ mode: 'readwrite' }).catch(() => 'denied' as const);
		if (p && p !== 'granted') return;
		this.state = 'on';
		await this.write(book);
	}

	async stop(id: string): Promise<void> {
		await this.busy;
		await tx('readwrite', (s) => s.delete(id)).catch(() => undefined);
		log('archive', 'Спрян автоматичен архив');
		if (this.rec?.id === id) {
			this.rec = null;
			this.state = 'off';
			this.error = '';
		}
	}

	/** Записва книгата. Докато пише, помни само най-новата. Не спира работата, ако не успее. */
	write(book: StoredBook): Promise<void> {
		if (!this.rec || this.rec.id !== book.id || this.state === 'ask') return Promise.resolve();
		this.pending = book;
		this.busy ??= this.flush().finally(() => (this.busy = null));
		return this.busy;
	}

	/** Новите файлове отиват в подпапка faylove. Старите не се пипат: името е отпечатък на съдържанието. */
	private async copyFiles(folder: Folder, book: StoredBook): Promise<void> {
		const used = [...usedFiles(replay(book.entries)!).keys()];
		if (!used.length) return;
		const dir = await folder.getDirectoryHandle(FILES_DIR, { create: true });
		for (const k of used) {
			if (await dir.getFileHandle(k).then((f) => f.getFile(), () => null).then((f) => !!f?.size)) continue;
			const blob = await fileBlob(book.id, k);
			if (!blob) continue;
			const out = await (await dir.getFileHandle(k, { create: true })).createWritable();
			await out.write(blob);
			await out.close();
		}
	}

	private async flush(): Promise<void> {
		while (this.pending && this.rec) {
			const book = this.pending;
			const rec = this.rec;
			this.pending = null;
			try {
				const text = new Blob([backupText(book)], { type: 'application/json' });
				const file = await rec.folder.getFileHandle(backupFileName(book.name).replace(/\.json$/, `${rec.tag}.json`), { create: true });
				const out = await file.createWritable();
				await out.write(text);
				await out.close();
				if ((await file.getFile()).size !== text.size) throw new Error('size');
				await this.copyFiles(rec.folder, book);
				const next = { ...rec, lastAt: new Date().toISOString(), entries: book.entries.length };
				await tx('readwrite', (s) => s.put(next));
				if (this.rec === rec) this.rec = next;
				this.state = 'on';
				this.error = '';
				log('archive', `Записан автоматичен архив, ${book.entries.length} записа`);
			} catch (e) {
				const name = (e as Error).name;
				log('error', `Автоматичният архив не се записа: ${name} ${(e as Error).message}`);
				this.pending = null;
				if (name === 'NotAllowedError') this.state = 'ask';
				else {
					this.state = 'error';
					this.error = name === 'NotFoundError' ? `Папката „${rec.folder.name}“ вече я няма. Изберете я пак.` : `Архивът в папка „${rec.folder.name}“ не се записа. Има ли място на диска и отворен ли е файлът другаде?`;
				}
			}
		}
	}
}

export const archive = new Archive();
