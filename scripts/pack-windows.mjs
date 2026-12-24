/** Събира в windows/stage това, което влиза в инсталатора: node.exe, сървъра и готовото приложение. Същите файлове като в Dockerfile. */
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const stage = join(root, 'windows', 'stage');
rmSync(stage, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });

const skip = (path) => !/\.test\.ts$|tsconfig\.json$/.test(path);
for (const path of ['build', 'server', 'src/lib/core', 'src/lib/store/people.ts', 'package.json', 'LICENSE', 'NOTICE'])
	cpSync(join(root, path), join(stage, path), { recursive: true, filter: skip });
cpSync(join(root, 'windows', 'domovapp.cmd'), join(stage, 'domovapp.cmd'));

const exe = process.env.NODE_EXE || process.execPath;
cpSync(exe, join(stage, 'node.exe'));
const license = join(dirname(exe), 'LICENSE');
if (existsSync(license)) cpSync(license, join(stage, 'NODE-LICENSE.txt'));
else if (process.platform === 'win32') throw new Error('Няма лиценза на Node.js до node.exe');
console.log(`Събрано в ${stage}, Node.js ${process.version}`);
