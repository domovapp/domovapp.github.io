/** Нощен архив на цялата база: по един файл за всеки ден, старите над keep се трият. */
import { closeSync, copyFileSync, existsSync, fsyncSync, mkdirSync, openSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { todayIso } from '../src/lib/core/months.ts';
import type { Store } from './db.ts';
import { say } from './texts.ts';

const NAME = /^domovapp-\d{4}-\d\d-\d\d\.db$/;
/** Копията преди обновяване: пазят се последните пет. */
const BEFORE = /^predi-.*-(\d+)\.db$/;

const today = () => `domovapp-${todayIso()}.db`;
const trim = (dir: string, keep: number) => {
	for (const f of readdirSync(dir).filter((x) => NAME.test(x)).sort().slice(0, -keep)) rmSync(join(dir, f));
};
/** Съдържанието е на диска, преди файлът да получи името си: спрян ток не оставя празен архив с правилно име. */
export function settle(part: string, file: string): void {
	const f = openSync(part, 'r+');
	try {
		fsyncSync(f);
	} finally {
		closeSync(f);
	}
	renameSync(part, file);
}

export function backup(store: Store, dir: string, keep = 30, name = today()): string {
	mkdirSync(dir, { recursive: true });
	const file = join(dir, name);
	// Първо под временно име: наполовина записан файл не се брои за архив.
	const part = `${file}.part`;
	rmSync(part, { force: true });
	store.copyTo(part);
	settle(part, file);
	trim(dir, keep);
	const at = (f: string) => Number(BEFORE.exec(f)![1]);
	for (const f of readdirSync(dir).filter((x) => BEFORE.test(x)).sort((a, b) => at(a) - at(b)).slice(0, -5)) rmSync(join(dir, f));
	return file;
}
export const hasBackupToday = (dir: string) => existsSync(join(dir, today()));

/** Какво става с второто място. Без грешка — работи. */
export interface Outside {
	/** Последното успешно копие там. */
	ok?: string;
	error?: string;
	/** От кога не отговаря. */
	since?: string;
}
export interface Night {
	store: Store;
	/** Основното място, на същия диск. */
	backups: string;
	keep: number;
	/** Второто място: NAS, външен диск, папка в облака. */
	extra?: string;
	sweepFiles: () => void;
	copyFiles: (to: string) => void;
}
/**
 * Нощната работа. Всяка стъпка е отделно: спрял NAS не бива да спре основния архив, а второто място се опитва пак
 * на всеки половин час, докато се появи.
 */
export function nightly({ store, backups, keep, extra, sweepFiles, copyFiles }: Night, force = false, now = new Date()): void {
	const step = (f: () => void) => {
		try {
			f();
		} catch (e) {
			console.error('Архивът на базата не успя:', e);
			store.log('error', say.log.backupFailed((e as Error).message));
		}
	};
	step(() => store.sweep());
	// След 3 ч. през нощта; ако тогава сървърът е бил спрян — при следващото пускане.
	if (!force && now.getHours() < 3) return;
	if (!hasBackupToday(backups))
		step(() => {
			const file = backup(store, backups, keep);
			store.log('archive', say.log.backup(file));
			sweepFiles();
		});
	if (!extra) return void (store.setting('backup') && store.set('backup', {}));
	const was = store.setting<Outside>('backup') ?? {};
	try {
		if (hasBackupToday(extra) || !hasBackupToday(backups)) return;
		copyFiles(extra);
		mkdirSync(extra, { recursive: true });
		const to = join(extra, today());
		copyFileSync(join(backups, today()), `${to}.part`);
		renameSync(`${to}.part`, to);
		trim(extra, keep);
		store.set('backup', { ok: now.toISOString() } satisfies Outside);
	} catch (e) {
		const error = (e as Error).message;
		// Опитва се често, а се записва веднъж на ден.
		if (store.once(`backup|${todayIso(now)}`)) store.log('error', say.log.backupOut(error));
		store.set('backup', { ok: was.ok, error, since: was.since ?? now.toISOString() } satisfies Outside);
	}
}
