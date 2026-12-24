/**
 * За пробата на обновяването: събраните файлове стават измислено следващо издание.
 * node scripts/pack-next.mjs папка версия [schupena]
 * schupena: разваля базата и не тръгва, за да се види дали предишната се връща с данните.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [stage, version, broken] = process.argv.slice(2);
const edit = (path, fn) => writeFileSync(join(stage, path), fn(readFileSync(join(stage, path), 'utf8')));
edit('package.json', (s) => s.replace(/"version": "[^"]+"/, `"version": "${version}"`));
if (broken)
	edit(
		'server/main.ts',
		(s) => `${s.slice(0, s.indexOf('const env = '))}
if (!process.argv[2]) {
	const { DatabaseSync } = await import('node:sqlite');
	const db = new DatabaseSync(join(process.env.DATA_DIR!, 'domovapp.db'));
	db.exec("DELETE FROM sessions; UPDATE users SET name = 'Счупено'; PRAGMA user_version = 999");
	db.close();
	console.error('Нарочно счупена версия');
	process.exit(1);
}
${s.slice(s.indexOf('const env = '))}`
	);
console.log(`${stage}: ${version}${broken ? ', счупена' : ''}`);
