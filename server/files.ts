/** Файловете към документи и сигнали: папка files/<книга>/<отпечатък>.<вид>, извън базата (RG-82). */
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileKey, isRef, matches, TYPES } from '../src/lib/core/files.ts';
import type { FileRef } from '../src/lib/core/types.ts';
import { settle } from './backup.ts';

const NAME = /^[0-9a-f]{64}\.[a-z]{3,4}$/;
const DAY = 864e5;

/** Отговор с файл, а не с JSON. */
export class FileOut {
	path: string;
	type: string;
	name: string;
	/** Снимка и PDF се отварят в браузъра, останалото се сваля. */
	inline: boolean;
	constructor(path: string, ext: string, name: string) {
		this.path = path;
		this.type = TYPES[ext];
		this.name = name;
		this.inline = ['pdf', 'jpg', 'png', 'webp'].includes(ext);
	}
}

/** Отговор, който не е JSON за приложението: манифест, събитие за календара. */
export class TextOut {
	type: string;
	body: string;
	/** Име на файла, ако е за сваляне. */
	name?: string;
	constructor(type: string, body: string, name?: string) {
		this.type = type;
		this.body = body;
		this.name = name;
	}
}

export class Files {
	private root: string;
	constructor(data: string) {
		this.root = join(data, 'files');
	}
	private dir = (book: string) => {
		if (!/^[\w-]{3,60}$/.test(book)) throw new Error('book');
		return join(this.root, book);
	};
	/** Записва съдържанието и връща отпечатъка му; null — видът не е приет или не отговаря на съдържанието. */
	put(book: string, bytes: Buffer, ext: string): FileRef | null {
		if (!Object.hasOwn(TYPES, ext) || !matches(bytes, ext)) return null;
		const ref = { id: createHash('sha256').update(bytes).digest('hex'), ext, size: bytes.length };
		if (!isRef(ref)) return null;
		const dir = this.dir(book);
		mkdirSync(dir, { recursive: true, mode: 0o700 });
		const file = join(dir, fileKey(ref));
		// Името е отпечатъкът, но след спрян ток съдържанието може да липсва: тогава се записва пак.
		if (!existsSync(file) || statSync(file).size !== bytes.length) {
			writeFileSync(`${file}.part`, bytes, { mode: 0o600 });
			settle(`${file}.part`, file);
		} else utimesSync(file, new Date(), new Date());
		return ref;
	}
	path(book: string, key: string): string | null {
		if (!NAME.test(key)) return null;
		const file = join(this.dir(book), key);
		return existsSync(file) ? file : null;
	}
	list = (book: string): string[] => (existsSync(this.dir(book)) ? readdirSync(this.dir(book)).filter((f) => NAME.test(f)) : []);
	/** Върнат архив пак иска файл, който е бил оттеглен: връща му се името. */
	revive(book: string, keys: Iterable<string>): void {
		for (const k of keys) {
			if (!NAME.test(k)) continue;
			const file = join(this.dir(book), k);
			if (!existsSync(file) && existsSync(`${file}.gone`)) renameSync(`${file}.gone`, file);
		}
	}
	/** Записът му е изтрит, но архивът от снощи още го иска: файлът чака keep дни с добавка .gone (RG-145). */
	retire(book: string, keys: Iterable<string>, now = Date.now()): void {
		for (const k of keys) {
			if (!NAME.test(k)) continue;
			const file = join(this.dir(book), k);
			if (!existsSync(file)) continue;
			renameSync(file, `${file}.gone`);
			utimesSync(`${file}.gone`, new Date(now), new Date(now));
		}
	}
	drop(book: string, keys: Iterable<string>): void {
		for (const k of keys) if (NAME.test(k)) rmSync(join(this.dir(book), k), { force: true });
	}
	/** Маха каченото, което никой не записа: затворен прозорец, отказан запис. */
	sweep(book: string, used: Set<string>, now = Date.now(), keep = 30): number {
		let n = 0;
		for (const f of this.list(book)) {
			if (used.has(f) || now - statSync(join(this.dir(book), f)).mtimeMs < DAY) continue;
			this.drop(book, [f]);
			n++;
		}
		for (const f of existsSync(this.dir(book)) ? readdirSync(this.dir(book)) : []) {
			if (f.endsWith('.gone') && now - statSync(join(this.dir(book), f)).mtimeMs > keep * DAY) { rmSync(join(this.dir(book), f)); n++; }
		}
		return n;
	}
	/**
	 * Копие на второто място за архиви: само новите. Изтритото тук там чака още keep дни
	 * с добавка .gone, за да може да се върне заедно с базата от същия ден.
	 */
	copyTo(extra: string, keep: number, now = Date.now()): void {
		if (!existsSync(this.root)) return;
		for (const book of readdirSync(this.root)) {
			if (!/^[\w-]{3,60}$/.test(book)) continue;
			const to = join(extra, 'files', book);
			mkdirSync(to, { recursive: true });
			const here = new Set(this.list(book));
			for (const f of here) {
				if (existsSync(join(to, f)) && statSync(join(to, f)).size === statSync(join(this.root, book, f)).size) continue;
				copyFileSync(join(this.root, book, f), join(to, `${f}.part`));
				renameSync(join(to, `${f}.part`), join(to, f));
			}
			for (const f of readdirSync(to)) {
				if (NAME.test(f) && !here.has(f)) {
					renameSync(join(to, f), join(to, `${f}.gone`));
					utimesSync(join(to, `${f}.gone`), new Date(now), new Date(now));
				} else if (f.endsWith('.gone') && now - statSync(join(to, f)).mtimeMs > keep * DAY) rmSync(join(to, f));
			}
		}
	}
}
