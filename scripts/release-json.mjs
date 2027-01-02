/**
 * release.json за изданието в GitHub: версия, какво е новото и отпечатък на всеки инсталатор. Чете го server/release.ts.
 * node scripts/release-json.mjs папка-с-файловете [release.json, към който се добавят]
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const [dir, base] = process.argv.slice(2);
const version = process.env.VERSION || JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
const old = base && existsSync(base) ? JSON.parse(readFileSync(base, 'utf8')) : null;
if (old && old.version !== version) throw new Error(`${base} е за ${old.version}, а не за ${version}`);

const files = { ...old?.files };
// Файловете с версия в името са същите, но за хората (RG-178): сървърите търсят имената без нея.
for (const name of readdirSync(dir).filter((x) => /^[^_]+\.(exe|deb|pkg)$/.test(x))) {
	const body = readFileSync(join(dir, name));
	files[name] = { sha256: createHash('sha256').update(body).digest('hex'), size: body.length };
}

const notes = readFileSync(join(root, 'CHANGELOG.md'), 'utf8')
	.split(/^## /m)
	.slice(1, 16)
	.map((x) => {
		const [head, ...rest] = x.trim().split('\n');
		const [v, date = ''] = head.split(' — ');
		return { version: v.trim(), date: date.trim(), items: rest.filter((l) => l.startsWith('- ')).map((l) => l.slice(2).trim()) };
	});
if (!process.env.VERSION && notes[0]?.version !== version) throw new Error(`В CHANGELOG.md няма ${version}`);
writeFileSync(join(dir, 'release.json'), `${JSON.stringify({ version, at: old?.at ?? new Date().toISOString(), files, notes }, null, '\t')}\n`);
console.log(`release.json: ${version}, ${Object.keys(files).join(', ')}`);
