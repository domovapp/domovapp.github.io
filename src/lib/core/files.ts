/**
 * Файловете към документи и сигнали (RG-82). В историята стои само отпечатъкът на съдържанието,
 * видът и големината; самият файл е отделно, за да може да се изтрие наистина.
 */
import type { Book, FileRef } from './types.ts';

/** Приетите видове. Страници и рисунки с код в тях (html, svg) не влизат. */
export const TYPES: Record<string, string> = {
	pdf: 'application/pdf',
	jpg: 'image/jpeg',
	png: 'image/png',
	webp: 'image/webp',
	docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
	xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
	odt: 'application/vnd.oasis.opendocument.text',
	ods: 'application/vnd.oasis.opendocument.spreadsheet',
	doc: 'application/msword',
	xls: 'application/vnd.ms-excel',
	txt: 'text/plain; charset=utf-8'
};
export const IMAGES = ['jpg', 'png', 'webp'];
export const MAX_FILE = 20 * 1024 * 1024;
export const MAX_FILES = 10;

export const extOf = (name: string): string => {
	const e = /\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase() ?? '';
	return e === 'jpeg' ? 'jpg' : e;
};
export const isImage = (f: FileRef) => IMAGES.includes(f.ext);
export const fileKey = (f: Pick<FileRef, 'id' | 'ext'>) => `${f.id}.${f.ext}`;
export const isRef = (f: unknown): f is FileRef => {
	const r = f as FileRef | null;
	return !!r && /^[0-9a-f]{64}$/.test(r.id) && Object.hasOwn(TYPES, r.ext) && Number.isInteger(r.size) && r.size > 0 && r.size <= MAX_FILE;
};

/** Съдържанието отговаря ли на вида: преименуван файл не минава. */
export function matches(bytes: Uint8Array, ext: string): boolean {
	const at = (sig: number[], from = 0) => sig.every((b, i) => bytes[from + i] === b);
	switch (ext) {
		case 'pdf':
			return at([0x25, 0x50, 0x44, 0x46]);
		case 'jpg':
			return at([0xff, 0xd8, 0xff]);
		case 'png':
			return at([0x89, 0x50, 0x4e, 0x47]);
		case 'webp':
			return at([0x52, 0x49, 0x46, 0x46]) && at([0x57, 0x45, 0x42, 0x50], 8);
		case 'docx':
		case 'xlsx':
		case 'odt':
		case 'ods':
			return at([0x50, 0x4b, 0x03, 0x04]);
		case 'doc':
		case 'xls':
			return at([0xd0, 0xcf, 0x11, 0xe0]);
		case 'txt':
			return bytes.length > 0 && !bytes.subarray(0, 4096).includes(0);
	}
	return false;
}

/** Всички файлове, които книгата ползва, по един път. */
export function usedFiles(book: Book): Map<string, FileRef> {
	const out = new Map<string, FileRef>();
	for (const l of [book.docs, book.issues]) for (const x of l) for (const f of x.files) out.set(fileKey(f), f);
	return out;
}

/** Име за сваляне: заглавието на документа, а не името, с което е качен файлът. */
export function fileName(title: string, f: FileRef, i = 0): string {
	const safe = title.replace(/[^\p{L}\p{N} ._-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80).replace(/[ .]+$/, '') || 'Файл';
	return `${safe}${i ? `-${i + 1}` : ''}.${f.ext}`;
}
