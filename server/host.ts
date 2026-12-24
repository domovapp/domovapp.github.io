/**
 * Domovapp Server като програма на компютъра: това, което инсталаторите за Windows, Mac и Linux и хората с команден ред
 * правят с него. На Mac и Linux командата е domovapp, на Windows: "C:\Program Files\Domovapp\domovapp.cmd".
 */
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { accessSync, appendFileSync, chmodSync, chownSync, constants, existsSync, mkdirSync, readFileSync, rmSync, statfsSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { cpus, freemem, networkInterfaces, release, tmpdir, totalmem, uptime, version as osVersion } from 'node:os';
import { join, resolve } from 'node:path';
import { clean } from './report.ts';
import { getSetting, newSettings, setSetting } from './settings.ts';
import { say } from './texts.ts';

const w = say.host;
const app = resolve(import.meta.dirname, '..');
const win = process.platform === 'win32';
const mac = process.platform === 'darwin';
const SERVICE = win ? 'Domovapp' : mac ? 'io.github.domovapp.server' : 'domovapp';
const USER = mac ? '_domovapp' : 'domovapp';
const PLIST = `/Library/LaunchDaemons/${SERVICE}.plist`;

/** Къде стои всичко, което не е програмата. */
const place = (() => {
	if (process.platform === 'linux')
		return { file: '/etc/domovapp/nastroyki.txt', data: '/var/lib/domovapp', code: '/run/domovapp/kod.txt', tools: '/var/cache/domovapp', log: 'journalctl -u domovapp' };
	const root = win ? join(process.env.ProgramData || 'C:\\ProgramData', 'Domovapp') : '/Library/Application Support/Domovapp';
	return { file: join(root, 'nastroyki.txt'), data: join(root, 'danni'), code: join(root, 'vhod', 'kod.txt'), tools: root, log: join(root, 'danni', 'server.log') };
})();

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const key = () => new Promise<void>((r) => process.stdin.once('data', () => r()).once('end', () => r()));
const settings = () => (existsSync(place.file) ? readFileSync(place.file, 'utf8') : '');
const save = (name: string, value: string | null) => writeFileSync(place.file, setSetting(settings(), name, value));
const port = () => Number(getSetting(settings(), 'PORT') || 8080);

let journal = '';
function log(text: string) {
	if (journal) appendFileSync(journal, `${new Date().toISOString()} ${text}\n`);
	else console.log(text);
}
/** ok: приетите резултати; null — всеки. */
function run(ok: number[] | null, cmd: string, ...args: string[]): number {
	const r = spawnSync(cmd, args, { windowsHide: true });
	const code = r.status ?? -1;
	if (journal) log(`${cmd} ${args.join(' ')} → ${code}`);
	if (ok && !ok.includes(code)) throw new Error(`${cmd} ${args.join(' ')}: ${code} ${r.error?.message ?? ''} ${`${r.stdout ?? ''}${r.stderr ?? ''}`.trim()}`);
	return code;
}

/** Порт, който никой не ползва; 8080 често е зает от друга програма. */
async function freePort(): Promise<number> {
	const free = (p: number, host: string) =>
		new Promise<number>((done) => {
			const s = createServer();
			s.once('error', () => done(0));
			s.listen({ port: p, host, exclusive: true }, () => {
				const got = (s.address() as { port: number }).port;
				s.close(() => done(got));
			});
		});
	for (const p of [8080, 8090, 8181, 8765, 0]) {
		const got = (await free(p, '0.0.0.0')) && (await free(p, '127.0.0.1'));
		if (got) return got;
	}
	throw new Error(w.noPort);
}

const get = (path: string) =>
	fetch(`http://127.0.0.1:${port()}${path}`)
		.then((r) => r.json() as Promise<{ ok?: boolean; setup?: boolean }>)
		.catch(() => null);
async function alive(seconds: number): Promise<boolean> {
	for (let i = 0; i < seconds * 2; i++) {
		if ((await get('/api/health'))?.ok) return true;
		await sleep(500);
	}
	return false;
}

function stop() {
	if (win) run(null, 'net', 'stop', SERVICE);
	else if (!mac) run(null, 'systemctl', 'stop', SERVICE);
	else {
		run(null, 'launchctl', 'bootout', `system/${SERVICE}`);
		// bootout се връща, преди сървърът да е свършил.
		for (let i = 0; i < 40 && run(null, 'launchctl', 'print', `system/${SERVICE}`) === 0; i++) run(null, 'sleep', '0.5');
	}
}
async function start() {
	if (win) run([0, 2], 'net', 'start', SERVICE);
	else if (!mac) run([0], 'systemctl', 'start', SERVICE);
	else {
		run(null, 'launchctl', 'enable', `system/${SERVICE}`);
		run([0], 'launchctl', 'bootstrap', 'system', PLIST);
	}
	if (!(await alive(60))) throw new Error(w.silent(place.log));
}
const restart = () => (stop(), start());

/** Адресът за браузъра на този компютър; при първото влизане е с попълнен код. */
async function address(host = 'localhost'): Promise<string | null> {
	const s = await get('/api/session');
	if (!s) return null;
	const home = `http://${host}:${port()}`;
	return s.setup && existsSync(place.code) ? `${home}/login#kod=${readFileSync(place.code, 'utf8').trim()}` : `${home}/`;
}

/** Домашната мрежа: сървърът слуша и за нея, а на Windows се отваря и защитната стена. */
function openLan(on: boolean) {
	save('HOST', on ? '0.0.0.0' : '127.0.0.1');
	if (!win) return;
	run(null, 'netsh', 'advfirewall', 'firewall', 'delete', 'rule', `name=${SERVICE} Server`);
	if (on) run([0], 'netsh', 'advfirewall', 'firewall', 'add', 'rule', `name=${SERVICE} Server`, 'dir=in', 'action=allow', 'protocol=TCP', `localport=${port()}`, 'profile=private,domain');
}

/** Само на Windows: на Mac и Linux услугата идва с пакета. */
function windowsService() {
	const who = `NT SERVICE\\${SERVICE}`;
	const bin = `"${join(app, 'Domovapp.exe')}" usluga`;
	const has = run(null, 'sc.exe', 'query', SERVICE) === 0;
	run([0], 'sc.exe', has ? 'config' : 'create', SERVICE, 'binPath=', bin, 'start=', 'auto', 'obj=', who, 'DisplayName=', 'Domovapp Server');
	run([0], 'sc.exe', 'description', SERVICE, w.about);
	run([0], 'sc.exe', 'failure', SERVICE, 'reset=', '86400', 'actions=', 'restart/5000/restart/60000/restart/60000');

	// Данните вижда само услугата и администраторът на компютъра, а не всеки, който ползва компютъра.
	const [system, admins, users] = ['*S-1-5-18', '*S-1-5-32-544', '*S-1-5-32-545'];
	run([0], 'icacls', place.tools, '/inheritance:r', '/grant:r', `${system}:(OI)(CI)F`, `${admins}:(OI)(CI)F`, `${users}:(OI)(CI)RX`, `${who}:(OI)(CI)RX`);
	run([0], 'icacls', place.data, '/inheritance:r', '/grant:r', `${system}:(OI)(CI)F`, `${admins}:(OI)(CI)F`, `${who}:(OI)(CI)M`);
	run([0], 'icacls', resolve(place.code, '..'), '/grant:r', `${who}:(OI)(CI)M`);
}

/** Вика го инсталаторът: и при първо слагане, и при обновяване. На Windows lan идва от отметката, иначе остава каквото е. */
async function setup(lan?: boolean) {
	const dirs = [resolve(place.file, '..'), place.data, resolve(place.code, '..'), place.tools];
	for (const d of dirs) mkdirSync(d, { recursive: true });
	journal = join(place.tools, 'instalirane.log');
	log(`Domovapp Server, ${process.platform} ${process.arch}`);
	stop();
	if (!existsSync(place.file)) writeFileSync(place.file, newSettings(await freePort(), win ? 'D:\\Domovapp-arhiv' : mac ? '/Volumes/Disk/domovapp' : '/mnt/disk/domovapp'));
	if (win) {
		openLan(!!lan);
		windowsService();
	} else {
		chmodSync(place.file, 0o644);
		if (mac) for (const d of [place.data, resolve(place.code, '..')]) run([0], 'chown', '-R', USER, d);
		if (mac) chmodSync(place.data, 0o700);
	}
	await start();
	journal = '';
	log(w.ready((await address()) ?? ''));
	if (!win && getSetting(settings(), 'HOST') === '127.0.0.1') log(w.localOnly);
}

function remove() {
	stop();
	if (win) {
		run(null, 'sc.exe', 'delete', SERVICE);
		run(null, 'netsh', 'advfirewall', 'firewall', 'delete', 'rule', `name=${SERVICE} Server`);
	} else if (mac) {
		for (const x of [PLIST, '/Applications/Domovapp', '/usr/local/bin/domovapp', join(place.tools, 'cloudflared'), app]) rmSync(x, { recursive: true, force: true });
		run(null, 'pkgutil', '--forget', SERVICE);
		console.log(w.kept(resolve(place.data, '..')));
	} else console.log(w.apt);
}

/** Файлът се отваря в Notepad или в редактора на терминала. Notepad на Windows 11 не казва кога е затворен, затова чакаме Enter. */
async function edit() {
	if (win) {
		spawn('notepad.exe', [place.file], { detached: true, stdio: 'ignore' }).unref();
		console.log(w.edit);
		await key();
	} else spawnSync(process.env.EDITOR || 'nano', [place.file], { stdio: 'inherit' });
	await restart();
	console.log(w.ready(getSetting(settings(), 'PUBLIC_URL') || `http://localhost:${port()}`));
	if (win) await sleep(4000);
}

const id = (flag: string) => Number(spawnSync('id', [flag, USER]).stdout?.toString().trim() || NaN);
/** На Mac и Linux: от името на сървъра, а не на root, за да не останат файлове, които той не може да пише. */
const asServer = () => (win ? {} : { uid: id('-u'), gid: id('-g') });

/** Командите за самата база са в main.ts. */
const main = (stdio: 'inherit' | 'pipe', ...args: string[]) =>
	spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', `--env-file-if-exists=${place.file}`, join(app, 'server', 'main.ts'), ...args], { cwd: app, stdio, encoding: 'utf8', maxBuffer: 50e6, env: { ...process.env, DATA_DIR: place.data }, ...asServer() });
/** Нова парола или изгубен телефон. */
function person(what: string, mail: string): never {
	process.exit(main('inherit', what, mail).status ?? 1);
}

/** Всичко, по което друг може да намери грешка, в един файл и без лични данни. Работи и когато сървърът не тръгва. */
async function check() {
	const out: string[] = [];
	const add = (title: string, text: string) => out.push(`── ${title} ──`, text.trim(), '');
	const tail = (path: string, n: number) => (existsSync(path) ? clean(readFileSync(path, 'utf8').split('\n').slice(-n).join('\n')) : 'няма');
	const command = (cmd: string, ...args: string[]) => {
		const r = spawnSync(cmd, args, { windowsHide: true, encoding: 'utf8' });
		return clean(`${r.stdout ?? ''}${r.stderr ?? ''}`);
	};
	const gb = (n: number) => `${(n / 2 ** 30).toFixed(1)} GB`;
	const disk = existsSync(place.data) ? statfsSync(place.data) : null;
	add('Компютърът', [`${osVersion()} ${release()} ${process.arch}, Node.js ${process.version}`, `Процесор: ${cpus().length} × ${cpus()[0]?.model ?? ''}`, `Памет: ${gb(totalmem())}, свободна ${gb(freemem())}`, `Диск: свободни ${disk ? gb(disk.bavail * disk.bsize) : '?'}`, `Включен от ${Math.round(uptime() / 3600)} ч.`, `Сега: ${new Date().toISOString()}, ${Intl.DateTimeFormat().resolvedOptions().timeZone}`].join('\n'));

	const url = getSetting(settings(), 'PUBLIC_URL');
	const extra = getSetting(settings(), 'BACKUP_DIR');
	let second = 'няма';
	if (extra)
		try {
			accessSync(extra, constants.W_OK);
			second = 'има';
		} catch {
			second = 'има, но папката не се отваря';
		}
	add('Настройки', [`PORT=${port()}`, `HOST=${getSetting(settings(), 'HOST')}`, `Адрес отвън: ${url ? clean(url) : 'няма'}`, `Второ място за архива: ${second}`].join('\n'));

	const from = performance.now();
	const health = await get('/api/health');
	add('Отговаря ли', health ? `${JSON.stringify(health)} за ${Math.round(performance.now() - from)} ms` : 'не');
	add('Услугата', win ? command('sc.exe', 'query', SERVICE) : mac ? command('launchctl', 'print', `system/${SERVICE}`).split('\n').slice(0, 30).join('\n') : command('systemctl', 'status', SERVICE, '--no-pager', '-n', '0'));
	const r = main('pipe', 'proverka');
	add('Сървърът', r.status === 0 ? r.stdout : `Не тръгва (${r.status})\n${clean(`${r.stdout ?? ''}\n${r.stderr ?? ''}`)}`);
	add('Дневник на сървъра', process.platform === 'linux' ? command('journalctl', '-u', SERVICE, '-n', '400', '--no-pager', '-o', 'short-iso').replace(/^(\S+) \S+ /gm, '$1 ') : tail(place.log, 400));
	add('Инсталиране', tail(join(place.tools, 'instalirane.log'), 200));

	const name = 'domovapp-za-proverka.txt';
	const text = `${w.checkHead}\n\n${out.join('\n')}`;
	let file = join(win ? place.tools : process.cwd(), name);
	try {
		writeFileSync(file, text);
	} catch {
		writeFileSync((file = join(tmpdir(), name)), text);
	}
	const { SUDO_UID, SUDO_GID, SUDO_USER } = process.env;
	if (!win && SUDO_UID) chownSync(file, Number(SUDO_UID), Number(SUDO_GID));
	console.log(w.checked(file));
	// Отваря папката с избран файл, за да се прикачи направо.
	if (win) spawn('explorer.exe', [`/select,${file}`], { detached: true, stdio: 'ignore' }).unref();
	else if (mac && SUDO_USER) spawnSync('sudo', ['-u', SUDO_USER, 'open', '-R', file], { stdio: 'ignore' });
	if (win && process.stdin.isTTY) await sleep(5000);
}

/** Програмата на Cloudflare от официалното ѝ място; отпечатъкът се сравнява с обявения в GitHub. */
async function cloudflared(): Promise<string> {
	const exe = join(place.tools, win ? 'cloudflared.exe' : 'cloudflared');
	if (existsSync(exe)) return exe;
	console.log(w.fetching);
	const arch = process.arch === 'arm64' ? 'arm64' : 'amd64';
	const name = win ? 'cloudflared-windows-amd64.exe' : mac ? `cloudflared-darwin-${arch}.tgz` : `cloudflared-linux-${arch}`;
	const load = async (url: string) => {
		const r = await fetch(url, { headers: { 'User-Agent': 'domovapp' } });
		if (!r.ok) throw new Error(`${url}: ${r.status}`);
		return r;
	};
	const repo = 'cloudflare/cloudflared/releases/latest';
	const bytes = Buffer.from(await (await load(`https://github.com/${repo}/download/${name}`)).arrayBuffer());
	// Списъкът на GitHub има ограничение за брой питания от един адрес; тогава остава сигурната връзка до самия файл.
	const list = (await load(`https://api.github.com/repos/${repo}`).then((r) => r.json()).catch(() => null)) as { assets: { name: string; digest?: string }[] } | null;
	const digest = list?.assets.find((x) => x.name === name)?.digest;
	if (digest && digest !== `sha256:${createHash('sha256').update(bytes).digest('hex')}`) throw new Error(w.badFile);
	mkdirSync(place.tools, { recursive: true });
	if (mac) {
		writeFileSync(`${exe}.tgz`, bytes);
		run([0], 'tar', '-xzf', `${exe}.tgz`, '-C', place.tools, 'cloudflared');
		rmSync(`${exe}.tgz`);
	} else writeFileSync(exe, bytes);
	if (!win) chmodSync(exe, 0o755);
	return exe;
}

/** Новото име става известно след няколко секунди. Който го отвори по-рано, помни „няма такъв адрес“ с минути. */
async function known(url: string) {
	const ask = `https://1.1.1.1/dns-query?type=A&name=${new URL(url).hostname}`;
	for (let i = 0; i < 20; i++) {
		const r = await fetch(ask, { headers: { accept: 'application/dns-json' }, signal: AbortSignal.timeout(5000) })
			.then((x) => x.json() as Promise<{ Answer?: unknown[] }>)
			.catch(() => null);
		if (r?.Answer?.length) return;
		await sleep(1500);
	}
}

async function trial() {
	const exe = await cloudflared();
	const before = getSetting(settings(), 'PUBLIC_URL');
	// Останал от прекъсната проба адрес не се връща.
	const back = before.includes('trycloudflare.com') ? '' : before;
	console.log(w.waiting);
	const tunnel = spawn(exe, ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${port()}`], { cwd: place.tools, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true, env: { ...process.env, ...(win ? {} : { HOME: place.tools }) }, ...asServer() });
	process.once('exit', () => tunnel.kill());
	const url = await new Promise<string>((done, fail) => {
		let all = '';
		const late = setTimeout(() => fail(new Error(w.noTunnel)), 60_000);
		tunnel.stderr.on('data', (d: Buffer) => {
			all = (all + d).slice(-20_000);
			const hit = /https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/.exec(all);
			if (hit) {
				clearTimeout(late);
				done(hit[0]);
			}
		});
		tunnel.once('error', fail);
		tunnel.once('exit', () => fail(new Error(w.noTunnel)));
	});
	let ended = false;
	const end = async () => {
		if (ended) return;
		ended = true;
		console.log(w.closing);
		save('PUBLIC_URL', back || null);
		tunnel.kill();
		await restart();
		process.exit(0);
	};
	// Enter, Ctrl+C или затваряне на прозореца.
	for (const s of ['SIGINT', 'SIGHUP', 'SIGTERM', 'SIGBREAK'] as const) if (win || s !== 'SIGBREAK') process.on(s, () => void end());
	tunnel.once('exit', () => void end());
	save('PUBLIC_URL', url);
	await restart();
	await known(url);
	console.log(w.trial(url));
	// Страницата с QR код е на този компютър; explorer я отваря в браузъра на човека, без правата на този прозорец.
	if (win && !process.env.CI) spawn('explorer.exe', [`http://localhost:${port()}/phone`], { stdio: 'ignore', detached: true }).on('error', () => undefined).unref();
	process.stdin.once('data', () => void end()).once('end', () => void end());
	await new Promise(() => {});
}

const [what = '', arg = ''] = process.argv.slice(2);
/** Имат нужда от права на администратор. */
const ADMIN: Record<string, () => unknown> = {
	nastroi: () => setup(arg === 'mrezha'),
	mahni: remove,
	spri: stop,
	pusni: start,
	proba: trial,
	nastroyki: edit,
	proverka: check,
	mrezha: async () => {
		if (arg !== 'da' && arg !== 'ne') throw new Error('mrezha da | mrezha ne');
		openLan(arg === 'da');
		await restart();
		const ips = Object.values(networkInterfaces()).flatMap((x) => x ?? []).filter((x) => x.family === 'IPv4' && !x.internal && !/^(172\.17\.|169\.254\.)/.test(x.address));
		console.log(arg === 'da' ? w.lan(await Promise.all(ips.map((x) => address(x.address)))) : w.here);
	},
	parola: () => person(what, arg),
	telefon: () => person(what, arg)
};
try {
	if (what === 'adres' || what === 'otvori') {
		const url = await address();
		if (!url) throw new Error(w.silent(place.log));
		if (what === 'adres') console.log(url);
		else spawn(mac ? 'open' : 'xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
	} else if (!Object.hasOwn(ADMIN, what) || ((what === 'parola' || what === 'telefon') && !arg)) {
		console.log(w.help(win ? 'domovapp' : 'sudo domovapp'));
		process.exitCode = what ? 1 : 0;
	} else if (!win && process.getuid?.() !== 0) throw new Error(w.sudo(what));
	else await ADMIN[what]();
	// Първо се дописва това, което е за екрана: през тръба на Mac и Windows то не е веднага.
	if (what !== 'otvori') process.stdout.write('', () => process.exit());
} catch (e) {
	log(`${w.failed} ${(e as Error).message}`);
	if (journal) console.error(`${w.failed} ${(e as Error).message}`);
	if (win && ['proba', 'nastroyki', 'proverka'].includes(what)) {
		console.log(w.enter);
		await key();
	}
	process.exit(1);
}
