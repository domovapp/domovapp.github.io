/** Domovapp Server през истински HTTP: вход, права, правила, сблъсък, архив (RG-59…RG-63). */
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { toEntries, setupOps } from '../src/lib/core/setup.ts';
import { chargesForMonth } from '../src/lib/core/ledger.ts';
import { addMonths, monthOf, todayIso } from '../src/lib/core/months.ts';
import { FORMAT_VERSION, replay, type Entry, type Op } from '../src/lib/core/ops.ts';
import { createApp } from './app.ts';
import { otpAt, otpStep } from './auth.ts';
import { backup, hasBackupToday, nightly } from './backup.ts';
import { Files } from './files.ts';
import { Store } from './db.ts';

const today = todayIso();
const now = monthOf(today);
const last = addMonths(now, -1);
const PASS = 'дълга парола 1';

let dir = '';
let app: ReturnType<typeof createApp>;
let base = '';
beforeEach(async () => {
	dir = mkdtempSync(join(tmpdir(), 'dv-'));
	app = createApp({ data: dir, version: '0.0.1' });
	app.store.migrate();
	await new Promise<void>((ok) => app.server.listen(0, '127.0.0.1', ok));
	base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}/api/`;
});
afterEach(async () => {
	app.server.closeAllConnections();
	await new Promise((ok) => app.server.close(ok));
	app.store.close();
	rmSync(dir, { recursive: true, force: true });
});

/** Един браузър: пази бисквитката си. */
function browser() {
	let cookie = '';
	const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
		const r = await fetch(base + path, { method, headers: { 'x-domovapp-format': String(FORMAT_VERSION), ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(cookie ? { cookie } : {}), ...headers }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
		const set = r.headers.get('set-cookie');
		if (set) cookie = set.split(';')[0].endsWith('=') ? '' : set.split(';')[0];
		return { status: r.status, set, headers: r.headers, body: (await r.json()) as any };
	};
	return { call, get: (p: string) => call('GET', p), post: (p: string, b: unknown = {}) => call('POST', p, b), del: (p: string) => call('DELETE', p) };
}
type Browser = ReturnType<typeof browser>;

const history = (name = 'Вход А'): Entry[] =>
	toEntries(setupOps({ settings: { name, startMonth: last, openingCash: 10_000, fund: { method: 'off', amount: 0 }, minWage: {} }, buildings: [{ name: 'Блок', entrances: [{ name: 'А', from: 1, to: 3, floors: 3, firstFloor: 1 }] }] }));

async function admin(): Promise<Browser> {
	const b = browser();
	expect((await b.post('setup', { code: app.firstCode(), name: 'Техник', email: 'Admin@Example.com', password: PASS })).status).toBe(200);
	return b;
}
async function withBook(b: Browser, id = 'es-1') {
	const r = await b.post('books', { id, entries: history() });
	expect(r.status).toBe(200);
	return (await b.get(`books/${id}`)).body as { rev: number; entries: Entry[]; people: Record<string, unknown> };
}
async function invite(a: Browser, email: string, role: string, name = 'Човек'): Promise<Browser> {
	const r = await a.post('books/es-1/members', { email, name, role });
	const b = browser();
	expect((await b.post('join', { token: r.body.link.split('#')[1], password: PASS })).status).toBe(200);
	return b;
}
const pay = (book: ReturnType<typeof replay>, amount: number, x: object = {}): { op: Op; text: string } => ({ op: { t: 'put', c: 'payments', r: { id: `p${Math.random()}`, unitId: book!.units[0].id, date: today, amount, method: 'cash', receipt: 1, ...x } }, text: 'Плащане' });

describe('първо пускане и вход', () => {
	it('общото приложение може да попита само дали тук има Domovapp (RG-107)', async () => {
		const r = await fetch(`${base}health`, { headers: { origin: 'https://domovapp.github.io' } });
		expect(r.headers.get('access-control-allow-origin')).toBe('*');
		expect(await r.json()).toMatchObject({ ok: true });
		expect((await fetch(`${base}session`)).headers.get('access-control-allow-origin')).toBeNull();
	});
	it('без кода от сървъра никой не може да го заеме; втори път не се настройва', async () => {
		const b = browser();
		expect((await b.get('session')).body).toEqual({ setup: true });
		expect((await b.post('setup', { code: 'AAAA-BBBB-CCCC', name: 'Х', email: 'x@example.com', password: PASS })).status).toBe(403);
		expect((await b.post('setup', { code: app.firstCode(), name: 'Х', email: 'x@example.com', password: 'къса' })).body.error).toContain('10');
		const a = await admin();
		expect((await a.get('session')).body.user).toMatchObject({ name: 'Техник', email: 'admin@example.com', admin: true });
		expect(app.firstCode()).toBe('');
		expect((await b.post('setup', { code: '', name: 'Х', email: 'x@example.com', password: PASS })).status).toBe(409);
	});
	it('вход, изход и бисквитка, която страницата не може да прочете', async () => {
		await admin();
		const b = browser();
		const r = await b.post('login', { email: 'ADMIN@example.com', password: PASS });
		expect(r.set).toMatch(/HttpOnly; SameSite=Lax/);
		expect((await b.get('books')).status).toBe(200);
		await b.post('logout');
		expect((await b.get('books')).status).toBe(401);
		// В базата няма нито парола, нито ключ на сесия.
		const raw = readdirSync(dir).map((f) => readFileSync(join(dir, f)).toString('latin1')).join();
		expect(raw).not.toContain(r.set!.split('=')[1].split(';')[0]);
	});
	it('след 5 грешни пароли спира, дори с вярната', async () => {
		await admin();
		const b = browser();
		for (let i = 0; i < 5; i++) expect((await b.post('login', { email: 'admin@example.com', password: `грешна ${i}` })).status).toBe(401);
		expect((await b.post('login', { email: 'admin@example.com', password: PASS })).status).toBe(429);
	});
	it('чужда страница не може да праща заявки', async () => {
		const a = await admin();
		expect((await a.call('POST', 'logout', {}, { origin: 'https://zloy.example' })).status).toBe(403);
		expect((await a.call('POST', 'logout', 'a=1', { 'content-type': 'text/plain' })).status).toBe(415);
		expect((await a.get('session')).body.user).toBeTruthy();
	});
	it('смяна на парола изкарва другите устройства', async () => {
		const a = await admin();
		const b = browser();
		await b.post('login', { email: 'admin@example.com', password: PASS });
		expect((await a.post('password', { old: 'не е тази', password: 'нова дълга парола' })).status).toBe(403);
		expect((await a.post('password', { old: PASS, password: 'нова дълга парола' })).status).toBe(200);
		expect([(await a.get('books')).status, (await b.get('books')).status]).toEqual([200, 401]);
	});
});

describe('кой какво може (RG-60)', () => {
	it('поканен домоуправител вижда само своята книга; контрольорът само гледа', async () => {
		const a = await admin();
		const k = await withBook(a);
		await a.post('books', { id: 'es-2', entries: history('Вход Б') });
		const m = await invite(a, 'dom@example.com', 'manager');
		const c = await invite(a, 'kontrol@example.com', 'auditor');
		expect((await m.get('books')).body.map((b: { id: string }) => b.id)).toEqual(['es-1']);
		expect((await m.get('books/es-2')).status).toBe(404);
		expect((await m.post('books/es-2/ops', { rev: 1, items: [pay(replay(k.entries), 500)] })).status).toBe(404);
		expect((await c.get('books/es-1')).body.role).toBe('auditor');
		expect((await c.post('books/es-1/ops', { rev: k.rev, items: [pay(replay(k.entries), 500)] })).status).toBe(403);
		expect((await c.post('books/es-1/members', { email: 'z@example.com', name: 'З' })).status).toBe(403);
		expect((await m.del('books/es-1')).status).toBe(403);
		expect((await m.get('books/es-1/log')).status).toBe(403);
		expect((await c.post('books', { entries: history('Моя') })).status).toBe(403);
	});
	it('поканата важи веднъж; последният домоуправител не се маха; махнатият губи достъпа веднага', async () => {
		const a = await admin();
		await withBook(a);
		const r = await a.post('books/es-1/members', { email: 'dom@example.com', name: 'Дом', role: 'manager' });
		const token = r.body.link.split('#')[1];
		const b = browser();
		expect((await b.post('invited', { token })).body).toEqual({ name: 'Дом', email: 'dom@example.com' });
		await b.post('join', { token, password: PASS });
		expect((await browser().post('join', { token, password: 'друга парола 22' })).status).toBe(410);
		const list = (await a.get('books/es-1/members')).body as Array<{ id: number; email: string }>;
		const id = (e: string) => list.find((x) => x.email === e)!.id;
		expect((await b.post('books/es-1/unmember', { member: id('admin@example.com') })).status).toBe(200);
		expect((await b.post('books/es-1/unmember', { member: id('dom@example.com') })).status).toBe(409);
		await a.post('books/es-1/members', { email: 'nov@example.com', name: 'Нов', role: 'manager' });
		expect((await a.post('books/es-1/unmember', { member: id('dom@example.com') })).status).toBe(200);
		expect((await b.get('books/es-1')).status).toBe(404);
	});
	it('само Администраторът може да пише като „admin“', async () => {
		const a = await admin();
		const k = await withBook(a);
		const m = await invite(a, 'dom@example.com', 'manager', 'Мария Д.');
		const r = await m.post('books/es-1/ops', { rev: k.rev, admin: true, items: [pay(replay(k.entries), 500)] });
		expect(r.body.added[0]).toMatchObject({ who: 'Мария Д.' });
		expect(r.body.added[0].by).toBeUndefined();
		expect((await a.post('books/es-1/ops', { rev: r.body.rev, admin: true, items: [pay(replay(k.entries), 700, { receipt: 2 })] })).body.added[0].by).toBe('admin');
	});
});

describe('правилата са на сървъра (RG-59)', () => {
	it('записва, номерира и връща същото, което после се чете', async () => {
		const a = await admin();
		const k = await withBook(a);
		const r = await a.post('books/es-1/ops', { rev: k.rev, items: [pay(replay(k.entries), 500)] });
		const again = (await a.get('books/es-1')).body;
		expect(again.rev).toBe(k.rev + 1);
		expect(again.entries).toEqual([...k.entries, ...r.body.added]);
		expect(replay(again.entries)!.payments).toHaveLength(1);
	});
	it('стара версия не презаписва новата', async () => {
		const a = await admin();
		const k = await withBook(a);
		const both = await Promise.all([1, 2].map((n) => a.post('books/es-1/ops', { rev: k.rev, items: [pay(replay(k.entries), n * 100)] })));
		expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
		expect(replay((await a.get('books/es-1')).body.entries)!.payments).toHaveLength(1);
	});
	it('отказано от ядрото не се записва, дори другото в заявката да е наред', async () => {
		const a = await admin();
		const k = await withBook(a);
		const b = replay(k.entries);
		const r = await a.post('books/es-1/ops', { rev: k.rev, items: [pay(b, 500), pay(b, -5)] });
		expect(r.body.error).toContain('по-голяма от нула');
		expect((await a.get('books/es-1/rev')).body.rev).toBe(k.rev);
		expect((await a.get('books/es-1/log')).body.at(-1)).toMatchObject({ kind: 'refused', who: 'Техник' });
	});
	it('непознати операции и таблици не минават', async () => {
		const a = await admin();
		const k = await withBook(a);
		for (const op of [{ t: 'put', c: '__proto__', r: { id: 'x' } }, { t: 'put', c: 'settings', r: { id: 'x' } }, { t: 'init', settings: { name: 'Х' } }, { t: 'exec' }, null]) expect((await a.post('books/es-1/ops', { rev: k.rev, items: [{ op, text: '' }] })).status).toBe(400);
	});
	it('дяловете при приключване ги смята сървърът, а не браузърът', async () => {
		const a = await admin();
		const k = await withBook(a);
		const b = replay(k.entries)!;
		const bill: Op = { t: 'put', c: 'expenses', r: { id: 'x1', month: last, categoryId: b.categories[0].id, amount: 900, scope: { level: 'all' }, paid: { from: 'cash' } } };
		const r = await a.post('books/es-1/ops', { rev: k.rev, items: [{ op: bill, text: '' }, { op: { t: 'close', month: last, at: '2020-01-01T00:00:00Z', charges: [{ unitId: b.units[0].id, amount: 1 }] }, text: '' }] });
		const after = replay([...k.entries, ...r.body.added])!;
		expect(after.closures[0].charges).toEqual(chargesForMonth({ ...after, closures: [] }, last));
		expect(after.closures[0].at.slice(0, 4)).toBe(today.slice(0, 4));
	});
	it('имената са извън историята и се трият наистина (RG-41)', async () => {
		const a = await admin();
		const k = await withBook(a);
		const u = replay(k.entries)!.units[0];
		const put = (contact?: object): { op: Op; text: string } => ({ op: { t: 'put', c: 'units', r: { ...u, contact } as typeof u }, text: 'Имот 1' });
		const r = await a.post('books/es-1/ops', { rev: k.rev, items: [put({ name: 'Тестов Съсед' })] });
		expect(r.body.people).toEqual({ [u.id]: { name: 'Тестов Съсед' } });
		await a.post('books/es-1/ops', { rev: r.body.rev, items: [put()] });
		const s = (await a.get('books/es-1')).body;
		expect(JSON.stringify(s)).not.toContain('Тестов');
	});
});

describe('архиви', () => {
	it('архив от Personal влиза цял; повторно — само ако е поискано, а старото се пази', async () => {
		const a = await admin();
		const old = history().map((e) => (e.op.t === 'put' && e.op.c === 'units' ? { ...e, op: { ...e.op, r: { ...e.op.r, contact: { name: 'Стар Контакт' } } } } : e)) as Entry[];
		await a.post('books', { id: 'es-1', entries: old });
		const k = (await a.get('books/es-1')).body;
		expect(JSON.stringify(k.entries)).not.toContain('Стар Контакт');
		expect(Object.values(k.people)).toHaveLength(3);
		expect((await a.post('books', { id: 'es-1', entries: history('Нова') })).status).toBe(409);
		expect((await a.post('books', { id: 'es-1', entries: history('Нова'), replace: true })).status).toBe(200);
		expect((await a.get('books')).body.map((b: { name: string }) => b.name)).toEqual(['Нова']);
		expect(readdirSync(join(dir, 'backups')).filter((f) => f.startsWith('es-1-'))).toHaveLength(1);
		for (const bad of [[], [{ op: { t: 'settings', settings: {} } }], 'x']) expect((await a.post('books', { entries: bad })).status).toBe(400);
	});
	it('изтрита книга я няма за никого, но номерът ѝ може да се ползва пак', async () => {
		const a = await admin();
		await withBook(a);
		await a.del('books/es-1');
		expect((await a.get('books/es-1')).status).toBe(404);
		expect((await a.post('books', { id: 'es-1', entries: history('Пак') })).status).toBe(200);
	});
	it('нощният архив е цяла база, която се отваря; старите се трият', async () => {
		const a = await admin();
		await withBook(a);
		const out = join(dir, 'b');
		for (const d of ['2020-01-01', '2020-01-02', '2020-01-03']) backup(app.store, out, 2, `domovapp-${d}.db`);
		expect(readdirSync(out)).toEqual(['domovapp-2020-01-02.db', 'domovapp-2020-01-03.db']);
		expect(existsSync(join(out, 'domovapp-2020-01-03.db.part'))).toBe(false);
		const copy = mkdtempSync(join(tmpdir(), 'dv-'));
		const { copyFileSync } = await import('node:fs');
		copyFileSync(join(out, 'domovapp-2020-01-03.db'), join(copy, 'domovapp.db'));
		const s = new Store(copy);
		expect(replay(s.entries('es-1'))!.settings.name).toBe('Вход А');
		s.close();
		rmSync(copy, { recursive: true });
	});
	it('Администраторът вижда и изчиства лога; остава ред кой го е направил', async () => {
		const a = await admin();
		await withBook(a);
		await a.post('log', { kind: 'page', text: 'Страница /app', book: 'es-1' });
		await a.post('log', { kind: 'data', text: 'подправено' });
		const kinds = (await a.get('books/es-1/log')).body.map((x: { text: string }) => x.text);
		expect(kinds).toContain('Страница /app');
		expect(kinds).not.toContain('подправено');
		await a.del('log');
		expect((await a.get('books/es-1/log')).body).toMatchObject([{ text: 'Логът на действията е изчистен', who: 'Техник', admin: 1 }]);
	});
});

describe('втора защита (RG-66)', () => {
	const step = () => Math.floor(Date.now() / 30_000);
	async function turnOn(b: Browser) {
		expect((await b.post('otp/start', { password: 'не е тази' })).status).toBe(403);
		const { key, uri } = (await b.post('otp/start', { password: PASS })).body;
		expect(uri).toContain(`secret=${key}&issuer=Domovapp`);
		expect((await b.post('otp/on', { otp: '000000' })).status).toBe(403);
		const r = await b.post('otp/on', { otp: otpAt(key, step()) });
		expect(r.status).toBe(200);
		expect(r.body.user.second).toBe(true);
		expect(r.body.codes).toHaveLength(8);
		return { key: key as string, codes: r.body.codes as string[] };
	}

	it('кодовете са по RFC 6238', () => {
		// Приложение Б: ключ „12345678901234567890“.
		const key = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
		for (const [sec, code] of [[59, '287082'], [1111111109, '081804'], [1234567890, '005924'], [2000000000, '279037']] as const) expect(otpAt(key, Math.floor(sec / 30))).toBe(code);
		const now = 1234567890_000;
		const at = Math.floor(now / 30_000);
		expect(otpStep(key, otpAt(key, at - 1), 0, now)).toBe(at - 1);
		expect(otpStep(key, otpAt(key, at - 2), 0, now)).toBe(0);
		expect(otpStep(key, otpAt(key, at), at, now)).toBe(0);
	});
	it('паролата вече не стига; кодът и резервният код минават по веднъж', async () => {
		const a = await admin();
		const other = browser();
		await other.post('login', { email: 'admin@example.com', password: PASS });
		const { key, codes } = await turnOn(a);
		// Другите устройства излизат, това остава.
		expect((await other.get('books')).status).toBe(401);
		expect((await a.get('books')).status).toBe(200);

		const b = browser();
		const login = (otp?: string) => b.post('login', { email: 'admin@example.com', password: PASS, otp });
		const first = await login();
		expect(first.body).toEqual({ second: true });
		expect(first.set).toBeNull();
		expect((await b.get('books')).status).toBe(401);
		const code = otpAt(key, step() + 1);
		expect((await login(code)).body.user.name).toBe('Техник');
		expect((await login(code)).status).toBe(403);
		expect((await login(codes[0].toLowerCase())).status).toBe(200);
		expect((await login(codes[0])).status).toBe(403);
		expect(app.store.readLog('-').map((l) => l.text)).toContain('Влизане с резервен код');
		// В базата няма резервен код в явен вид.
		expect(JSON.stringify(app.store.db.prepare('SELECT * FROM codes').all())).not.toContain(codes[1].replace('-', ''));
	});
	it('налучкването на кода спира след пет опита', async () => {
		const a = await admin();
		const { key } = await turnOn(a);
		const b = browser();
		for (let i = 0; i < 5; i++) expect((await b.post('login', { email: 'admin@example.com', password: PASS, otp: '000000' })).status).toBe(403);
		expect((await b.post('login', { email: 'admin@example.com', password: PASS, otp: otpAt(key, step() + 1) })).status).toBe(429);
	});
	it('връзка за нова парола не я заобикаля; изключва се с парола и код или от сървъра', async () => {
		const a = await admin();
		const { key, codes } = await turnOn(a);
		const token = app.resetLink('admin@example.com')!.split('#')[1];
		const b = browser();
		expect((await b.post('join', { token, password: 'нова парола 22' })).body).toEqual({ second: true });
		expect((await b.post('join', { token, password: 'нова парола 22', otp: codes[2] })).status).toBe(200);
		expect((await b.post('otp/off', { password: 'нова парола 22' })).status).toBe(403);
		expect((await b.post('otp/off', { password: 'нова парола 22', otp: otpAt(key, step() + 1) })).body.user.second).toBe(false);
		expect(app.dropOtp('admin@example.com')).toBe(false);
	});
	it('хората с достъп показват кой е с втора защита', async () => {
		const a = await admin();
		await withBook(a);
		await turnOn(a);
		await invite(a, 'k@example.com', 'auditor');
		expect((await a.get('books/es-1/members')).body.map((m: { second: boolean }) => m.second)).toEqual([true, false]);
		expect(app.dropOtp('admin@example.com')).toBe(true);
	});
});

describe('чужди опити за вход (RG-163)', () => {
	it('броят се само от непознат адрес и само след последната смяна на паролата', async () => {
		const a = await admin();
		const email = (await a.get('session')).body.user.email;
		const alerts = async () => (await a.get('alerts')).body;
		// Собствена грешка от същия компютър не е тревога.
		await browser().post('login', { email, password: 'сбъркана парола' });
		expect(await alerts()).toEqual({ tries: 0, code: 0, last: null });
		const strange = (text: string, ip: string) => app.store.log('refused', text, { ip });
		for (let i = 0; i < 4; i++) strange(`Неуспешен вход с ${email}`, '203.0.113.7');
		strange('Неуспешен вход с drug@example.com', '203.0.113.7');
		expect(await alerts()).toMatchObject({ tries: 4, code: 0 });
		strange(`Грешен втори код за ${email}`, '203.0.113.7');
		expect(await alerts()).toMatchObject({ tries: 5, code: 1 });
		await new Promise((r) => setTimeout(r, 5));
		expect((await a.post('password', { old: PASS, password: 'съвсем нова парола' })).status).toBe(200);
		expect(await alerts()).toEqual({ tries: 0, code: 0, last: null });
		expect((await browser().get('alerts')).status).toBe(401);
	});
	it('чакащите неща вижда само който има достъп до сградата', async () => {
		const a = await admin();
		await a.post('books', { id: 'es-1', entries: history('Вход А') });
		expect((await a.get('books/es-1/waiting')).body).toEqual({ asks: 0, bills: 0 });
		expect((await browser().get('books/es-1/waiting')).status).toBe(401);
	});
});

describe('плащания по банка през сървъра (RG-67…RG-71)', () => {
	it('движението и плащането от него се записват; името стои извън историята', async () => {
		const a = await admin();
		const { rev, entries } = await withBook(a);
		const unit = replay(entries)!.units[0];
		const ops = (rev: number, ...list: Op[]) => a.post('books/es-1/ops', { rev, items: list.map((op) => ({ op, text: 'x' })) });
		const holders = [{ id: 'main', name: 'Домоуправител' }, { id: 'b', name: 'Сметка', bank: { iban: 'BG80BNBG96611020345678', title: 'ЕС', owner: 'condo' as const } }];
		expect((await ops(rev, { t: 'settings', settings: { pay: { on: true, prefix: 'K7M3', auto: true } } })).body.error).toContain('банковата сметка');
		const on = (await ops(rev, { t: 'settings', settings: { holders, pay: { on: true, prefix: 'K7M3', auto: true } } })).body;
		expect(on.error).toBeUndefined();
		const m = { id: 'm1', holder: 'b', date: today, amount: 1000, text: 'вноска', name: 'Петър Примеров' };
		const p = { id: 'p1', unitId: unit.id, date: today, amount: 1000, method: 'bank' as const, receipt: 1, holder: 'b', bank: 'm1' };
		const r = (await ops(on.rev, { t: 'put', c: 'movements', r: m }, { t: 'put', c: 'payments', r: p })).body;
		expect(r.people.m1).toEqual({ name: 'Петър Примеров', note: 'вноска' });
		expect(JSON.stringify(r.added)).not.toContain('Примеров');
		// Двама домоуправители не могат да запишат едно движение два пъти.
		expect((await ops(r.rev, { t: 'put', c: 'payments', r: { ...p, id: 'p2', receipt: 2 } })).body.error).toContain('вече е записано');
	});
});

/** Намереното от независимия преглед на 25.12.2026 (RG-142…RG-147). */
describe('подправен архив (RG-148)', () => {
	it('разликата остава в лога, а невъзможни дялове не се приемат', async () => {
		const a = await admin();
		const list = history('Вход А');
		const book = replay(list)!;
		const month = book.settings.startMonth;
		const close = (amount: number) => [...list, { n: list.length + 1, at: new Date().toISOString(), text: 'x', op: { t: 'close', month, at: new Date().toISOString(), charges: [{ unitId: book.units[0].id, month, source: 'expense', expenseId: 'няма', amount, weight: 1, totalWeight: 1, base: amount }] } }];
		expect((await a.post('books', { id: 'es-1', entries: close(10.5) })).status).toBe(400);
		expect((await a.post('books', { id: 'es-1', entries: close(9900) })).status).toBe(200);
		expect(app.store.readLog('es-1').some((l) => l.text.includes('не се връзват') && l.text.includes('99,00\u00a0€ вместо 0,00\u00a0€'))).toBe(true);
	});
});

describe('архивът при проблем с диска', () => {
	const PDF = Buffer.from('%PDF-1.4 проба');
	it('липсващ NAS не спира основния архив; щом се върне, копието отива и там', async () => {
		const a = await admin();
		await withBook(a);
		new Files(dir).put('es-1', PDF, 'pdf');
		const [backups, extra] = [join(dir, 'backups'), join(dir, 'nas')];
		const run = () => nightly({ store: app.store, backups, keep: 30, extra, sweepFiles: app.sweepFiles, copyFiles: (to) => app.copyFiles(to, 30) }, true);
		// Вместо папката има файл: така изглежда място, в което не може да се пише.
		writeFileSync(extra, '');
		run();
		run();
		expect(hasBackupToday(backups)).toBe(true);
		expect((await a.get('backup')).body).toMatchObject({ error: expect.any(String), since: expect.any(String) });
		expect(app.store.readLog('es-1').filter((l) => l.kind === 'error')).toHaveLength(1);
		rmSync(extra);
		run();
		expect(hasBackupToday(extra)).toBe(true);
		expect(readdirSync(join(extra, 'files/es-1'))).toHaveLength(1);
		expect((await a.get('backup')).body).toEqual({ ok: expect.any(String) });
	});
	it('документите на заменената книга остават, за да може да се върне', async () => {
		const a = await admin();
		const { rev, entries } = await withBook(a);
		const vault = new Files(dir);
		const ref = vault.put('es-1', PDF, 'pdf')!;
		const op = { t: 'put', c: 'docs', r: { id: 'd1', date: today, kind: 'protocol', title: 'Протокол', files: [ref] } } as Op;
		expect((await a.post('books/es-1/ops', { rev, n: entries.length, items: [{ op, text: 'x' }] })).status).toBe(200);
		const [file] = vault.list('es-1');
		expect((await a.post('books', { id: 'es-1', entries: history('Нова'), replace: true })).status).toBe(200);
		const old = new Date(Date.now() - 3 * 864e5);
		utimesSync(join(dir, 'files/es-1', file), old, old);
		app.sweepFiles();
		expect(vault.list('es-1')).toEqual([file]);
		// Върнатият архив, който програмата сама е направила, е с документа си.
		const saved = readdirSync(join(dir, 'backups')).find((f) => f.startsWith('es-1-'))!;
		const back = JSON.parse(readFileSync(join(dir, 'backups', saved), 'utf8'));
		expect((await a.post('books', { id: 'es-1', entries: back.book.entries, people: back.book.people, replace: true })).status).toBe(200);
		expect(replay((await a.get('books/es-1')).body.entries)!.docs[0].files).toEqual([ref]);
		app.sweepFiles();
		expect(vault.list('es-1')).toEqual([file]);
	});
	it('файл, останал празен след спрян ток, се записва пак', () => {
		const vault = new Files(dir);
		const ref = vault.put('es-1', PDF, 'pdf')!;
		const path = join(dir, 'files/es-1', `${ref.id}.pdf`);
		writeFileSync(path, '');
		vault.put('es-1', PDF, 'pdf');
		expect(readFileSync(path).equals(PDF)).toBe(true);
	});
});
