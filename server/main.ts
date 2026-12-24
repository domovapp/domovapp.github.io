/**
 * Пускане: node server/main.ts
 * Нова парола за човек: node server/main.ts parola ime@example.com
 * Изгубен телефон, маха втората защита: node server/main.ts telefon ime@example.com
 * Файл за проверка, без лични данни: node server/main.ts proverka
 * Копие на базата преди обновяване, при спрян сървър: node server/main.ts arhiv
 */
process.env.TZ ||= 'Europe/Sofia';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createApp } from './app.ts';
import { backup, hasBackupToday } from './backup.ts';
import { report } from './report.ts';
import { say } from './texts.ts';
import { createUpdates, type Way } from './updates.ts';

const env = process.env;
const root = resolve(import.meta.dirname, '..');
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string };
const data = resolve(env.DATA_DIR || join(root, 'data'));
const web = resolve(env.WEB_DIR || join(root, 'build'));
const port = Number(env.PORT || 8080);
const url = env.PUBLIC_URL?.replace(/\/+$/, '') || undefined;
const backups = join(data, 'backups');
const extra = env.BACKUP_DIR ? resolve(env.BACKUP_DIR) : undefined;
const keep = Math.max(1, Number(env.BACKUP_KEEP || 30));

// Лицензът на Node.js е само в инсталаторите (scripts/pack-server.mjs).
const way: Way = env.DOMOVAPP_DOCKER ? 'docker' : existsSync(join(root, 'NODE-LICENSE.txt')) ? 'installed' : 'code';

const app = createApp({ data, web: existsSync(web) ? web : undefined, version, url, proxy: env.TRUST_PROXY === '1' || !!url, updates: (store) => createUpdates({ version, way, store, url: env.UPDATE_CHECK === '0' ? null : env.UPDATE_URL, files: env.UPDATE_DIR ? { wish: join(env.UPDATE_DIR, 'obnovi'), state: join(env.UPDATE_DIR, 'state.json') } : undefined }) });
const { store, server } = app;
if (store.outdated()) {
	// Преди промяна по базата остава копие от старата.
	if (!store.fresh) backup(store, backups, keep, undefined, `predi-${version}-${Date.now()}.db`);
	store.migrate();
}

const home = url ?? `http://localhost:${port}`;
if (process.argv[2] === 'parola') {
	const link = app.resetLink(process.argv[3] ?? '');
	console.log(link ? `Връзка за нова парола, важи един ден:\n${home}${link}` : 'Няма човек с такъв имейл.');
	store.close();
	process.exit(link ? 0 : 1);
}

if (process.argv[2] === 'telefon') {
	const done = app.dropOtp(process.argv[3] ?? '');
	console.log(done ? 'Втората защита е изключена. Човекът влиза само с паролата и може да я включи пак.' : 'Няма човек с такъв имейл и включена втора защита.');
	store.close();
	process.exit(done ? 0 : 1);
}

if (process.argv[2] === 'arhiv') {
	const file = backup(store, backups, keep, undefined, `predi-${version}-${Date.now()}.db`);
	store.close();
	process.stdout.write(`${file}\n`, () => process.exit(0));
	await new Promise(() => {});
}

if (process.argv[2] === 'proverka') {
	const text = report(store, data, version);
	store.close();
	process.stdout.write(text, () => process.exit(0));
	await new Promise(() => {});
}

/** На Windows няма прозорец с лога: кодът за първото влизане е във файл, който иконата прочита. Изчезва, щом не трябва. */
function codeFile(code: string) {
	if (!env.CODE_FILE) return;
	if (code) writeFileSync(env.CODE_FILE, code);
	else rmSync(env.CODE_FILE, { force: true });
}

function nightly(force = false) {
	try {
		store.sweep();
		// След 3 ч. през нощта; ако тогава сървърът е бил спрян — при следващото пускане.
		if (hasBackupToday(backups) || (!force && new Date().getHours() < 3)) return;
		app.keepFiles(extra, keep);
		store.log('archive', say.log.backup(backup(store, backups, keep, extra)));
	} catch (e) {
		console.error('Архивът на базата не успя:', e);
		store.log('error', say.log.backupFailed((e as Error).message));
	}
}

server.on('error', (e: NodeJS.ErrnoException) => {
	console.error(e.code === 'EADDRINUSE' ? `Порт ${port} е зает от друга програма. Сменете PORT в настройките.` : e);
	process.exit(1);
});
server.listen(port, env.HOST || undefined, () => {
	store.log('app', say.log.start(version));
	console.log(`Domovapp Server ${version} работи на ${home}\nДанните са в ${data}`);
	if (!existsSync(web)) console.log(`Няма готово приложение в ${web}. Направете го: npm run build:server`);
	const code = app.firstCode();
	codeFile(code);
	if (code) console.log(`\n  Първо влизане: отворете ${home}/login\n  Код: ${code}\n`);
	nightly(true);
	setInterval(nightly, 30 * 60_000).unref();
	app.tick();
	setInterval(app.tick, 10 * 60_000).unref();
	setInterval(() => codeFile(app.firstCode()), 60_000).unref();
	app.updates?.resume();
	const updates = () => void app.tickUpdate().catch((e) => console.error(e));
	setTimeout(updates, 20_000).unref();
	setInterval(updates, 30 * 60_000).unref();
});

function stop() {
	server.close(() => {
		store.close();
		process.exit(0);
	});
	server.closeIdleConnections();
	setTimeout(() => process.exit(0), 5000).unref();
}
for (const s of ['SIGTERM', 'SIGINT'] as const) process.on(s, stop);
// Windows няма SIGTERM: услугата затваря входа и така казва „спри“.
if (env.STOP_ON_STDIN === '1') process.stdin.on('end', stop).resume();
