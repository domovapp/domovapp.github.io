/**
 * Domovapp Server като програма на компютъра: това, което инсталаторите за Windows, Mac и Linux и хората с команден ред
 * правят с него. На Mac и Linux командата е domovapp, на Windows: "C:\Program Files\Domovapp\domovapp.cmd".
 */
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { accessSync, appendFileSync, chmodSync, chownSync, constants, copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statfsSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { cpus, freemem, networkInterfaces, release, tmpdir, totalmem, uptime, version as osVersion } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { named } from './named.ts';
import { place, TASK, TASK2, updating } from './place.ts';
import { BadFile, download, getRelease, installerName, isSame, RELEASES } from './release.ts';
import { clean } from './report.ts';
import { getSetting, newSettings, setSetting } from './settings.ts';
import { say } from './texts.ts';
import { apply, prepare, unfinished, type Machine, type State } from './upgrade.ts';

const w = say.host;
const app = resolve(import.meta.dirname, '..');
const win = process.platform === 'win32';
const mac = process.platform === 'darwin';
const SERVICE = win ? 'Domovapp' : mac ? 'io.github.domovapp.server' : 'domovapp';
const USER = mac ? '_domovapp' : 'domovapp';
const PLIST = `/Library/LaunchDaemons/${SERVICE}.plist`;

/** Windows: в копието на програмата; има го, когато копирането е свършило. */
const READY = 'gotovo';
/** Windows: така започват преместените файлове, които още са били заети. */
const ASIDE = 'staro-';
/** Mac: частта, която обновява. На Linux е domovapp-obnovi, на Windows — задача. */
const UPDATER = 'io.github.domovapp.update';

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const key = () => new Promise<void>((r) => process.stdin.once('data', () => r()).once('end', () => r()));
const settings = () => (existsSync(place.file) ? readFileSync(place.file, 'utf8') : '');
const save = (name: string, value: string | null) => writeFileSync(place.file, setSetting(settings(), name, value));
const port = () => Number(getSetting(settings(), 'PORT') || 8080);

let journal = '';
function log(text: string) {
	if (journal) appendFileSync(journal, `${new Date().toISOString()} ${text}\n`);
	else console.log(text);
}
/** ok: приетите резултати; null — всеки. Папката на програмата може да се сменя в момента, затова не се стои в нея. */
function run(ok: number[] | null, cmd: string, ...args: string[]): number {
	const r = spawnSync(cmd, args, { windowsHide: true, cwd: win ? undefined : '/', timeout: 20 * 60_000, env: { ...process.env, DEBIAN_FRONTEND: 'noninteractive', NEEDRESTART_SUSPEND: '1' } });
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
	fetch(`http://127.0.0.1:${port()}${path}`, { signal: AbortSignal.timeout(10_000) })
		.then((r) => r.json() as Promise<{ ok?: boolean; setup?: boolean; version?: string }>)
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
function launch() {
	if (win) run([0, 2], 'net', 'start', SERVICE);
	else if (!mac) run([0], 'systemctl', 'start', SERVICE);
	else {
		run(null, 'launchctl', 'enable', `system/${SERVICE}`);
		run([0], 'launchctl', 'bootstrap', 'system', PLIST);
	}
}
async function start() {
	launch();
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

/** Вика го инсталаторът: и при първо слагане, и при обновяване. На Windows мрежата идва от отметката; без нея остава каквото е. */
async function setup(lan?: 'mrezha' | 'samo-tuk') {
	const dirs = [resolve(place.file, '..'), place.data, resolve(place.code, '..'), place.tools, updating.dir];
	for (const d of dirs) mkdirSync(d, { recursive: true });
	journal = join(place.tools, 'instalirane.log');
	log(`Domovapp Server, ${process.platform} ${process.arch}`);
	stop();
	if (!existsSync(place.file)) writeFileSync(place.file, newSettings(await freePort(), win ? 'D:\\Domovapp-arhiv' : mac ? '/Volumes/Disk/domovapp' : '/mnt/disk/domovapp'));
	if (win) {
		if (lan) openLan(lan === 'mrezha');
		windowsService();
		updaterTask();
		dropTrial();
		for (const x of readdirSync(app)) if (x.startsWith(ASIDE)) tryRemove(join(app, x));
	} else {
		chmodSync(place.file, 0o644);
		if (mac) for (const d of [place.data, resolve(place.code, '..')]) run([0], 'chown', '-R', USER, d);
		if (mac) chmodSync(place.data, 0o700);
		// Ако вече работи, може точно тя да ни е пуснала: не се спира.
		if (mac && run(null, 'launchctl', 'print', `system/${UPDATER}`) !== 0) run(null, 'launchctl', 'bootstrap', 'system', `/Library/LaunchDaemons/${UPDATER}.plist`);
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
		for (const t of [TASK, TASK2]) run(null, 'schtasks', '/delete', '/f', '/tn', t);
		rmSync(updating.dir, { recursive: true, force: true });
	} else if (mac) {
		run(null, 'launchctl', 'bootout', `system/${UPDATER}`);
		for (const x of [PLIST, `/Library/LaunchDaemons/${UPDATER}.plist`, updating.dir, '/Applications/Domovapp', '/usr/local/bin/domovapp', join(place.tools, 'cloudflared'), app]) rmSync(x, { recursive: true, force: true });
		run(null, 'pkgutil', '--forget', SERVICE);
		console.log(w.kept(resolve(place.data, '..')));
	} else console.log(w.apt);
}

/**
 * Задача в Task Scheduler с правата на системата. Без настройките тук Windows не я пуска на лаптоп, който е на батерия.
 * who: кой освен администратора може да я пуска.
 */
function task(name: string, exe: string, args: string, more: { who?: string; boot?: boolean } = {}) {
	const x = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
	const xml = `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
<RegistrationInfo><Author>Domovapp</Author><Description>${x(w.taskAbout)}</Description><SecurityDescriptor>D:(A;;FA;;;BA)(A;;FA;;;SY)${more.who ? `(A;;FRFX;;;${more.who})` : ''}</SecurityDescriptor></RegistrationInfo>
<Triggers>${more.boot ? '<BootTrigger><Enabled>true</Enabled></BootTrigger>' : ''}</Triggers>
<Principals><Principal id="Author"><UserId>S-1-5-18</UserId><RunLevel>HighestAvailable</RunLevel></Principal></Principals>
<Settings><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy><DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries><StopIfGoingOnBatteries>false</StopIfGoingOnBatteries><AllowHardTerminate>true</AllowHardTerminate><AllowStartOnDemand>true</AllowStartOnDemand><Enabled>true</Enabled><ExecutionTimeLimit>PT2H</ExecutionTimeLimit></Settings>
<Actions Context="Author"><Exec><Command>${x(exe)}</Command><Arguments>${x(args)}</Arguments></Exec></Actions>
</Task>`;
	const file = join(updating.dir, 'zadacha.xml');
	writeFileSync(file, `\ufeff${xml}`, 'utf16le');
	run([0], 'schtasks', '/create', '/f', '/tn', name, '/xml', file);
	rmSync(file);
}
const hostArgs = (dir: string, ...args: string[]) => `--disable-warning=ExperimentalWarning "${join(dir, 'server', 'host.ts')}" ${args.join(' ')}`;
/** Сървърът може само да пусне тази задача, а не да я промени. */
function updaterTask() {
	const sid = /S-1-5-80-[\d-]+/.exec(String(spawnSync('sc.exe', ['showsid', SERVICE], { windowsHide: true }).stdout))?.[0];
	if (!sid) throw new Error('sc showsid');
	task(TASK, join(app, 'node.exe'), hostArgs(app, 'obnovi', 'sega'), { who: sid });
}

const versionAt = (dir: string) => (JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { version: string }).version;
const readState = (): State | null => {
	try {
		return JSON.parse(readFileSync(updating.state, 'utf8')) as State;
	} catch {
		return null;
	}
};

/** Прозорецът на пробата е затворен с инсталирането, а с него умира и адресът. */
const dropTrial = () => {
	if (getSetting(settings(), 'PUBLIC_URL').includes('trycloudflare.com')) save('PUBLIC_URL', null);
};

const tryRemove = (path: string) => {
	try {
		rmSync(path, { recursive: true, force: true });
	} catch (e) {
		log(`${path}: ${(e as Error).message}`);
	}
};

/** Windows: предишната програма се връща от копието, от което се обновява. Зает файл не може да се презапише, но може да се премести. */
function fromCopy() {
	const s = readState();
	const to = s?.app;
	if (!to || versionAt(updating.copy) !== s.from) throw new Error(`${updating.copy}: няма ${s?.from}`);
	for (const x of readdirSync(updating.copy).filter((f) => f !== READY)) {
		const now = join(to, x);
		if (existsSync(now)) {
			const aside = join(to, `${ASIDE}${Date.now()}-${x}`);
			renameSync(now, aside);
			tryRemove(aside);
		}
		cpSync(join(updating.copy, x), now, { recursive: true });
	}
	log(`${to}: файловете на ${s.from} са върнати от копието`);
	dropTrial();
	launch();
}

/** Какво значат стъпките от upgrade.ts на този компютър. */
function machine(): Machine {
	const base = (getSetting(settings(), 'UPDATE_URL') || RELEASES).replace(/\/+$/, '');
	const db = join(place.data, 'domovapp.db');
	const net = (e: unknown) => {
		log(`${(e as Error).stack ?? e} ${(e as Error).cause ?? ''}`);
		return new Error(e instanceof BadFile ? say.update.badFile : say.update.noNet);
	};
	return {
		read: readState,
		write(s) {
			const part = `${updating.state}.part`;
			writeFileSync(part, JSON.stringify(s), { mode: 0o644 });
			// На Windows смяната не става точно докато сървърът чете файла.
			for (let i = 0; ; i++)
				try {
					return renameSync(part, updating.state);
				} catch (e) {
					if (i > 20) throw e;
					Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
				}
		},
		release: (version) =>
			getRelease(base, version).catch((e) => {
				throw net(e);
			}),
		async load(r, progress) {
			const name = installerName();
			const want = name && r.files[name];
			if (!want) return null;
			const file = join(updating.dir, `${r.version}-${name}`);
			if (await isSame(file, want)) return file;
			let last = -1;
			await download(`${base}/download/v${r.version}/${name}`, file, want, (part) => {
				const p = Math.floor(part * 20) * 5;
				if (p > last) progress((last = p));
			}).catch((e) => {
				throw net(e);
			});
			return file;
		},
		room() {
			const disk = statfsSync(updating.dir);
			const need = 600 * 2 ** 20 + 3 * (existsSync(db) ? statSync(db).size : 0);
			const lack = need - disk.bavail * disk.bsize;
			if (lack > 0) throw new Error(say.update.noRoom(Math.ceil(lack / 2 ** 20)));
		},
		stop,
		start: launch,
		archive() {
			const r = main('pipe', 'arhiv');
			const file = r.stdout?.trim().split('\n').at(-1)?.trim() ?? '';
			if (r.status !== 0 || !existsSync(file)) throw new Error(`arhiv: ${r.status} ${r.stdout} ${r.stderr}`);
			return file;
		},
		restore(file) {
			if (win) {
				copyFileSync(file, `${db}.part`);
				for (const x of ['-wal', '-shm']) rmSync(db + x, { force: true });
				renameSync(`${db}.part`, db);
				return;
			}
			// От името на сървъра, и то без неговия код: новата версия може да е счупена.
			const r = spawnSync('sh', ['-c', 'cp "$1" "$2.part" && rm -f "$2-wal" "$2-shm" && mv "$2.part" "$2"', 'sh', file, db], { cwd: '/', encoding: 'utf8', ...asServer() });
			if (r.status !== 0) throw new Error(`cp: ${r.stderr}`);
		},
		install(file) {
			if (win) run([0], file, '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/obnovi=1', `/LOG=${join(updating.dir, 'instalator.log')}`);
			else if (mac) run([0], 'installer', '-pkg', file, '-target', '/');
			else {
				// След спрян ток dpkg може да е останал по средата.
				run(null, 'dpkg', '--configure', '-a');
				run([0], 'apt-get', 'install', '-y', '--reinstall', '--allow-downgrades', '-o', 'DPkg::Lock::Timeout=600', file);
			}
		},
		...(win && { files: fromCopy }),
		onDisk() {
			try {
				return versionAt(readState()?.app ?? app);
			} catch {
				return null;
			}
		},
		settle() {
			// Иначе apt отказва всяко следващо инсталиране на този компютър.
			if (!win && !mac) run([0], 'dpkg', '--configure', '-a');
		},
		async alive(seconds, want) {
			let seen: string | null = null;
			for (let i = 0; i < seconds; i++) {
				seen = (await get('/api/health'))?.version ?? null;
				if (seen && (!want || seen === want)) return seen;
				await sleep(1000);
			}
			return seen;
		},
		pause: (seconds) => sleep(seconds * 1000),
		tidy(s) {
			// Инсталаторът на работещата версия остава: при следващото обновяване той е пътят назад.
			const keep = s.step === 'done' ? s.file : s.old;
			for (const f of readdirSync(updating.dir)) if (installerName() && f.includes(installerName()!) && join(updating.dir, f) !== keep) rmSync(join(updating.dir, f), { force: true });
		},
		log
	};
}

/** Частта с права: пуска я бележката на сървъра. На Mac и Linux прави всичко, на Windows продължава от копие. */
async function update(what: string) {
	mkdirSync(updating.dir, { recursive: true });
	journal = updating.log;
	if (existsSync(journal) && statSync(journal).size > 1e6) renameSync(journal, `${journal}.1`);
	const m = machine();
	const end = () => {
		rmSync(updating.open, { force: true });
		if (!win) return;
		run(null, 'schtasks', '/delete', '/f', '/tn', TASK2);
		// Копието още работи и се маха малко след края му.
		spawn('cmd.exe', ['/d', '/s', '/c', `"ping -n 6 127.0.0.1 >nul & rmdir /s /q "${updating.copy}""`], { detached: true, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true, cwd: place.tools }).unref();
	};
	if (what === 'prodalzhi') {
		await apply(m);
		return end();
	}
	writeFileSync(updating.open, '');
	let s: State;
	try {
		s = await prepare(m, versionAt(app), app);
	} finally {
		// Бележката е в папката на сървъра: маха се само името, каквото и да стои зад него.
		rmSync(updating.wish, { force: true });
	}
	if (!unfinished(s)) return end();
	if (!win) {
		await apply(m);
		return end();
	}
	// Продължава от копие: така node.exe може да се смени, а след спрян ток Windows пуска задачата пак. Копието е на цялата
	// програма и е и последният път назад. Прави се наново, освен ако обновяването е било прекъснато: тогава тук може да няма какво да се копира.
	if ((s.step === 'install' && !s.tries) || !existsSync(join(updating.copy, READY))) {
		rmSync(updating.copy, { recursive: true, force: true });
		cpSync(app, updating.copy, { recursive: true, filter: (x) => !/^unins\d+\./.test(basename(x)) && !basename(x).startsWith(ASIDE) });
		writeFileSync(join(updating.copy, READY), '');
	}
	task(TASK2, join(updating.copy, 'node.exe'), hostArgs(updating.copy, 'obnovi', 'prodalzhi'), { boot: true });
	run([0], 'schtasks', '/run', '/tn', TASK2);
}

/** Човек от командния ред: оставя същата бележка като сървъра и гледа какво става. */
async function askUpdate() {
	const from = new Date().toISOString();
	mkdirSync(updating.dir, { recursive: true });
	writeFileSync(updating.wish, '');
	if (win) {
		run([0], 'schtasks', '/run', '/tn', TASK);
		return console.log(w.updatingWin);
	}
	console.log(w.updating);
	for (let i = 0; i < 1800; i++) {
		await sleep(1000);
		const s = readState();
		if (!s || s.at < from || (s.step !== 'done' && s.step !== 'failed')) {
			if (i === 60 && existsSync(updating.wish) && (!s || s.at < from)) throw new Error(say.update.notStarted);
			continue;
		}
		if (s.step === 'failed') throw new Error(w.notUpdated(s.error ?? '', s.from, !!s.down));
		return console.log(s.to === s.from ? w.isLatest(s.from) : w.updated(s.to));
	}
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
	spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', `--env-file-if-exists=${place.file}`, join(app, 'server', 'main.ts'), ...args], { cwd: app, stdio, encoding: 'utf8', maxBuffer: 50e6, windowsHide: true, env: { ...process.env, DATA_DIR: place.data }, ...asServer() });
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
	add('Обновяване', `${tail(updating.state, 5)}\n${tail(updating.log, 200)}`);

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
	process.stdin.once('data', () => void end()).once('end', () => void end());
	// Чак когато адресът работи, го научава и сървърът: иначе „На телефона“ показва код, който още не се отваря.
	const ready = await named(new URL(url).hostname, () => console.log(w.late), { minutes: process.env.CI ? 8 : 30 });
	if (ended) return new Promise(() => {});
	if (!ready) {
		console.log(w.neverNamed);
		return end();
	}
	save('PUBLIC_URL', url);
	await restart();
	console.log(w.trial(url));
	// Страницата с QR код е на този компютър; explorer я отваря в браузъра на човека, без правата на този прозорец.
	if (win && !process.env.CI) spawn('explorer.exe', [`http://localhost:${port()}/phone`], { stdio: 'ignore', detached: true }).on('error', () => undefined).unref();
	await new Promise(() => {});
}

const [what = '', arg = ''] = process.argv.slice(2);
/** Имат нужда от права на администратор. */
const ADMIN: Record<string, () => unknown> = {
	nastroi: () => setup(arg === 'mrezha' || arg === 'samo-tuk' ? arg : undefined),
	obnovi: () => (arg === 'sega' || arg === 'prodalzhi' ? update(arg) : askUpdate()),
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
