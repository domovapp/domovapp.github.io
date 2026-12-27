/** Нова версия през истински HTTP: кой я вижда, кой я пуска, какво става нощем и със стар телефон (RG-112…RG-115). */
import { existsSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FORMAT_VERSION } from '../src/lib/core/ops.ts';
import { setupOps, toEntries } from '../src/lib/core/setup.ts';
import { createApp } from './app.ts';
import { installerName } from './release.ts';
import { say } from './texts.ts';
import { createUpdates, type Way } from './updates.ts';
import type { State } from './upgrade.ts';

const PASS = 'дълга парола 1';
let dir = '';
let app: ReturnType<typeof createApp>;
let base = '';
let web: Server;
let release: unknown;
let asked = 0;
let kicks = 0;
let kicked = true;
let clock = 0;
const wish = () => join(dir, 'obnovi');
const state = (s: Partial<State>, ago = 0) => writeFileSync(join(dir, 'state.json'), JSON.stringify({ from: '0.14.0', to: '0.15.0', at: new Date(clock - ago).toISOString(), ...s }));
const minute = 60_000;
const night = (days = 0) => new Date(2026, 11, 28 + days, 4, 10).getTime();

const made = (version: string, name = installerName()!) => ({ version, at: '2026-12-24T12:00:00Z', files: { [name]: { sha256: 'a'.repeat(64), size: 5 } }, notes: ['0.16.0', '0.15.0', '0.14.0', '0.13.0'].map((v) => ({ version: v, date: '', items: [`Ново в ${v}`] })) });

async function begin(way: Way = 'installed') {
	dir = mkdtempSync(join(tmpdir(), 'dv-'));
	const url = `http://127.0.0.1:${(web.address() as AddressInfo).port}`;
	app = createApp({ data: dir, version: '0.14.0', updates: (store) => createUpdates({ version: '0.14.0', way, store, url, files: { wish: wish(), state: join(dir, 'state.json') }, kick: () => (kicks++, kicked), now: () => clock }) });
	app.store.migrate();
	await new Promise<void>((ok) => app.server.listen(0, '127.0.0.1', ok));
	base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}/api/`;
}
async function end() {
	app.server.closeAllConnections();
	await new Promise((ok) => app.server.close(ok));
	app.store.close();
	rmSync(dir, { recursive: true, force: true });
}
beforeEach(async () => {
	release = made('0.15.0');
	asked = kicks = 0;
	kicked = true;
	clock = Date.now();
	web = createServer((q, r) => (asked++, q.url === '/latest/download/release.json' && release ? r.end(JSON.stringify(release)) : r.writeHead(503).end()));
	await new Promise<void>((ok) => web.listen(0, '127.0.0.1', ok));
	await begin();
});
afterEach(async () => {
	await end();
	web.closeAllConnections();
	await new Promise((ok) => web.close(ok));
});

function browser() {
	let cookie = '';
	const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
		const r = await fetch(base + path, { method, headers: { 'x-domovapp-format': String(FORMAT_VERSION), 'content-type': 'application/json', cookie, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
		const set = r.headers.get('set-cookie');
		if (set) cookie = set.split(';')[0];
		return { status: r.status, headers: r.headers, body: (await r.json()) as any };
	};
	return { call, get: (p: string, h?: Record<string, string>) => call('GET', p, undefined, h), post: (p: string, b: unknown = {}, h?: Record<string, string>) => call('POST', p, b, h) };
}
async function people() {
	const admin = browser();
	await admin.post('setup', { code: app.firstCode(), name: 'Техник', email: 'admin@example.com', password: PASS });
	const entries = toEntries(setupOps({ settings: { name: 'Вход А', startMonth: '2026-11', openingCash: 0, fund: { method: 'off', amount: 0 }, minWage: {} }, buildings: [{ name: 'Блок', entrances: [{ name: 'А', from: 1, to: 2, floors: 2, firstFloor: 1 }] }] }));
	expect((await admin.post('books', { id: 'es-1', entries })).status).toBe(200);
	const invite = async (role: string) => {
		const r = await admin.post('books/es-1/members', { email: `${role}@example.com`, name: role, role });
		const b = browser();
		await b.post('join', { token: r.body.link.split('#')[1], password: PASS });
		return b;
	};
	return { admin, manager: await invite('manager'), auditor: await invite('auditor') };
}

describe('кой вижда новата версия и кой я пуска (RG-112)', () => {
	it('Администраторът пуска, управителят вижда и знае кого да пита, другите — нищо', async () => {
		const { admin, manager, auditor } = await people();
		expect((await admin.get('update')).body).toMatchObject({ version: '0.14.0', next: null, checked: null, busy: false });
		const v = (await admin.post('update/check')).body;
		expect(v.next.version).toBe('0.15.0');
		expect(v.next.notes.map((x: { version: string }) => x.version)).toEqual(['0.16.0', '0.15.0']);
		expect((await manager.get('update')).body).toMatchObject({ next: { version: '0.15.0' }, admins: ['Техник'] });
		expect((await manager.post('update')).status).toBe(403);
		expect((await manager.post('update/auto', { on: true })).status).toBe(403);
		expect((await auditor.get('update')).status).toBe(404);
		expect((await browser().get('update')).status).toBe(401);
		expect(existsSync(wish())).toBe(false);

		expect((await admin.post('update')).body).toMatchObject({ busy: true, state: { step: 'asked' } });
		expect(existsSync(wish())).toBe(true);
		// Второ натискане, от друг телефон.
		expect((await admin.post('update')).body.busy).toBe(true);
		expect(kicks).toBe(1);
	});

	it('без нова версия, без интернет и без права няма какво да се пусне', async () => {
		const { admin } = await people();
		release = made('0.14.0');
		await admin.post('update/check');
		expect((await admin.post('update')).body.error).toBe(say.update.none);
		clock += minute;
		release = null;
		expect((await admin.post('update/check')).body).toMatchObject({ offline: true, next: null });
		clock += minute;
		release = made('0.15.0');
		await admin.post('update/check');
		kicked = false;
		const r = await admin.post('update');
		expect([r.status, r.body.error]).toEqual([409, say.update.notStarted]);
		expect(existsSync(wish())).toBe(false);
	});

	it('издание без файл за тази система още не се предлага', async () => {
		const { admin } = await people();
		release = made('0.15.0', 'Domovapp-Server-Drugo.pkg');
		expect((await admin.post('update/check')).body.next).toBeNull();
	});

	it('в Docker се казва, но не се пуска оттук', async () => {
		await end();
		await begin('docker');
		const { admin } = await people();
		expect((await admin.post('update/check')).body).toMatchObject({ way: 'docker', next: { version: '0.15.0' }, state: null });
		expect((await admin.post('update')).body.error).toBe(say.update.notHere);
	});

	it('натискането на „Провери“ много пъти пита веднъж', async () => {
		const { admin } = await people();
		await Promise.all([1, 2, 3, 4].map(() => admin.post('update/check')));
		expect(asked).toBe(1);
	});
	it('отвореното приложение пита само, и за управителя, а съседът — не (RG-167)', async () => {
		const p = await people();
		const seen = await Promise.all([p.admin.post('update/open'), p.manager.post('update/open')]);
		// Двамата чакат един и същ отговор: никой не получава старото.
		expect(asked).toBe(1);
		expect(seen.map((x) => x.body.next?.version)).toEqual(['0.15.0', '0.15.0']);
		expect(seen[1].body.admins).toHaveLength(1);
		expect(seen[0].body.busy).toBe(false);
		await p.admin.post('update/open');
		expect(asked).toBe(1);
		expect((await p.auditor.post('update/open')).status).toBe(404);
		expect((await browser().post('update/open')).status).toBe(401);
		expect(existsSync(wish())).toBe(false);
	});
});

describe('какво става, докато се обновява (RG-113)', () => {
	it('показва стъпките, края и неуспеха', async () => {
		const { admin } = await people();
		await admin.post('update/check');
		const see = async () => (await admin.get('update')).body;
		state({ step: 'load', percent: 45 });
		expect(await see()).toMatchObject({ busy: true, state: { step: 'load', percent: 45 } });
		// Компютърът е спрял по средата: след половин час може пак.
		state({ step: 'load', percent: 45 }, 40 * minute);
		expect(await see()).toMatchObject({ busy: false, state: null });
		state({ step: 'failed', error: 'Версия 0.15.0 не тръгна.' });
		expect(await see()).toMatchObject({ busy: false, state: { step: 'failed', error: 'Версия 0.15.0 не тръгна.' } });
		// Излезе следваща: старият неуспех вече не е важен.
		clock += minute;
		release = made('0.16.0');
		await admin.post('update/check');
		expect((await see()).state).toBeNull();
		state({ step: 'done', from: '0.13.1', to: '0.14.0' });
		expect((await see()).state).toMatchObject({ step: 'done' });
		state({ step: 'done', from: '0.13.1', to: '0.14.0' }, 8 * 24 * 60 * minute);
		expect((await see()).state).toBeNull();
		// Пътят на диска не излиза от компютъра.
		state({ step: 'failed', to: '0.16.0', error: 'x', file: 'C:\\тайна', archive: '/тайна' });
		expect(JSON.stringify(await see())).not.toContain('тайна');
	});

	it('бележка, която никой не е взел, казва какво да се направи', async () => {
		const { admin } = await people();
		await admin.post('update/check');
		await admin.post('update');
		utimesSync(wish(), new Date(clock - 5 * minute), new Date(clock - 5 * minute));
		expect((await admin.get('update')).body).toMatchObject({ busy: false, state: { step: 'failed', error: say.update.notStarted } });
		app.updates!.resume();
		expect(kicks).toBe(2);
	});
});

describe('само през нощта (RG-114)', () => {
	const tick = async (at: number, lastUse = at - 60 * minute) => {
		clock = at;
		const v = await app.updates!.tick(lastUse);
		rmSync(wish(), { force: true });
		return v;
	};
	it('изключено е отначало; включено, чака нощта, тишина и три дни', async () => {
		const { admin } = await people();
		expect(await tick(night())).toBeNull();
		expect((await admin.post('update/auto', { on: true })).body.auto).toBe(true);
		expect(await tick(night(-1))).toBeNull(); // излязла е само преди два дни и половина
		expect(await tick(night() + 8 * 60 * minute)).toBeNull(); // на обяд
		expect(await tick(night(1), night(1) - 5 * minute)).toBeNull(); // някой записва
		expect(await tick(night(1))).toBe('0.15.0');
		// Веднъж не е тръгнала: не се опитва всяка нощ.
		state({ step: 'failed' });
		expect(await tick(night(2))).toBeNull();
		release = made('0.16.0');
		expect(await tick(night(4))).toBe('0.16.0');
		await admin.post('update/auto', { on: false });
		expect(await tick(night(5))).toBeNull();
	});
	it('пита веднъж на ден, а без интернет — на час', async () => {
		for (let i = 0; i < 48; i++) await tick(night() + i * 30 * minute);
		expect(asked).toBe(1);
		release = null;
		await tick(night(1) + 60 * minute);
		expect(asked).toBe(2);
		for (let i = 1; i <= 8; i++) await tick(night(1) + (60 + i * 30) * minute);
		expect(asked).toBeGreaterThanOrEqual(5);
		expect(asked).toBeLessThanOrEqual(6);
	});
});

describe('телефон със старо приложение (RG-115)', () => {
	it('научава версията на сървъра с всеки отговор', async () => {
		expect((await browser().get('health')).headers.get('x-domovapp')).toBe('0.14.0');
	});
	it('приложение, което не разбира новия формат, не получава книгата, но влиза и излиза', async () => {
		const { admin } = await people();
		const old = { 'x-domovapp-format': '10' };
		const r = await admin.get('books/es-1', old);
		expect([r.status, r.body.error]).toEqual([426, say.old]);
		expect((await admin.post('books/es-1/ops', { rev: 1, n: 0, items: [] }, old)).status).toBe(426);
		expect((await admin.get('session', old)).status).toBe(200);
		expect((await admin.get('books/es-1', { 'x-domovapp-format': '99' })).status).toBe(200);
		expect((await admin.get('books/es-1')).status).toBe(200);
		// Документът се отваря с обикновена връзка: браузърът не казва формат, а отговорът не бива да е „обновете“ (RG-153).
		for (const sub of ['file?f=nyama.pdf', 'asevent?id=nyama&u=nyama']) expect((await admin.get(`books/es-1/${sub}`, { 'x-domovapp-format': '' })).status, sub).not.toBe(426);
		expect((await admin.get('books/es-1', { 'x-domovapp-format': '' })).status).toBe(426);
	});
});
