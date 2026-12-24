/**
 * Помощник на инсталатора за Windows. Пуска се с права на администратор:
 *   node server/windows.ts nastroi [mrezha]  папки, настройки, услуга; mrezha отваря и за домашната мрежа
 *   node server/windows.ts mahni             маха услугата, данните остават
 *   node server/windows.ts otvori            файлът с настройките, после рестарт
 *   node server/windows.ts proba             временен https адрес за проба от телефон
 */
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';
import { getSetting, newSettings, setSetting } from './settings.ts';
import { say } from './texts.ts';

const w = say.windows;
const SERVICE = 'Domovapp';
const WHO = `NT SERVICE\\${SERVICE}`;
const app = resolve(import.meta.dirname, '..');
const root = join(process.env.ProgramData || 'C:\\ProgramData', 'Domovapp');
const file = join(root, 'nastroyki.txt');
const data = join(root, 'danni');
const door = join(root, 'vhod');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const settings = () => readFileSync(file, 'utf8');
const port = () => Number(getSetting(settings(), 'PORT') || 8080);

let logging = false;
function log(text: string) {
	console.log(text);
	if (logging) appendFileSync(join(root, 'instalirane.log'), `${new Date().toISOString()} ${text}\n`);
}
function run(ok: number[] | null, cmd: string, ...args: string[]): number {
	const r = spawnSync(cmd, args, { windowsHide: true });
	const code = r.status ?? -1;
	log(`${cmd} ${args.join(' ')} → ${code}`);
	if (ok && !ok.includes(code)) throw new Error(`${cmd} ${args.join(' ')}: ${code} ${r.error?.message ?? ''} ${r.stdout?.toString('latin1').trim() ?? ''}`);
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

async function alive(seconds: number): Promise<boolean> {
	for (let i = 0; i < seconds * 2; i++) {
		const r = await fetch(`http://127.0.0.1:${port()}/api/health`).catch(() => null);
		if (r?.ok) return true;
		await sleep(500);
	}
	return false;
}
const stopService = () => run(null, 'net', 'stop', SERVICE);
const startService = () => run([0, 2], 'net', 'start', SERVICE);

async function setup(lan: boolean) {
	for (const d of [root, data, door]) mkdirSync(d, { recursive: true });
	logging = true;
	stopService();
	if (!existsSync(file)) writeFileSync(file, newSettings(await freePort()));
	writeFileSync(file, setSetting(settings(), 'HOST', lan ? '0.0.0.0' : '127.0.0.1'));

	const bin = `"${join(app, 'Domovapp.exe')}" usluga`;
	const has = run(null, 'sc.exe', 'query', SERVICE) === 0;
	run([0], 'sc.exe', has ? 'config' : 'create', SERVICE, 'binPath=', bin, 'start=', 'auto', 'obj=', WHO, 'DisplayName=', 'Domovapp Server');
	run([0], 'sc.exe', 'description', SERVICE, w.about);
	run([0], 'sc.exe', 'failure', SERVICE, 'reset=', '86400', 'actions=', 'restart/5000/restart/60000/restart/60000');

	// Данните вижда само услугата и администраторът на компютъра, а не всеки, който ползва компютъра.
	const [system, admins, users] = ['*S-1-5-18', '*S-1-5-32-544', '*S-1-5-32-545'];
	run([0], 'icacls', root, '/inheritance:r', '/grant:r', `${system}:(OI)(CI)F`, `${admins}:(OI)(CI)F`, `${users}:(OI)(CI)RX`, `${WHO}:(OI)(CI)RX`);
	run([0], 'icacls', data, '/inheritance:r', '/grant:r', `${system}:(OI)(CI)F`, `${admins}:(OI)(CI)F`, `${WHO}:(OI)(CI)M`);
	run([0], 'icacls', door, '/grant:r', `${WHO}:(OI)(CI)M`);

	run(null, 'netsh', 'advfirewall', 'firewall', 'delete', 'rule', `name=${SERVICE} Server`);
	if (lan) run([0], 'netsh', 'advfirewall', 'firewall', 'add', 'rule', `name=${SERVICE} Server`, 'dir=in', 'action=allow', 'protocol=TCP', `localport=${port()}`, 'profile=private,domain');

	startService();
	if (!(await alive(60))) throw new Error(w.silent(join(data, 'server.log')));
	log(w.ready(`http://localhost:${port()}`));
}

const key = () => new Promise<void>((r) => process.stdin.once('data', () => r()).once('end', () => r()));

/** Файлът се отваря в Notepad; Notepad на Windows 11 не казва кога е затворен, затова чакаме Enter. */
async function edit() {
	spawn('notepad.exe', [file], { detached: true, stdio: 'ignore' }).unref();
	console.log(w.edit);
	await key();
	stopService();
	startService();
	if (!(await alive(60))) throw new Error(w.silent(join(data, 'server.log')));
	console.log(w.ready(getSetting(settings(), 'PUBLIC_URL') || `http://localhost:${port()}`));
	await sleep(4000);
	process.exit(0);
}

function remove() {
	stopService();
	run(null, 'sc.exe', 'delete', SERVICE);
	run(null, 'netsh', 'advfirewall', 'firewall', 'delete', 'rule', `name=${SERVICE} Server`);
}

/** Програмата на Cloudflare от официалното ѝ място; отпечатъкът се сравнява с обявения в GitHub. */
async function cloudflared(): Promise<string> {
	const exe = join(root, 'cloudflared.exe');
	if (existsSync(exe)) return exe;
	console.log(w.fetching);
	const name = 'cloudflared-windows-amd64.exe';
	const get = async (url: string) => {
		const r = await fetch(url, { headers: { 'User-Agent': 'domovapp' } });
		if (!r.ok) throw new Error(`${url}: ${r.status}`);
		return r;
	};
	const latest = (await (await get('https://api.github.com/repos/cloudflare/cloudflared/releases/latest')).json()) as { assets: { name: string; digest?: string; browser_download_url: string }[] };
	const asset = latest.assets.find((x) => x.name === name);
	if (!asset?.digest) throw new Error(w.badFile);
	const bytes = Buffer.from(await (await get(asset.browser_download_url)).arrayBuffer());
	if (asset.digest !== `sha256:${createHash('sha256').update(bytes).digest('hex')}`) throw new Error(w.badFile);
	writeFileSync(exe, bytes);
	return exe;
}

async function trial() {
	const exe = await cloudflared();
	const before = getSetting(settings(), 'PUBLIC_URL');
	// Останал от прекъсната проба адрес не се връща.
	const back = before.includes('trycloudflare.com') ? '' : before;
	const use = (url: string) => {
		writeFileSync(file, setSetting(settings(), 'PUBLIC_URL', url || null));
		stopService();
		startService();
	};
	console.log(w.waiting);
	const tunnel = spawn(exe, ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${port()}`], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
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
	const end = () => {
		if (ended) return;
		ended = true;
		console.log(w.closing);
		tunnel.kill();
		use(back);
		process.exit(0);
	};
	// Enter, Ctrl+C или затваряне на прозореца.
	for (const s of ['SIGINT', 'SIGHUP', 'SIGBREAK'] as const) process.on(s, end);
	tunnel.once('exit', end);
	use(url);
	await alive(60);
	console.log(w.trial(url));
	process.stdin.once('data', end).once('end', end);
}

try {
	const [what, ...rest] = process.argv.slice(2);
	if (what === 'nastroi') await setup(rest.includes('mrezha'));
	else if (what === 'mahni') remove();
	else if (what === 'otvori') await edit();
	else if (what === 'proba') await trial();
	else throw new Error('nastroi | mahni | otvori | proba');
} catch (e) {
	log(`${w.failed} ${(e as Error).message}`);
	if (['proba', 'otvori'].includes(process.argv[2])) {
		console.log(w.enter);
		await key();
	}
	process.exit(1);
}
