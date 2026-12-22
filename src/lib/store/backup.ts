/** Архив във файл (RG-19): един JSON с версия на формата и целия дневник. */
import { FORMAT_VERSION, replay, type Entry } from '../core/ops.ts';
import type { StoredBook } from './db.ts';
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
		book: { id: rec.id, name: rec.name, entries: rec.entries.map(({ who: _, ...e }) => e), people: withPeople ? rec.people : {} }
	};
	return JSON.stringify(data, null, 1);
}

export function downloadBackup(rec: StoredBook, withPeople = true): void {
	const blob = new Blob([backupText(rec, withPeople)], { type: 'application/json' });
	const a = document.createElement('a');
	a.href = URL.createObjectURL(blob);
	a.download = backupFileName(rec.name, new Date(), withPeople);
	a.click();
	setTimeout(() => URL.revokeObjectURL(a.href), 2000);
	log('archive', `Изтеглен архив${withPeople ? '' : ' без имена'}, ${rec.entries.length} записа`);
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
}

export async function readBackup(file: File): Promise<ParsedBackup> {
	let data: BackupFile;
	try {
		data = JSON.parse(await file.text());
	} catch {
		throw new Error('Файлът не е архив на Domovapp.');
	}
	if (data?.format !== 'domovapp' || !Array.isArray(data.book?.entries)) throw new Error('Файлът не е архив на Domovapp.');
	if (data.version > FORMAT_VERSION) throw new Error('Архивът е от по-нова версия на Domovapp. Обновете страницата.');
	const book = replay(data.book.entries);
	if (!book) throw new Error('Архивът е празен.');
	return {
		id: data.book.id,
		name: data.book.name,
		// До формат 3 контактите са вътре в историята.
		...(data.book.people ? { entries: data.book.entries, people: data.book.people } : extract(data.book.entries)),
		exportedAt: data.exportedAt,
		units: book.units.length,
		payments: book.payments.length,
		expenses: book.expenses.length
	};
}
