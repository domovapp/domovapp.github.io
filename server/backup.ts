/** Нощен архив на цялата база: по един файл за всеки ден, старите над keep се трият. */
import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { todayIso } from '../src/lib/core/months.ts';
import type { Store } from './db.ts';

const NAME = /^domovapp-\d{4}-\d\d-\d\d\.db$/;
/** Копията преди обновяване: пазят се последните пет. */
const BEFORE = /^predi-.*-(\d+)\.db$/;

export function backup(store: Store, dir: string, keep = 30, extra?: string, name = `domovapp-${todayIso()}.db`): string {
	mkdirSync(dir, { recursive: true });
	const file = join(dir, name);
	// Първо под временно име: наполовина записан файл не се брои за архив.
	const part = `${file}.part`;
	rmSync(part, { force: true });
	store.copyTo(part);
	renameSync(part, file);
	const trim = (d: string) => {
		for (const f of readdirSync(d).filter((x) => NAME.test(x)).sort().slice(0, -keep)) rmSync(join(d, f));
	};
	trim(dir);
	const at = (f: string) => Number(BEFORE.exec(f)![1]);
	for (const f of readdirSync(dir).filter((x) => BEFORE.test(x)).sort((a, b) => at(a) - at(b)).slice(0, -5)) rmSync(join(dir, f));
	if (extra) {
		mkdirSync(extra, { recursive: true });
		copyFileSync(file, `${join(extra, name)}.part`);
		renameSync(`${join(extra, name)}.part`, join(extra, name));
		trim(extra);
	}
	return file;
}
export const hasBackupToday = (dir: string) => existsSync(join(dir, `domovapp-${todayIso()}.db`));
