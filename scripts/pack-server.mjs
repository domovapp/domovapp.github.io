/**
 * Събира в една папка това, което влиза в инсталаторите: сървъра и готовото приложение, същите файлове като в Dockerfile.
 * node scripts/pack-server.mjs папка [node.exe | node]
 */
import { chmodSync, cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const [to, exe = process.execPath] = process.argv.slice(2);
if (!to) throw new Error('Къде?');
const stage = resolve(to);
rmSync(stage, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });

const skip = (path) => !/\.test\.ts$|tsconfig\.json$/.test(path);
for (const path of ['build', 'server', 'src/lib/core', 'src/lib/store/people.ts', 'package.json', 'LICENSE', 'NOTICE'])
	cpSync(join(root, path), join(stage, path), { recursive: true, filter: skip });

const node = join(stage, process.platform === 'win32' ? 'node.exe' : 'node');
cpSync(exe, node);
chmodSync(node, 0o755);
// На Windows лицензът е до node.exe, а на Mac и Linux — над папка bin.
const license = [join(dirname(exe), 'LICENSE'), join(dirname(exe), '..', 'LICENSE')].find((x) => existsSync(x));
if (!license) throw new Error(`Няма лиценза на Node.js до ${exe}`);
cpSync(license, join(stage, 'NODE-LICENSE.txt'));
console.log(`Събрано в ${stage}`);
