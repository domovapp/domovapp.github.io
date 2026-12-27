/**
 * Архив във файл (RG-19): един JSON с версия на формата и целия дневник. Когато има документи с файлове,
 * архивът е .zip: същият JSON (arhiv.json) и папка faylove с файловете (RG-85).
 */
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { extOf, usedFiles } from '../core/files.ts';
import { audit, badClosing } from '../core/audit.ts';
import { apply, FORMAT_VERSION, newId, replay, type Entry } from '../core/ops.ts';
import type { Book } from '../core/types.ts';
import type { StoredBook } from './db.ts';
import { DEMO } from './demo.ts';
import { fileBlob } from './files.ts';
import { log } from './log.ts';
import { extract, type People } from './people.ts';

interface BackupFile {
	format: 'domovapp';
	version: number;
	exportedAt: string;
	book: { id: string; name: string; entries: Entry[]; people?: People };
}

export function backupFileName(name: string, date = new Date(), people = true): string {
	const safe = name.replace(/[^\p{L}\p{N} _-]+/gu, '').trim().replace(/\s+/g, '-') || 'vhod';
	const d = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
	return `domovapp-${safe}-${d}${people ? '' : '-bez-imena'}.json`;
}

/** withPeople = false: архив без имена и телефони — за споделяне или за помощ. */
export function backupText(rec: StoredBook, withPeople = true): string {
	const data: BackupFile = {
		format: 'domovapp',
		version: FORMAT_VERSION,
		exportedAt: new Date().toISOString(),
		// Архив от демото се отваря като обикновена книга, със свой номер.
		book: { id: rec.id === DEMO ? newId('es') : rec.id, name: rec.name, entries: rec.entries.map(({ who: _, ...e }) => e), people: withPeople ? rec.people : {} }
	};
	return JSON.stringify(data, null, 1);
}

export const FILES_DIR = 'faylove';

/** Връща колко файла липсват: те не са в архива, защото ги няма и тук. */
export async function downloadBackup(rec: StoredBook, withPeople = true): Promise<number> {
	const text = backupText(rec, withPeople);
	let blob = new Blob([text], { type: 'application/json' });
	let name = backupFileName(rec.name, new Date(), withPeople);
	let missing = 0;
	// Архивът без имена е за споделяне: документите често са пълни с имена и не влизат в него.
	const used = withPeople ? [...usedFiles(replay(rec.entries)!).keys()] : [];
	if (used.length) {
		const files: Record<string, Uint8Array> = { 'arhiv.json': strToU8(text) };
		for (const k of used) {
			const b = await fileBlob(rec.id, k);
			if (b) files[`${FILES_DIR}/${k}`] = new Uint8Array(await b.arrayBuffer());
			else missing++;
		}
		// PDF и снимките вече са компресирани: само се събират в един файл.
		blob = new Blob([zipSync(files, { level: 0 }) as Uint8Array<ArrayBuffer>], { type: 'application/zip' });
		name = name.replace(/\.json$/, '.zip');
	}
	const a = document.createElement('a');
	a.href = URL.createObjectURL(blob);
	a.download = name;
	a.click();
	setTimeout(() => URL.revokeObjectURL(a.href), 2000);
	log('archive', `Изтеглен архив${withPeople ? '' : ' без имена'}, ${rec.entries.length} записа${used.length ? `, ${used.length - missing} файла` : ''}`);
	return missing;
}

export interface ParsedBackup {
	id: string;
	name: string;
	entries: Entry[];
	people: People;
	exportedAt: string;
	units: number;
	payments: number;
	expenses: number;
	/** Файловете от .zip архив. */
	files: Array<{ ext: string; blob: Blob }>;
	/** Кои файлове ползва книгата. */
	wanted: Set<string>;
	/** Какво в архива не се връзва (RG-148). */
	odd: string[];
}

export async function readBackup(file: File): Promise<ParsedBackup> {
	let data: BackupFile;
	const files: ParsedBackup['files'] = [];
	try {
		const head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
		if (head[0] === 0x50 && head[1] === 0x4b) {
			const zip = unzipSync(new Uint8Array(await file.arrayBuffer()));
			data = JSON.parse(strFromU8(zip['arhiv.json']));
			for (const [k, v] of Object.entries(zip)) if (k.startsWith(`${FILES_DIR}/`) && v.length) files.push({ ext: extOf(k), blob: new Blob([v as Uint8Array<ArrayBuffer>]) });
		} else data = JSON.parse(await file.text());
	} catch {
		throw new Error('Файлът не е архив на Domovapp.');
	}
	if (data?.format !== 'domovapp' || !Array.isArray(data.book?.entries)) throw new Error('Файлът не е архив на Domovapp.');
	if (data.version > FORMAT_VERSION) throw new Error('Архивът е от по-нова версия на Domovapp. Обновете страницата.');
	let book: Book | null = null;
	for (const { op } of data.book.entries) {
		if (badClosing(book, op)) throw new Error('Архивът е повреден: дяловете в приключен месец са невалидни.');
		book = apply(book, op);
	}
	if (!book) throw new Error('Архивът е празен.');
	return {
		id: data.book.id,
		name: data.book.name,
		// До формат 3 контактите са вътре в историята.
		...(data.book.people ? { entries: data.book.entries, people: data.book.people } : extract(data.book.entries)),
		exportedAt: data.exportedAt,
		units: book.units.length,
		payments: book.payments.length,
		expenses: book.expenses.length,
		files,
		wanted: new Set(usedFiles(book).keys()),
		odd: audit(data.book.entries)
	};
}
