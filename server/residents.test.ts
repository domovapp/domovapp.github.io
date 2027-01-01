/** Съседите през истински HTTP и истинска (местна) поща: RG-77…RG-81. */
import { createDecipheriv, createECDH, createPublicKey, hkdfSync, verify } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { createServer, type AddressInfo, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeOps } from '../src/lib/core/assembly.ts';
import { addMonths, monthOf, todayIso } from '../src/lib/core/months.ts';
import { FORMAT_VERSION, replay, type Entry, type Op } from '../src/lib/core/ops.ts';
import { setupOps, toEntries } from '../src/lib/core/setup.ts';
import { createApp } from './app.ts';
import { Files } from './files.ts';
import { header, sendMail } from './mail.ts';
import { encrypt, isSubscription, newKeys, vapid } from './push.ts';
import { phoneOf } from './residents.ts';

const today = todayIso();
const later = todayIso(new Date(Date.now() + 5 * 864e5));
const PASS = 'дълга парола 1';

/** Малък пощенски сървър: приема всичко и помни. */
interface Letter {
	to: string;
	subject: string;
	text: string;
	raw: string;
}
let inbox: Letter[] = [];
let refuse = false;
let smtp: Server;
const decodeHeader = (s: string) => s.replace(/\r\n /g, '').replace(/=\?UTF-8\?B\?([^?]*)\?=/g, (_, b: string) => Buffer.from(b, 'base64').toString());
beforeEach(async () => {
	inbox = [];
	refuse = false;
	smtp = createServer((s) => {
		let data = '';
		let letter: string | null = null;
		let to = '';
		s.write('220 proba ESMTP\r\n');
		s.on('error', () => undefined);
		s.on('data', (d) => {
			data += d.toString();
			for (;;) {
				if (letter !== null) {
					const end = data.indexOf('\r\n.\r\n');
					if (end < 0) return;
					const raw = data.slice(0, end);
					data = data.slice(end + 5);
					const text = /Content-Type: text\/plain[\s\S]*?\r\n\r\n([\s\S]*?)\r\n--/.exec(raw)![1];
					inbox.push({ to, raw, subject: decodeHeader(/^Subject: ([\s\S]*?)\r\n(?! )/m.exec(raw)![1]), text: Buffer.from(text, 'base64').toString() });
					letter = null;
					s.write('250 ok\r\n');
					continue;
				}
				const i = data.indexOf('\r\n');
				if (i < 0) return;
				const line = data.slice(0, i);
				data = data.slice(i + 2);
				if (line.startsWith('EHLO')) s.write('250-proba\r\n250 AUTH PLAIN LOGIN\r\n');
				else if (line.startsWith('AUTH')) s.write(Buffer.from(line.split(' ')[2], 'base64').toString() === '\0vhod@example.com\0tajna' ? '235 ok\r\n' : '535 no\r\n');
				else if (line.startsWith('RCPT')) {
					to = /<(.*)>/.exec(line)![1];
					s.write(refuse ? '550 no such user\r\n' : '250 ok\r\n');
				} else if (line === 'DATA') {
					letter = '';
					s.write('354 go\r\n');
				} else if (line === 'QUIT') s.end('221 bye\r\n');
				else s.write('250 ok\r\n');
			}
		});
	});
	await new Promise<void>((ok) => smtp.listen(0, '127.0.0.1', ok));
});
const SMTP = () => ({ host: '127.0.0.1', port: (smtp.address() as AddressInfo).port, user: 'vhod@example.com', pass: 'tajna', from: 'vhod@example.com', name: 'бл. 7, вх. А' });

let dir = '';
let app: ReturnType<typeof createApp>;
let base = '';
beforeEach(async () => {
	dir = mkdtempSync(join(tmpdir(), 'dv-'));
	app = createApp({ data: dir, version: '0.0.1' });
	app.store.migrate();
	await new Promise<void>((ok) => app.server.listen(0, '127.0.0.1', ok));
	base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
});
afterEach(async () => {
	vi.unstubAllGlobals();
	await app.settle();
	app.server.closeAllConnections();
	await new Promise((ok) => app.server.close(ok));
	await new Promise((ok) => smtp.close(ok));
	app.store.close();
	rmSync(dir, { recursive: true, force: true });
});

const realFetch = globalThis.fetch;
function browser() {
	let cookie = '';
	const call = async (method: string, path: string, body?: unknown) => {
		const r = await realFetch(`${base}/api/${path}`, { method, headers: { 'x-domovapp-format': String(FORMAT_VERSION), ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
		const set = r.headers.get('set-cookie');
		if (set) cookie = set.split(';')[0].endsWith('=') ? '' : set.split(';')[0];
		return { status: r.status, body: (await r.json()) as any };
	};
	/** Качване на файл и четене на файл — не са JSON. */
	const up = async (path: string, bytes: Uint8Array, type = 'application/octet-stream') => {
		const r = await realFetch(`${base}/api/${path}`, { method: 'POST', headers: { 'x-domovapp-format': String(FORMAT_VERSION), 'content-type': type, cookie }, body: new Uint8Array(bytes) });
		return { status: r.status, body: (await r.json()) as any };
	};
	const file = async (path: string) => {
		const r = await realFetch(`${base}/api/${path}`, { headers: { cookie } });
		return { status: r.status, headers: r.headers, bytes: Buffer.from(await r.arrayBuffer()) };
	};
	/** Обявява голямо тяло и праща само началото му: отговорът трябва да дойде, без сървърът да чака останалото. */
	const early = (path: string, size: number, type = 'application/octet-stream') =>
		new Promise<number>((ok, no) => {
			const r = request(`${base}/api/${path}`, { method: 'POST', headers: { 'x-domovapp-format': String(FORMAT_VERSION), 'content-type': type, 'content-length': size, ...(cookie ? { cookie } : {}) } }, (x) => {
				ok(x.statusCode!);
				r.destroy();
			});
			r.on('error', () => undefined);
			r.setTimeout(3000, () => (r.destroy(), no(new Error('чака цялото тяло'))));
			r.write(Buffer.alloc(1000));
		});
	return { get: (p: string) => call('GET', p), post: (p: string, b: unknown = {}) => call('POST', p, b), up, file, early };
}
type Browser = ReturnType<typeof browser>;

const start = addMonths(monthOf(today), -1);
/** Вход с 4 апартамента и гараж; 1 и гаражът са на един собственик; контакти за 1, 2 и 3. */
const history = () => {
	const items = setupOps({ settings: { name: 'бл. 7, вх. А', startMonth: start, openingCash: 10_000, fund: { method: 'off', amount: 0 }, minWage: {} }, buildings: [{ name: 'Блок', entrances: [{ name: 'А', from: 1, to: 4, floors: 2, firstFloor: 1, extra: { garage: 1 } }] }] });
	return toEntries(
		items.map((x) => {
			if (x.op.t !== 'put' || x.op.c !== 'units') return x;
			const u = x.op.r as { number: string };
			const contact = { '1': { name: 'Първи Съсед', email: 'parvi@example.com' }, '2': { name: 'Втори Съсед', email: 'vtori@example.com' }, '3': { name: 'Трети Съсед', phone: '0888 333 333' } }[u.number];
			return { ...x, op: { ...x.op, r: { ...x.op.r, ...(contact ? { contact } : {}), ...(u.number === '1' || u.number === 'Г1' ? { owner: 'o1' } : {}) } } as Op };
		})
	);
};
let rev = 0;
let entries: Entry[] = [];
const unit = (no: string) => replay(entries)!.units.find((u) => u.number === no)!.id;
async function manager(mail = true): Promise<Browser> {
	const a = browser();
	await a.post('setup', { code: app.firstCode(), name: 'Домоуправител Примеров', email: 'dom@example.com', password: PASS });
	expect((await a.post('books', { id: 'es-1', entries: history() })).status).toBe(200);
	({ rev, entries } = (await a.get('books/es-1')).body);
	if (mail) expect((await a.post('mail', { ...SMTP(), url: base })).body).toEqual({ to: 'dom@example.com' });
	return a;
}
async function ops(b: Browser, ...list: Op[]) {
	const r = await b.post('books/es-1/ops', { rev, n: entries.length, items: list.map((op) => ({ op, text: 'x' })) });
	if (r.body.rev) {
		rev = r.body.rev;
		entries = [...entries, ...r.body.added];
	}
	return r;
}
const linkIn = (l: Letter) => /#v-(\S+)/.exec(l.text)![1];
async function neighbour(a: Browser, no: string, phone: string, pin = '4826'): Promise<Browser> {
	const { notes } = (await a.post('books/es-1/notes', { units: [unit(no)] })).body;
	const b = browser();
	const r = await b.post('claim', { code: notes[0].code, phone, pin });
	expect(r.status).toBe(200);
	return b;
}
const poll = { id: 'q1', date: today, until: later, title: 'Да сменим ли вратата?' };

describe('поща (RG-78)', () => {
	it('настройва се само ако пробният имейл тръгне; паролата не се връща', async () => {
		const a = await manager(false);
		expect((await a.post('mail', { ...SMTP(), pass: 'грешна', url: base })).body.error).toContain('отказа вход');
		expect((await a.get('mail')).body).toEqual({});
		await a.post('mail', { ...SMTP(), url: base });
		expect(inbox[0]).toMatchObject({ to: 'dom@example.com', subject: 'Пощата на сградата работи' });
		const s = (await a.get('mail')).body;
		expect(s).toMatchObject({ host: '127.0.0.1', from: 'vhod@example.com', url: base });
		expect(JSON.stringify(s)).not.toContain('tajna');
		// Без нова парола остава старата, но само за същия сървър и потребител.
		expect((await a.post('mail', { ...SMTP(), pass: '', name: 'Друго име', url: base })).status).toBe(200);
	});
	it('заглавие на кирилица се чете и не позволява вмъкнати редове', async () => {
		const long = 'Да сменим ли входната врата и пощенските кутии на вход А през пролетта?\r\nBcc: x@example.com';
		await sendMail(SMTP(), { to: 'x@example.com', subject: long, text: '.точка в началото\n\nкрай' });
		expect(inbox[0].subject).toBe(long.replace(/\r\n/, ' '));
		expect(inbox[0].raw).not.toMatch(/^Bcc:/m);
		expect(inbox[0].text).toBe('.точка в началото\n\nкрай');
		expect(header(long).split('\r\n').every((l) => l.length <= 76)).toBe(true);
	});
	it('писмата тръгват веднага и когато първият съсед няма имейл', async () => {
		const a = await manager();
		await neighbour(a, '3', '0888333333');
		await a.post('books/es-1/invites');
		await app.settle();
		inbox = [];
		await ops(a, { t: 'close', month: start, at: '', charges: [] });
		await a.post('books/es-1/monthmail', { month: start });
		// Без settle(): той сам би пратил чакащите.
		await vi.waitFor(() => expect(inbox).toHaveLength(2), 3000);
	});
	it('неуспелият имейл чака и се опитва пак', async () => {
		const a = await manager();
		refuse = true;
		await a.post('books/es-1/invites');
		await app.settle();
		expect((await a.get('books/es-1/residents')).body.stuck.n).toBe(2);
		refuse = false;
		app.store.db.exec('UPDATE outbox SET next = 0');
		app.tick();
		await app.settle();
		expect((await a.get('books/es-1/residents')).body.stuck.n).toBe(0);
	});
});

describe('вход на съседа (RG-77)', () => {
	it('покана по имейл: влиза без парола и вижда само своето', async () => {
		const a = await manager();
		expect((await a.post('books/es-1/invites')).body).toEqual({ sent: 2 });
		await app.settle();
		const l = inbox.find((x) => x.to === 'vtori@example.com')!;
		expect(l.text).toContain('за ап. 2');
		const b = browser();
		const key = linkIn(l);
		expect((await b.post('enter', { token: key })).body.user).toMatchObject({ manages: false, resident: true, name: 'Втори Съсед' });
		expect((await browser().post('enter', { token: key })).status).toBe(410);
		expect((await b.get('books')).body).toEqual([]);
		for (const p of ['books/es-1', 'books/es-1/members', 'books/es-1/residents', 'books/es-1/log', 'mail']) expect((await b.get(p)).status).toBeGreaterThanOrEqual(403);
		expect((await b.post('books/es-1/ops', { rev, n: 0, items: [{ op: { t: 'del', c: 'units', id: unit('1') }, text: 'x' }] })).status).toBe(404);
		expect((await b.post('books', { id: 'es-2', entries: history() })).status).toBe(403);
		const h = (await b.get('home/es-1')).body;
		expect(h.book.units.map((u: { number: string }) => u.number)).toEqual(['2']);
		// С интервал: „0888“ може да се падне и в случаен номер на запис.
		for (const bad of ['Първи', 'Трети', '0888 ', 'parvi@']) expect(JSON.stringify(h)).not.toContain(bad);
		expect((await b.get('home/es-2')).status).toBe(404);
		// Втора покана не праща на който вече влиза.
		await b.post('me/notice');
		expect((await a.post('books/es-1/invites')).body).toEqual({ sent: 1 });
	});
	it('поканата по имейл е и за гаража на собственика, който няма свой имейл (RG-175)', async () => {
		const a = await manager();
		await a.post('books/es-1/invites');
		await app.settle();
		const l = inbox.find((x) => x.to === 'parvi@example.com')!;
		expect(l.text).toMatch(/ап\. 1, гараж Г1/);
		const b = browser();
		await b.post('enter', { token: linkIn(l) });
		expect((await b.get('home/es-1')).body.book.units.map((u: { number: string }) => u.number)).toEqual(['1', 'Г1']);
	});
	it('изтрит имот: достъпът на съседа и искането му спират (RG-174)', async () => {
		const a = await manager(false);
		const b = await neighbour(a, '4', '0888444444');
		expect((await b.post('home/es-1/details', { unit: unit('4'), residents: 3 })).status).toBe(200);
		expect((await a.get('books/es-1/asks')).body).toHaveLength(1);
		expect((await ops(a, { t: 'del', c: 'units', id: unit('4'), reason: 'грешка' })).status).toBe(200);
		expect((await a.get('books/es-1/asks')).body).toEqual([]);
		expect((await a.get('books/es-1/residents')).body.list).toEqual([]);
		expect((await b.get('home/es-1')).status).toBe(404);
	});
	it('връзка по имейл: отговорът не издава кой има профил и има граница', async () => {
		const a = await manager();
		await a.post('books/es-1/invites');
		await app.settle();
		inbox = [];
		const b = browser();
		expect(await b.post('maillink', { email: 'nqkoi@example.com' })).toEqual(await b.post('maillink', { email: 'VTORI@example.com' }));
		await vi.waitFor(() => expect(inbox).toHaveLength(1));
		expect((await b.post('enter', { token: linkIn(inbox[0]) })).status).toBe(200);
		await b.post('maillink', { email: 'vtori@example.com' });
		await b.post('maillink', { email: 'vtori@example.com' });
		expect((await b.post('maillink', { email: 'vtori@example.com' })).status).toBe(429);
	});
	it('код от бележката, после телефон и ПИН; един код за апартамента и гаража', async () => {
		const a = await manager(false);
		const { notes } = (await a.post('books/es-1/notes')).body as { notes: Array<{ units: string[]; code: string }> };
		expect(notes).toHaveLength(4);
		const mine = notes.find((x) => x.units.includes(unit('1')))!;
		expect(mine.units).toHaveLength(2);
		const b = browser();
		expect((await b.post('note', { code: mine.code.toLowerCase().replace('-', ' ') })).body).toEqual({ name: 'бл. 7, вх. А', units: 'ап. 1, гараж Г1', mail: false });
		for (const pin of ['1234', '7777', '12', '43210']) expect((await b.post('claim', { code: mine.code, phone: '0888123456', pin })).status).toBe(400);
		expect((await b.post('claim', { code: mine.code, phone: '0888 123 456', pin: '4826' })).body.user.resident).toBe(true);
		expect((await b.get('home/es-1')).body.book.units).toHaveLength(2);
		const c = browser();
		expect((await c.post('pin', { phone: '+359 888 123456', pin: '4826' })).status).toBe(200);
		expect((await browser().post('pin', { phone: '0888123456', pin: '4827' })).status).toBe(401);
		expect(JSON.stringify(app.store.db.prepare('SELECT * FROM unit_codes').all())).not.toContain(mine.code.replace('-', ''));
	});
	it('смяна на собственика спира достъпа и старите кодове за имота, но не и за другите му имоти', async () => {
		const a = await manager(false);
		const { notes } = (await a.post('books/es-1/notes')).body as { notes: Array<{ units: string[]; code: string }> };
		const code = notes.find((x) => x.units.includes(unit('1')))!.code;
		const b = browser();
		await b.post('claim', { code, phone: '0888123456', pin: '4826' });
		const other = await neighbour(a, '2', '0888222222');
		const sale = { id: 'o1', unitId: unit('1'), date: today, mode: 'keep', balance: 0 };
		expect((await ops(a, { t: 'put', c: 'ownerChanges', r: sale } as Op)).status).toBe(200);
		expect((await b.get('home/es-1')).body.book.units.map((u: { number: string }) => u.number)).toEqual(['Г1']);
		expect((await browser().post('note', { code })).status).toBe(403);
		expect((await other.get('home/es-1')).status).toBe(200);
		// Новият собственик влиза с нова бележка; поправка по старата смяна не го спира.
		const next = await neighbour(a, '1', '0888999999');
		await ops(a, { t: 'put', c: 'ownerChanges', r: { ...sale, note: 'поправка' } } as Op);
		expect((await next.get('home/es-1')).body.book.units).toHaveLength(1);
	});
	it('ПИН се заключва след 10 грешки поред и се отключва с нова бележка', async () => {
		const a = await manager(false);
		await neighbour(a, '3', '0888333333');
		const id = app.store.userByPhone('359888333333')!.id;
		for (let i = 0; i < 5; i++) await browser().post('pin', { phone: '0888333333', pin: '9999' });
		expect((await browser().post('pin', { phone: '0888333333', pin: '4826' })).status).toBe(429);
		app.store.db.prepare('UPDATE users SET pin_fails = 10 WHERE id = ?').run(id);
		const again = createApp({ data: dir, version: '0.0.1' });
		await new Promise<void>((ok) => again.server.listen(0, '127.0.0.1', ok));
		const old = base;
		base = `http://127.0.0.1:${(again.server.address() as AddressInfo).port}`;
		expect((await browser().post('pin', { phone: '0888333333', pin: '4826' })).status).toBe(401);
		const { notes } = (await a.post('books/es-1/notes', { units: [unit('3')] })).body;
		expect((await browser().post('claim', { code: notes[0].code, phone: '0888333333', pin: '5937' })).status).toBe(200);
		expect((await browser().post('pin', { phone: '0888333333', pin: '5937' })).status).toBe(200);
		base = old;
		again.server.closeAllConnections();
		await new Promise((ok) => again.server.close(ok));
		again.store.close();
	});
	it('чужда бележка и познат телефон не дават чужд профил; бележката е за пет души', async () => {
		const a = await manager(false);
		await neighbour(a, '3', '0888333333');
		const { notes } = (await a.post('books/es-1/notes', { units: [unit('4')] })).body;
		const code = notes[0].code;
		expect((await browser().post('claim', { code, phone: '0888333333', pin: '5937' })).status).toBe(403);
		const both = browser();
		expect((await both.post('claim', { code, phone: '0888333333', pin: '4826' })).status).toBe(200);
		expect((await both.get('home/es-1')).body.book.units.map((u: { number: string }) => u.number)).toEqual(['3', '4']);
		for (let i = 1; i < 5; i++) expect((await browser().post('claim', { code, phone: `08884444${i}0`, pin: '4826' })).status).toBe(200);
		expect((await browser().post('claim', { code, phone: '0888555555', pin: '4826' })).status).toBe(403);
	});
	it('„Да, това съм аз“: влиза без телефон и ПИН; второ устройство е в същия профил, а наемателят — в свой (RG-125)', async () => {
		const a = await manager(false);
		const { notes } = (await a.post('books/es-1/notes')).body as { notes: Array<{ units: string[]; code: string }> };
		const { code } = notes.find((x) => x.units.includes(unit('1')))!;
		const b = browser();
		const me = (await b.post('claim', { code, device: true })).body.user;
		expect(me).toMatchObject({ name: 'Ап. 1, гараж Г1', email: null, manages: false, resident: true });
		expect((await b.get('home')).body).toMatchObject({ noticed: true, phone: null, email: null });
		expect((await b.get('home/es-1')).body.book.units).toHaveLength(2);
		const c = browser();
		expect((await c.post('claim', { code, device: true })).body.user.id).toBe(me.id);
		const d = browser();
		expect((await d.post('claim', { code, device: true, kind: 'tenant' })).body.user.id).not.toBe(me.id);
		expect((await d.get('home/es-1')).body.votes).toBe(false);
		expect((await b.get('home/es-1')).body.votes).toBe(true);
		const list = (await a.get('books/es-1/residents')).body.list as Array<{ user: string; devices: number; kind: string }>;
		expect(list.map((r) => [r.kind, r.devices])).toEqual([['owner', 2], ['owner', 2], ['tenant', 1], ['tenant', 1]]);
		// Вече влязъл със същата бележка: не се брои, не се трупат сесии и не се пита пак.
		expect((await b.post('note', { code })).body.mine).toBe(true);
		for (let i = 0; i < 6; i++) expect((await b.post('claim', { code, device: true })).status).toBe(200);
		expect((app.store.db.prepare('SELECT count(*) n FROM sessions WHERE user = ?').get(me.id) as { n: number }).n).toBe(2);
		expect((await browser().post('claim', { code, device: true })).status).toBe(200);
		expect((await browser().post('claim', { code, device: true })).status).toBe(200);
		expect((await browser().post('claim', { code, device: true })).status).toBe(403);
		// Входът се помни 180 дни.
		const days = (app.store.db.prepare('SELECT max(expires) e FROM sessions WHERE user = ?').get(me.id) as { e: number }).e - Date.now();
		expect(Math.round(days / 864e5)).toBe(180);
	});
	it('бележка не отваря личен профил, чужди имоти и книгата; шест устройства наведнъж са пет (RG-125)', async () => {
		const a = await manager(false);
		const note = async (no: string) => (await a.post('books/es-1/notes', { units: [unit(no)] })).body.notes[0].code as string;
		const code = await note('3');
		const b = browser();
		const first = (await b.post('claim', { code, device: true })).body.user.id;
		// Щом си сложи телефон и ПИН, профилът е личен: бележката вече не води в него.
		expect((await b.post('me/pin', { phone: '0888333333', pin: '4826' })).status).toBe(200);
		const c = browser();
		expect((await c.post('claim', { code, device: true })).body.user.id).not.toBe(first);
		expect((await c.get('home')).body.phone).toBeNull();
		expect((await browser().post('pin', { phone: '0888333333', pin: '4826' })).body.user.id).toBe(first);
		// Профил с още един имот не се отваря с бележката само за единия.
		const four = await note('4');
		expect((await c.post('claim', { code: four })).status).toBe(200);
		expect((await c.get('home/es-1')).body.book.units).toHaveLength(2);
		const d = browser();
		await d.post('claim', { code: four, device: true });
		expect((await d.get('home/es-1')).body.book.units.map((u: { number: string }) => u.number)).toEqual(['4']);
		for (const p of ['books/es-1', 'books/es-1/residents', `books/es-1/as?u=${unit('3')}`, `books/es-1/asreport?u=${unit('3')}`]) expect((await d.get(p)).status).toBe(404);
		expect((await d.post('books/es-1/notes', { units: [unit('4')], temp: true })).status).toBe(404);
		const two = await note('2');
		const all = await Promise.all(Array.from({ length: 6 }, () => browser().post('claim', { code: two, device: true })));
		expect(all.map((r) => r.status).sort()).toEqual([200, 200, 200, 200, 200, 403]);
	});
	it('чужд, изтекъл, спрян и налучкван код не отварят нищо, а кодът не е в лога', async () => {
		const a = await manager(false);
		const one = (await a.post('books/es-1/notes', { units: [unit('3')] })).body.notes[0].code as string;
		expect((await browser().post('claim', { code: 'ABCD-EFGH', device: true })).status).toBe(403);
		const two = (await a.post('books/es-1/notes', { units: [unit('3')] })).body.notes[0].code as string;
		expect((await browser().post('claim', { code: one, device: true })).status).toBe(403);
		app.store.db.exec('UPDATE unit_codes SET expires = 1');
		expect((await browser().post('claim', { code: two, device: true })).status).toBe(403);
		for (let i = 0; i < 20; i++) await browser().post('claim', { code: `ABCD-EF${i + 10}`, device: true });
		expect((await browser().post('claim', { code: two, device: true })).status).toBe(429);
		const log = JSON.stringify(app.store.db.prepare('SELECT * FROM log').all());
		for (const x of [one, two]) for (const y of [x, x.replace('-', '')]) expect(log).not.toContain(y);
	});
	it('изгубен телефон: нова бележка спира досегашните устройства, но не и домоуправителя (RG-126)', async () => {
		const a = await manager(false);
		await a.post('books/es-1/mine', { unit: unit('3') });
		const code = (await a.post('books/es-1/notes', { units: [unit('3')] })).body.notes[0].code as string;
		const b = browser();
		const id = (await b.post('claim', { code, device: true })).body.user.id;
		const other = await neighbour(a, '2', '0888222222');
		// Обикновената нова бележка спира само стария код.
		await a.post('books/es-1/notes', { units: [unit('3')] });
		expect((await b.get('home/es-1')).status).toBe(200);
		expect((await a.post('books/es-1/notes', { stop: true })).status).toBe(400);
		const r = (await a.post('books/es-1/notes', { units: [unit('3')], stop: true })).body;
		expect(r).toMatchObject({ stopped: 1, days: 120 });
		expect((await b.get('home/es-1')).status).toBe(401);
		expect((await a.get('books/es-1')).status).toBe(200);
		expect((await other.get('home/es-1')).status).toBe(200);
		// С новата бележка човекът е пак в своя профил.
		expect((await b.post('claim', { code: r.notes[0].code, device: true })).body.user.id).toBe(id);
	});
	it('код за малко: 15 минути и не спира дадената бележка (RG-129)', async () => {
		const a = await manager(false);
		const code = (await a.post('books/es-1/notes', { units: [unit('3')] })).body.notes[0].code as string;
		expect((await a.post('books/es-1/notes', { temp: true })).status).toBe(400);
		const one = (await a.post('books/es-1/notes', { units: [unit('3')], temp: true })).body;
		expect(one).toMatchObject({ minutes: 15, notes: [{ units: [unit('3')] }] });
		const two = (await a.post('books/es-1/notes', { units: [unit('3')], temp: true })).body.notes[0].code as string;
		expect((await browser().post('claim', { code: one.notes[0].code, device: true })).status).toBe(403);
		const b = browser();
		expect((await b.post('claim', { code: two, device: true })).status).toBe(200);
		vi.useFakeTimers({ now: Date.now() + 16 * 60_000, toFake: ['Date'] });
		try {
			expect((await browser().post('note', { code: two })).status).toBe(403);
			expect((await browser().post('claim', { code, device: true })).body.user.id).toBe((await b.get('session')).body.user.id);
		} finally {
			vi.useRealTimers();
		}
	});
	it('иконата на iPhone: еднократен запис, който отваря същия профил, докато входът в Safari важи (RG-127)', async () => {
		const a = await manager(false);
		mkdirSync(join(dir, 'web'));
		writeFileSync(join(dir, 'web', 'manifest.webmanifest'), JSON.stringify({ name: 'Domovapp', start_url: './start', scope: './', icons: [{ src: 'brand/icon-192.png' }] }));
		const web = createApp({ data: dir, version: '0.0.1', web: join(dir, 'web') });
		await new Promise<void>((ok) => web.server.listen(0, '127.0.0.1', ok));
		const old = base;
		base = `http://127.0.0.1:${(web.server.address() as AddressInfo).port}`;
		const icon = async (b: Browser) => ((await b.get('manifest')).body.start_url as string).split('#i-')[1];
		const code = (await a.post('books/es-1/notes', { units: [unit('3')] })).body.notes[0].code as string;
		const b = browser();
		expect((await b.get('manifest')).body).toMatchObject({ start_url: '/start', scope: '/', icons: [{ src: '/brand/icon-192.png' }] });
		expect(await icon(a)).toBeUndefined();
		const me = (await b.post('claim', { code, device: true })).body.user;
		const key = await icon(b);
		// Още едно питане от телефона не разваля вече сложената икона.
		const spare = await icon(b);
		expect((await browser().post('enter', { token: key })).status).toBe(410);
		const i = browser();
		expect((await i.post('icon', { token: key })).body.user.id).toBe(me.id);
		expect((await i.get('home/es-1')).status).toBe(200);
		expect((await browser().post('icon', { token: key })).status).toBe(410);
		// Един телефон, макар и с два входа.
		expect((await a.get('books/es-1/residents')).body.list[0].devices).toBe(1);
		await b.post('logout');
		expect((await browser().post('icon', { token: spare })).status).toBe(410);
		expect((await i.get('home/es-1')).status).toBe(200);
		expect(JSON.stringify(app.store.db.prepare('SELECT * FROM log').all()) + JSON.stringify(app.store.db.prepare('SELECT * FROM tokens').all())).not.toContain(spare);
		base = old;
		web.server.closeAllConnections();
		await new Promise((ok) => web.server.close(ok));
		web.store.close();
	});
	it('важните телефони и кой вдига стоят извън историята; смененият списък измества стария (RG-134)', async () => {
		const a = await manager(false);
		const b = await neighbour(a, '3', '0888333333');
		await ops(a, { t: 'settings', settings: { phones: [{ name: 'Асансьор', phone: '0888 111 111', note: 'денонощно' }, { name: 'ВиК', phone: '02 111 11' }] } } as Op);
		await ops(a, { t: 'settings', settings: { callPhone: '0888 000 555' } } as Op);
		await ops(a, { t: 'settings', settings: { callName: 'Мария' } } as Op);
		const seen = async () => (await b.get('home/es-1')).body.book.settings;
		expect(await seen()).toMatchObject({ callPhone: '0888 000 555', callName: 'Мария', phones: [{ name: 'Асансьор', phone: '0888 111 111', note: 'денонощно' }, { name: 'ВиК', phone: '02 111 11' }] });
		const { entries: all } = (await a.get('books/es-1')).body;
		for (const x of ['111 111', '111 11', 'Мария', 'Асансьор']) expect(JSON.stringify(all)).not.toContain(x);
		await ops(a, { t: 'settings', settings: { phones: [{ name: 'Почистване', phone: '0888 222 222' }] } } as Op);
		expect((await seen()).phones).toEqual([{ name: 'Почистване', phone: '0888 222 222' }]);
		await ops(a, { t: 'settings', settings: { phones: null } } as unknown as Op);
		expect((await seen()).phones).toBeUndefined();
	});
	it('съседът иска промяна на данните си: влиза чак с „Одобри“, а телефонът не е в историята (RG-135)', async () => {
		const a = await manager(false);
		const b = await neighbour(a, '3', '0888333333');
		const ask = (body: object, who = b) => who.post('home/es-1/details', { unit: unit('3'), ...body });
		const now = (await b.get('home/es-1')).body.book.units[0];
		expect((await ask({ residents: now.residents })).status).toBe(400);
		expect((await ask({ residents: 31 })).status).toBe(400);
		expect((await ask({ residents: 1, kidsUnder6: 2 })).status).toBe(400);
		expect((await ask({ phone: 'телефон' })).status).toBe(400);
		expect((await b.post('home/es-1/details', { unit: unit('2'), residents: 5 })).status).toBe(404);
		expect((await ask({ residents: 5 })).status).toBe(200);
		const r = await ask({ residents: 4, pets: 1, phone: '0888 777 777', email: 'nov@example.com', note: 'Родих' });
		expect(r.body.asks).toMatchObject([{ unit: unit('3'), state: 'wait', data: { residents: 4, pets: 1 } }]);
		expect(r.body.book.units[0].residents).toBe(now.residents);
		// Второто искане е изместило първото.
		const list = (await a.get('books/es-1/asks')).body;
		expect(list).toHaveLength(1);
		expect(list[0].data).toEqual({ residents: 4, pets: 1, phone: '0888 777 777', email: 'nov@example.com', note: 'Родих' });
		expect((await b.get('books/es-1/asks')).status).toBe(404);
		expect((await b.post('books/es-1/ask', { id: list[0].id, ok: true })).status).toBe(404);
		expect((await a.post('books/es-1/ask', { id: list[0].id, ok: true })).body).toEqual([]);
		expect((await a.post('books/es-1/ask', { id: list[0].id, ok: true })).status).toBe(404);
		const v = (await b.get('home/es-1')).body;
		expect(v.asks[0]).toMatchObject({ state: 'yes', data: { residents: 4, pets: 1, phone: '•', email: '•' } });
		const { entries: all, people } = (await a.get('books/es-1')).body;
		expect(people[unit('3')]).toMatchObject({ phone: '0888 777 777', email: 'nov@example.com' });
		expect(JSON.stringify(all)).not.toMatch(/777 777|nov@example/);
		expect(all.at(-1).text).toContain('живущи → 4, животни → 1, нов контакт, по искане на съседа');
		// Само данните: случайният номер на имота понякога съдържа „777“.
		expect(JSON.stringify(app.store.db.prepare('SELECT data FROM asks').all())).not.toMatch(/777|nov@|Родих/);
	});
	it('наемател не сменя контакта на собственика; отказът стига до съседа с причината (RG-135)', async () => {
		const a = await manager(false);
		const code = (await a.post('books/es-1/notes', { units: [unit('3')] })).body.notes[0].code as string;
		const b = browser();
		await b.post('claim', { code, device: true, kind: 'tenant' });
		expect((await b.get('home/es-1')).body.owned).toEqual([]);
		expect((await b.post('home/es-1/details', { unit: unit('3'), phone: '0888 777 777' })).status).toBe(403);
		expect((await b.post('home/es-1/details', { unit: unit('3'), residents: 6 })).status).toBe(200);
		const [{ id }] = (await a.get('books/es-1/asks')).body;
		await a.post('books/es-1/ask', { id, ok: false, reason: 'Първо ми се обадете.' });
		const v = (await b.get('home/es-1')).body;
		expect(v.asks[0]).toMatchObject({ state: 'no', reason: 'Първо ми се обадете.' });
		expect(v.book.units[0].residents).not.toBe(6);
		// Спреният съсед вече не чака нищо.
		await b.post('home/es-1/details', { unit: unit('3'), residents: 7 });
		const row = (await a.get('books/es-1/residents')).body.list[0];
		await a.post('books/es-1/unresident', { resident: row.id });
		expect((await a.get('books/es-1/asks')).body).toEqual([]);
	});
	it('документите при съседа: споделените, годината и месеците, без чужди имоти (RG-133)', async () => {
		const a = await manager(false);
		const b = await neighbour(a, '3', '0888333333');
		await ops(a, { t: 'put', c: 'docs', r: { id: 'd-1', date: '2026-12-01', kind: 'invoice', title: 'Ремонт на покрива', files: [], note: 'за мен', shared: true } } as Op, { t: 'put', c: 'docs', r: { id: 'd-2', date: '2026-12-02', kind: 'letter', title: 'Скрито писмо', files: [] } } as Op);
		const v = (await b.get('home/es-1')).body;
		expect(v.docs.map((d: { title: string }) => d.title)).toEqual(['Ремонт на покрива']);
		expect(JSON.stringify(v)).not.toMatch(/Скрито писмо|за мен/);
		const y = (await b.get('home/es-1/year?y=1999')).body;
		expect(y.months.length).toBeGreaterThan(0);
		expect(Object.keys(y).sort()).toEqual(['earlier', 'end', 'expenseTotal', 'expenses', 'fund', 'income', 'incomeTotal', 'months', 'notPaid', 'start', 'year']);
		expect((await browser().get('home/es-1/year')).status).toBe(401);
		expect((await a.get(`books/es-1/asyear?u=${unit('3')}`)).body).toEqual(y);
	});
	it('събитие за календара: само обява с ден и предстоящо събрание, които съседът вижда (RG-137)', async () => {
		const a = await manager(false);
		const b = await neighbour(a, '3', '0888333333');
		await ops(a, { t: 'put', c: 'posts', r: { id: 'p-1', date: '2026-12-01', title: 'Спират водата', when: '2099-01-14', at: '09:00' } } as Op, { t: 'put', c: 'posts', r: { id: 'p-2', date: '2026-12-01', title: 'Без ден' } } as Op);
		const f = await b.file('home/es-1/event?p=p-1');
		expect(f.headers.get('content-type')).toBe('text/calendar; charset=utf-8');
		expect(f.bytes.toString()).toContain('DTSTART:20990114T070000Z');
		expect((await b.get('home/es-1/event?p=p-2')).status).toBe(404);
		expect((await browser().get('home/es-1/event?p=p-1')).status).toBe(401);
	});
	it('телефонът за съседите: вижда се от тях, но не влиза в историята (RG-128)', async () => {
		const a = await manager(false);
		const b = await neighbour(a, '3', '0888333333');
		expect((await b.get('home/es-1')).body.book.settings.callPhone).toBeUndefined();
		await ops(a, { t: 'settings', settings: { callPhone: '0888 000 555' } } as Op);
		expect((await b.get('home/es-1')).body.book.settings.callPhone).toBe('0888 000 555');
		const { entries: all, people } = (await a.get('books/es-1')).body;
		expect(JSON.stringify(all)).not.toContain('000 555');
		expect(people.call).toEqual({ phone: '0888 000 555' });
		await ops(a, { t: 'settings', settings: { callPhone: '' } } as Op);
		expect((await b.get('home/es-1')).body.book.settings.callPhone).toBeUndefined();
	});
	it('както го вижда съседът: само гледане, същите данни и само за който води или проверява книгата (RG-130)', async () => {
		const a = await manager(false);
		const code = (await a.post('books/es-1/notes', { units: [unit('3')] })).body.notes[0].code as string;
		expect((await a.post('note', { code })).body.as).toEqual({ book: 'es-1', units: [unit('3')] });
		expect((await a.post('note', { code })).body.debts).toBeUndefined();
		await ops(a, { t: 'settings', settings: { showDebts: true } } as Op);
		expect((await browser().post('note', { code })).body.debts).toBe(true);
		const b = browser();
		expect((await b.post('note', { code })).body.as).toBeUndefined();
		await b.post('claim', { code, device: true });
		// Исканията за промяна са само негови.
		const { asks: _, owned: __, ...own } = (await b.get('home/es-1')).body;
		expect((await a.get(`books/es-1/as?u=${unit('3')}`)).body).toEqual(own);
		expect((await a.get(`books/es-1/asreport?u=${unit('3')}`)).body).toEqual((await b.get('home/es-1/report')).body);
		expect((await a.get('books/es-1/as?u=nqma')).status).toBe(404);
		expect((await browser().get(`books/es-1/as?u=${unit('3')}`)).status).toBe(401);
		// Гледането не прави профил и не добавя имот.
		expect((await a.get('session')).body.user.resident).toBe(false);
		expect((await a.get('home/es-1')).status).toBe(404);
	});
	it('домоуправител не влиза с ПИН, а като съсед се свързва от своя профил', async () => {
		const a = await manager(false);
		await a.post('books/es-1/mine', { unit: unit('4') });
		expect((await a.post('me/pin', { phone: '0888999999', pin: '4826' })).status).toBe(200);
		expect((await browser().post('pin', { phone: '0888999999', pin: '4826' })).status).toBe(403);
		expect((await a.get('home/es-1')).body.book.units).toHaveLength(1);
		expect((await a.post('me/forget')).status).toBe(409);
	});
	it('нов имейл се потвърждава само от самия човек', async () => {
		const a = await manager();
		const b = await neighbour(a, '3', '0888333333');
		inbox = [];
		expect((await b.post('me/email', { email: 'dom@example.com' })).status).toBe(409);
		await b.post('me/email', { email: 'treti@example.com' });
		await vi.waitFor(() => expect(inbox).toHaveLength(1));
		const token = linkIn(inbox[0]);
		expect((await browser().post('enter', { token })).status).toBe(403);
		expect((await b.post('enter', { token })).status).toBe(200);
		expect((await b.get('home')).body.email).toBe('treti@example.com');
	});
	it('съседът изтрива профила си; домоуправителят спира достъп', async () => {
		const a = await manager(false);
		const b = await neighbour(a, '3', '0888333333');
		const c = await neighbour(a, '2', '0888222222');
		await b.post('me/forget');
		expect((await b.get('home')).status).toBe(401);
		expect(JSON.stringify(app.store.db.prepare('SELECT * FROM users').all())).not.toContain('359888333333');
		const { list } = (await a.get('books/es-1/residents')).body;
		expect(list).toHaveLength(1);
		await a.post('books/es-1/unresident', { resident: list[0].id });
		expect((await c.get('home/es-1')).status).toBe(404);
	});
});

describe('допитвания през сървъра (RG-74, RG-80)', () => {
	it('известие и имейл до съседите; гласуват, а резултатът се вижда след края', async () => {
		const a = await manager();
		await a.post('books/es-1/invites');
		await app.settle();
		const b = browser();
		await b.post('enter', { token: linkIn(inbox.find((x) => x.to === 'vtori@example.com')!) });
		const e = createECDH('prime256v1');
		const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/proba', p256dh: e.generateKeys().toString('base64url'), auth: Buffer.alloc(16, 7).toString('base64url') };
		expect((await b.post('me/push', { sub: { ...sub, endpoint: 'https://127.0.0.1/x' } })).status).toBe(400);
		expect((await b.post('me/push', { sub })).status).toBe(200);
		inbox = [];
		const pushed: Array<{ url: string; init: RequestInit }> = [];
		vi.stubGlobal('fetch', async (url: string, init: RequestInit) => (pushed.push({ url, init }), new Response('', { status: 201 })));
		expect((await ops(a, { t: 'put', c: 'polls', r: poll })).body.error).toBeUndefined();
		await app.settle();
		expect(inbox.map((x) => x.to).sort()).toEqual(['parvi@example.com', 'vtori@example.com']);
		expect(inbox[0].subject).toBe('бл. 7, вх. А: Допитване: Да сменим ли вратата?');
		expect(inbox[0].text).toContain(`${base}/home?t=news`);
		expect(pushed).toHaveLength(1);
		expect(JSON.parse(open(Buffer.from(pushed[0].init.body as Uint8Array), e, sub.auth))).toMatchObject({ title: 'Допитване: Да сменим ли вратата?', url: '/home?t=news' });

		const view = await b.post('home/es-1/vote', { poll: 'q1', unit: unit('2'), choice: 'yes' });
		expect(view.body.polls[0]).toMatchObject({ voted: 1, total: 4, mine: [{ number: 'Ап. 2', choice: 'yes' }] });
		expect(view.body.polls[0].count).toBeUndefined();
		expect((await b.post('home/es-1/vote', { poll: 'q1', unit: unit('3'), choice: 'yes' })).status).toBe(404);
		expect((await b.post('home/es-1/vote', { poll: 'q1', unit: unit('2'), choice: 'може би' })).status).toBe(409);
		expect((await b.post('home/es-1/vote', { poll: 'q1', unit: unit('2'), choice: 'no' })).body.polls[0].mine[0].choice).toBe('no');
	});
	it('включените известия се пробват веднага и са на този, който е влязъл (RG-177)', async () => {
		const a = await manager(false);
		const [b, c] = [await neighbour(a, '3', '0888333333'), await neighbour(a, '4', '0888444444')];
		const e = createECDH('prime256v1');
		const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/edin', p256dh: e.generateKeys().toString('base64url'), auth: Buffer.alloc(16, 7).toString('base64url') };
		const pushed: RequestInit[] = [];
		vi.stubGlobal('fetch', async (_: string, init: RequestInit) => (pushed.push(init), new Response('', { status: 201 })));
		await b.post('me/push', { sub, hello: true });
		await app.settle();
		expect(pushed).toHaveLength(1);
		expect(JSON.parse(open(Buffer.from(pushed[0].body as Uint8Array), e, sub.auth))).toMatchObject({ title: 'Известията работят', url: '/' });
		// Същият телефон, но влязъл е друг съсед: записва се на него, без второ пробно известие.
		const on = async () => (await a.get('books/es-1/residents')).body.list.filter((r: { push: boolean }) => r.push).map((r: { unit: string }) => r.unit);
		expect(await on()).toEqual([unit('3')]);
		await c.post('me/push', { sub });
		await app.settle();
		expect(pushed).toHaveLength(1);
		expect(await on()).toEqual([unit('4')]);
	});
	it('гласовете не пречат на домоуправителя да запише, а друга промяна — да', async () => {
		const a = await manager(false);
		await ops(a, { t: 'put', c: 'polls', r: poll });
		const b = await neighbour(a, '3', '0888333333');
		await b.post('home/es-1/vote', { poll: 'q1', unit: unit('3'), choice: 'yes' });
		const r = await ops(a, { t: 'settings', settings: { address: 'ул. Примерна 1' } });
		expect(r.status).toBe(200);
		expect(r.body.added.map((e: Entry) => (e.op.t === 'put' ? e.op.c : e.op.t))).toEqual(['votes', 'settings']);
		expect(entries.map((e) => e.n)).toEqual(entries.map((_, i) => i + 1));
		expect(replay(entries)!.votes).toHaveLength(1);
		const was = rev;
		await ops(a, { t: 'settings', settings: { address: 'x' } });
		rev = was;
		entries = entries.slice(0, -1);
		expect((await ops(a, { t: 'settings', settings: { address: 'y' } })).status).toBe(409);
	});
	it('напомня веднъж, само на негласувалите и само в прилично време', async () => {
		const a = await manager();
		await a.post('books/es-1/invites');
		await app.settle();
		const b = browser();
		await b.post('enter', { token: linkIn(inbox.find((x) => x.to === 'vtori@example.com')!) });
		await ops(a, { t: 'put', c: 'polls', r: { ...poll, date: todayIso(new Date(Date.now() - 864e5)), until: today } });
		await b.post('home/es-1/vote', { poll: 'q1', unit: unit('2'), choice: 'yes' });
		await app.settle();
		inbox = [];
		const at = (h: number) => new Date(`${today}T${String(h).padStart(2, '0')}:00:00`);
		app.tick(at(3));
		await app.settle();
		expect(inbox).toHaveLength(0);
		app.tick(at(12));
		app.tick(at(13));
		await app.settle();
		expect(inbox.map((x) => x.to)).toEqual(['parvi@example.com']);
	});
	it('който спре имейлите, не ги получава', async () => {
		const a = await manager();
		await a.post('books/es-1/invites');
		await app.settle();
		const b = browser();
		await b.post('enter', { token: linkIn(inbox.find((x) => x.to === 'vtori@example.com')!) });
		await b.post('me/mail', { on: false });
		inbox = [];
		await ops(a, { t: 'put', c: 'posts', r: { id: 'o1', date: today, title: 'Спират водата', text: 'В четвъртък от 9 до 12.' } });
		await app.settle();
		expect(inbox.map((x) => x.to)).toEqual(['parvi@example.com']);
	});
	it('замяна от архив пази съседите', async () => {
		const a = await manager(false);
		const b = await neighbour(a, '3', '0888333333');
		expect((await a.post('books', { id: 'es-1', entries, replace: true })).status).toBe(200);
		expect((await b.get('home/es-1')).body.book.units[0].number).toBe('3');
	});
});

/** Отваря известие, както го прави телефонът. */
function open(body: Buffer, me: ReturnType<typeof createECDH>, auth: string): string {
	const [salt, as] = [body.subarray(0, 16), body.subarray(21, 86)];
	const h = (s: Buffer, key: Buffer, info: Buffer | string, n: number) => Buffer.from(hkdfSync('sha256', key, s, info, n));
	const ikm = h(Buffer.from(auth, 'base64url'), me.computeSecret(as), Buffer.concat([Buffer.from('WebPush: info\0'), me.getPublicKey(), as]), 32);
	const d = createDecipheriv('aes-128-gcm', h(salt, ikm, 'Content-Encoding: aes128gcm\0', 16), h(salt, ikm, 'Content-Encoding: nonce\0', 12));
	d.setAuthTag(body.subarray(-16));
	const out = Buffer.concat([d.update(body.subarray(86, -16)), d.final()]);
	expect(out.at(-1)).toBe(2);
	return out.subarray(0, -1).toString();
}

describe('общо събрание през сървъра (RG-95, RG-98)', () => {
	const day = (n: number) => todayIso(new Date(Date.now() + n * 864e5));
	const item = { id: 'n1', kind: 'usual' as const, title: 'Бюджет за годината', said: 'Първи Съсед беше против' };
	const plan = { id: 'a1', date: today, on: day(1), at: '19:00', place: 'пред входа', by: 'manager' as const, email: 'dom@example.com', items: [item], urgent: true };
	const put = (r: object): Op => ({ t: 'put', c: 'assemblies', r }) as Op;
	it('поканата тръгва, когато е сложена на входа, веднъж има напомняне, а решенията идват с протокола', async () => {
		const a = await manager();
		await a.post('books/es-1/invites');
		await app.settle();
		const b = browser();
		await b.post('enter', { token: linkIn(inbox.find((x) => x.to === 'vtori@example.com')!) });
		await ops(a, ...replay(entries)!.units.filter((u) => u.kind === 'apartment').map((u): Op => ({ t: 'put', c: 'units', r: { ...u, idealPart: 25 } })));
		inbox = [];
		expect((await ops(a, put(plan))).body.error).toBeUndefined();
		await app.settle();
		expect(inbox).toHaveLength(0);
		expect((await b.get('home/es-1')).body.assemblies).toEqual([]);

		const posted = { ...plan, posted: { date: day(-1), at: '18:00' } };
		await ops(a, put(posted));
		await app.settle();
		expect(inbox.map((x) => x.to).sort()).toEqual(['parvi@example.com', 'vtori@example.com']);
		expect(inbox[0].subject).toContain('Общо събрание на');
		expect(inbox[0].text).toContain('1. Бюджет за годината');
		const seen = (await b.get('home/es-1')).body.assemblies;
		expect(seen[0]).toMatchObject({ a: { at: '19:00', place: 'пред входа' }, mine: [{ number: 'Ап. 2', pct: 25 }] });

		inbox = [];
		const noon = new Date(`${today}T12:00:00`);
		app.tick(noon);
		app.tick(noon);
		await app.settle();
		expect(inbox.filter((x) => x.subject.includes('Утре е общото събрание'))).toHaveLength(2);

		// Проведено вчера: същото събрание с по-ранен ден, за да не чака проверката до утре.
		const past = { ...plan, id: 'a2', on: day(-1), posted: { date: day(-3), at: '18:00' } };
		const present = ['1', '2', '3'].map((no) => ({ unitId: unit(no), how: 'self' as const }));
		const held = { ...past, chair: 'Председател Примеров', present, items: [{ ...item, votes: { [unit('1')]: 'no' as const, [unit('2')]: 'yes' as const, [unit('3')]: 'yes' as const } }] };
		await ops(a, put(past), put(held));
		await app.settle();
		inbox = [];
		const r = await ops(a, ...closeOps(replay(entries)!, held, today));
		expect(r.body.error).toBeUndefined();
		await app.settle();
		expect(inbox).toHaveLength(2);
		expect(inbox[0].subject).toContain('Готов е протоколът');
		expect(inbox[0].text).toContain('1. Бюджет за годината');
		const v = (await b.get('home/es-1')).body;
		expect(v.rulings).toHaveLength(1);
		expect(v.assemblies.find((x: { a: { id: string } }) => x.a.id === 'a2').items[0].result.passed).toBe(true);
		// Съседът не вижда нито имена, нито изказвания, нито чужди гласове.
		expect(JSON.stringify(v.assemblies)).not.toMatch(/Първи|Председател|dom@|votes|present/);
		expect(JSON.stringify(entries)).not.toMatch(/Председател Примеров|беше против/);
	});
	it('при отмяна съседите разбират', async () => {
		const a = await manager();
		await a.post('books/es-1/invites');
		const posted = { ...plan, posted: { date: today, at: '00:01' } };
		await ops(a, put(posted));
		await app.settle();
		inbox = [];
		await ops(a, put({ ...posted, cancelled: { at: today, reason: 'Няма ток във входа' } }));
		await app.settle();
		expect(inbox[0].subject).toContain('Отменено е общото събрание');
		expect(inbox[0].text).toContain('Няма ток във входа');
	});
});

describe('месечен отчет до съседите (RG-102)', () => {
	it('всеки получава само своята сметка; само за приключен месец и веднъж', async () => {
		const a = await manager();
		await a.post('books/es-1/invites');
		await app.settle();
		const b = browser();
		await b.post('enter', { token: linkIn(inbox.find((x) => x.to === 'vtori@example.com')!) });
		const garage = (await a.get('books/es-1/residents')).body.list.find((r: { unit: string }) => r.unit === unit('Г1'));
		await a.post('books/es-1/unresident', { resident: garage.id });
		const cat = replay(entries)!.categories.find((c) => c.method === 'equal')!;
		await ops(
			a,
			{ t: 'put', c: 'expenses', r: { id: 'x1', month: start, categoryId: cat.id, amount: 5000, scope: { level: 'all' }, paid: { from: 'cash' } } },
			{ t: 'put', c: 'payments', r: { id: 'p1', unitId: unit('2'), date: `${start}-05`, amount: 700, method: 'cash', receipt: 1, note: 'в брой пред Иван' } }
		);
		expect((await a.post('books/es-1/monthmail', { month: start })).status).toBe(409);
		await ops(a, { t: 'close', month: start, at: '', charges: [] });
		await app.settle();
		inbox = [];
		expect((await a.post('books/es-1/monthmail', { month: start })).body).toEqual({ people: 2, mail: 2, push: 0 });
		await app.settle();
		const mail = inbox.find((x) => x.to === 'vtori@example.com')!;
		expect(mail.subject).toContain('Отчет за');
		// Пет имота поравно: 10,00 € на имот; платени са 7,00 €.
		for (const line of ['Вашата сметка, ап. 2', 'Платено: 7,00', `${cat.name}: 10,00 € от 50,00 €`, 'дължите 3,00', 'Сметки за месеца: 50,00', 'В касата: 57,00']) expect(mail.text.replace(/\u00a0/g, ' ')).toContain(line);
		expect(mail.text).not.toMatch(/Първи|Втори|Иван|ап\. 1/);
		// Достъпът му до гаража е спрян: гаражът на същия собственик не влиза в писмото.
		expect(inbox.find((x) => x.to === 'parvi@example.com')!.text.replace(/\u00a0/g, ' ')).toContain('дължите 10,00');

		inbox = [];
		expect((await a.post('books/es-1/monthmail', { month: start })).body).toEqual({ sentOn: today });
		await app.settle();
		expect(inbox).toHaveLength(0);
		expect((await a.post('books/es-1/monthmail', { month: start, again: true })).body.people).toBe(2);
		expect((await b.post('books/es-1/monthmail', { month: start, again: true })).status).toBe(404);
	});
});

describe('предаване на управлението (RG-100, RG-101)', () => {
	const record = { id: 'h1', date: today, from: 'Домоуправител Примеров', to: 'Нов Примеров', money: [{ holder: 'main', name: 'Домоуправител', book: 10_000, counted: 9_900 }], items: ['Ключове'] };
	const hand = (a: Browser, x: object = {}) => a.post('books/es-1/handover', { name: 'Нов Примеров', email: 'nov@example.com', record, ...x });
	const joinAs = async (link: string) => {
		const n = browser();
		expect((await n.post('join', { token: link.split('#')[1], password: PASS })).status).toBe(200);
		return n;
	};
	it('досегашният остава домоуправител, докато новият не приеме', async () => {
		const a = await manager();
		await a.post('books/es-1/invites');
		await app.settle();
		inbox = [];
		const r = await hand(a);
		await app.settle();
		expect(r.body.mailed).toBe(true);
		expect(inbox[0]).toMatchObject({ to: 'nov@example.com' });
		expect(inbox[0].text).toContain('Приемам управлението');
		expect((await hand(a)).status).toBe(409);
		({ rev, entries } = (await a.get('books/es-1')).body);
		expect((await a.get('books/es-1')).body.passing).toMatchObject({ me: 'from', to: 'Нов Примеров' });
		const team = (await a.get('books/es-1/members')).body;
		expect((await a.post('books/es-1/unmember', { member: team.find((m: { email: string }) => m.email === 'nov@example.com').id })).status).toBe(409);
		// Никой друг не може да приеме вместо него.
		expect((await a.post('books/es-1/accept')).status).toBe(404);

		const n = await joinAs(r.body.link);
		expect((await n.get('books/es-1')).body.passing).toMatchObject({ me: 'to', from: 'Домоуправител Примеров' });
		inbox = [];
		expect((await n.post('books/es-1/accept')).body.user).toMatchObject({ manages: true, admin: false });
		await app.settle();
		expect(inbox.map((x) => x.subject)).toEqual(['бл. 7, вх. А: Нов домоуправител: Нов Примеров', 'бл. 7, вх. А: Нов домоуправител: Нов Примеров']);
		const now = (await n.get('books/es-1')).body;
		expect(now.passing).toBeNull();
		expect(replay(now.entries)!.handovers[0]).toMatchObject({ accepted: today, money: [{ counted: 9_900 }] });
		expect(JSON.stringify(now.entries.map((e: Entry) => [e.op, e.text]))).not.toMatch(/Примеров/);
		expect(now.people['h1|to'].name).toBe('Нов Примеров');
		// Досегашният е спрян като домоуправител, но е и Администратор на сървъра и това не е предадено.
		const after = (await n.get('books/es-1/members')).body;
		expect(after.filter((m: { until: string | null }) => !m.until).map((m: { email: string }) => m.email)).toEqual(['nov@example.com']);
		expect((await a.get('session')).body.user.admin).toBe(true);
	});
	it('по желание се предава и Администраторът, а досегашният остава заместник за малко', async () => {
		const a = await manager(false);
		const until = todayIso(new Date(Date.now() + 30 * 864e5));
		const r = await hand(a, { admin: true, stay: until });
		expect(r.body.mailed).toBe(false);
		const n = await joinAs(r.body.link);
		expect((await n.post('books/es-1/accept')).body.user.admin).toBe(true);
		expect((await a.get('session')).body.user).toMatchObject({ admin: false, manages: true });
		const old = (await n.get('books/es-1/members')).body.find((m: { email: string }) => m.email === 'dom@example.com');
		expect(old).toMatchObject({ until: null, expires: until });
		// Остатъчният достъп може да се спре веднага от новия.
		expect((await n.post('books/es-1/unmember', { member: old.id })).status).toBe(200);
		expect((await a.get('books/es-1')).status).toBe(404);
	});
	it('отказът маха достъпа на новия и записа', async () => {
		const a = await manager(false);
		const r = await hand(a);
		const n = await joinAs(r.body.link);
		expect((await n.post('books/es-1/nohandover')).status).toBe(200);
		expect((await n.get('books/es-1')).status).toBe(404);
		const b = (await a.get('books/es-1')).body;
		expect(b.passing).toBeNull();
		expect(replay(b.entries)!.handovers).toEqual([]);
		expect(b.people['h1|to']).toBeUndefined();
		expect((await hand(a, { email: 'dom@example.com' })).status).toBe(400);
	});
	it('съсед и контрольор не могат да предават', async () => {
		const a = await manager(false);
		const b = await neighbour(a, '3', '0888333333');
		expect((await hand(b)).status).toBe(404);
	});
});

describe('известия (RG-80)', () => {
	it('шифроването е по примера от RFC 8291', () => {
		const as = createECDH('prime256v1');
		as.setPrivateKey(Buffer.from('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', 'base64url'));
		const to = { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' };
		expect(encrypt('When I grow up, I want to be a watermelon', to, Buffer.from('DGv6ra1nlYgDCS1FRnbzlw', 'base64url'), as).toString('base64url')).toBe(
			'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN'
		);
	});
	it('подписът на сървъра е верен', () => {
		const keys = newKeys();
		const [, t] = /t=([^,]+), k=/.exec(vapid(keys, 'https://web.push.apple.com/abc', 'https://domovapp.github.io'))!;
		const [h, c, s] = t.split('.');
		const p = Buffer.from(keys.pub, 'base64url');
		const key = createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: p.subarray(1, 33).toString('base64url'), y: p.subarray(33).toString('base64url') } });
		expect(verify('sha256', Buffer.from(`${h}.${c}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url'))).toBe(true);
		expect(JSON.parse(Buffer.from(c, 'base64url').toString()).aud).toBe('https://web.push.apple.com');
	});
	it('приема само услугите на браузърите', () => {
		const s = { p256dh: Buffer.alloc(65).toString('base64url'), auth: Buffer.alloc(16).toString('base64url') };
		for (const ok of ['https://fcm.googleapis.com/fcm/send/x', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://web.push.apple.com/x', 'https://db5p.notify.windows.com/w/?token=x']) expect(isSubscription({ ...s, endpoint: ok })).toBe(true);
		for (const bad of ['http://fcm.googleapis.com/x', 'https://fcm.googleapis.com.zlo.example/x', 'https://zlo.example/fcm.googleapis.com/', 'https://127.0.0.1/', 'https://user@zlo.example/x']) expect(isSubscription({ ...s, endpoint: bad })).toBe(false);
	});
	it('един телефон, написан по различен начин', () => {
		expect(new Set(['0888 123 456', '+359 888 123 456', '00359888123456', '0888-123-456'].map(phoneOf))).toEqual(new Set(['359888123456']));
		expect(phoneOf('12')).toBe('');
	});
});

const PDF = Buffer.from('%PDF-1.4 проба');
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('снимка')]);
const onDisk = () => (existsSync(join(dir, 'files/es-1')) ? readdirSync(join(dir, 'files/es-1')) : []);

describe('документи и файлове (RG-82, RG-83)', () => {
	it('качва се, сваля се, споделеният се вижда от съседа, а изтритият изчезва и от диска', async () => {
		const a = await manager(false);
		const b = await neighbour(a, '3', '0888333333');
		expect((await a.up('books/es-1/files?ext=pdf', Buffer.from('<html>'))).status).toBe(415);
		expect((await a.up('books/es-1/files?ext=html', PDF)).status).toBe(415);
		expect((await a.up('books/es-1/files?ext=pdf', PDF, 'text/plain')).status).toBe(415);
		expect((await browser().up('books/es-1/files?ext=pdf', PDF)).status).toBe(401);
		expect((await b.up('books/es-1/files?ext=pdf', PDF)).status).toBe(404);
		const ref = (await a.up('books/es-1/files?ext=pdf', PDF)).body;
		expect(ref).toMatchObject({ ext: 'pdf', size: PDF.length });
		const key = `${ref.id}.pdf`;
		const doc = { id: 'd1', date: today, kind: 'protocol', title: 'Протокол от събранието', files: [ref], note: 'вътрешно' };
		expect((await ops(a, { t: 'put', c: 'docs', r: doc } as Op)).status).toBe(200);
		expect((await b.get('home/es-1')).body.docs).toEqual([]);
		expect((await b.file(`home/es-1/file?f=${key}`)).status).toBe(404);
		await ops(a, { t: 'put', c: 'docs', r: { ...doc, shared: true } } as Op);
		const seen = (await b.get('home/es-1')).body.docs;
		expect(seen).toHaveLength(1);
		expect(JSON.stringify(seen)).not.toContain('вътрешно');
		const got = await b.file(`home/es-1/file?f=${key}&n=${encodeURIComponent('Протокол „1“.pdf')}`);
		expect(got.bytes.equals(PDF)).toBe(true);
		expect(got.headers.get('content-type')).toBe('application/pdf');
		expect(got.headers.get('content-disposition')).toMatch(/^inline; filename\*=UTF-8''%D0/);
		expect((await a.file('books/es-1/file?f=../../domovapp.db')).status).toBe(404);
		expect(onDisk()).toEqual([key]);
		await ops(a, { t: 'del', c: 'docs', id: 'd1' } as Op);
		expect(onDisk()).toEqual([]);
	});
	it('незаписаното качване се маха след ден; копието на второто място пази изтритото още малко', async () => {
		const a = await manager(false);
		const ref = (await a.up('books/es-1/files?ext=jpg', JPG)).body;
		const key = `${ref.id}.jpg`;
		app.sweepFiles();
		expect(onDisk()).toEqual([key]);
		const extra = join(dir, 'vtoro');
		app.sweepFiles();
		app.copyFiles(extra, 30);
		expect(readdirSync(join(extra, 'files/es-1'))).toEqual([key]);
		const old = new Date(Date.now() - 2 * 864e5);
		utimesSync(join(dir, 'files/es-1', key), old, old);
		app.sweepFiles();
		app.copyFiles(extra, 30);
		expect(onDisk()).toEqual([]);
		expect(readdirSync(join(extra, 'files/es-1'))).toEqual([`${key}.gone`]);
		new Files(dir).copyTo(extra, 30, Date.now() + 31 * 864e5);
		expect(readdirSync(join(extra, 'files/es-1'))).toEqual([]);
	});
});

describe('сигнали за повреди (RG-84)', () => {
	it('съседът подава, домоуправителят отговаря, другите го виждат само споделен', async () => {
		const a = await manager();
		const b = await neighbour(a, '3', '0888333333');
		const c = await neighbour(a, '4', '0888444444');
		inbox = [];
		const ref = (await b.up('home/es-1/files?ext=jpg', JPG)).body;
		expect((await b.up('home/es-1/files?ext=pdf', PDF)).status).toBe(415);
		expect((await b.post('home/es-1/issue', { title: '  ', files: [] })).status).toBe(409);
		expect((await b.post('home/es-1/issue', { title: 'Тече', files: [{ id: 'f'.repeat(64), ext: 'jpg', size: 5 }] })).status).toBe(400);
		const sent = (await b.post('home/es-1/issue', { title: 'Не свети на етаж 2', text: 'Обадете се на Петър, 0888', files: [ref], unit: unit('1') })).body;
		expect(sent.issues).toHaveLength(1);
		expect(sent.issues[0]).toMatchObject({ mine: true, state: 'new', text: 'Обадете се на Петър, 0888', unitId: unit('3') });
		expect(sent.issues[0].from).toBeUndefined();
		await app.settle();
		expect(inbox.map((l) => l.to)).toEqual(['dom@example.com']);
		expect(inbox[0].subject).toContain('Сигнал от ап. 3');
		// Текстът не е в историята, а при личните данни.
		const row = (await a.get('books/es-1')).body;
		const last = row.entries.at(-1);
		expect(JSON.stringify(last)).not.toContain('Петър');
		expect(row.people[last.op.r.id].note).toContain('Петър');
		expect((await c.get('home/es-1')).body.issues).toEqual([]);
		expect((await c.file(`home/es-1/file?f=${ref.id}.jpg`)).status).toBe(404);
		// Домоуправителят е със стара версия: чуждият нов сигнал не му пречи.
		expect((await ops(a, { t: 'put', c: 'posts', r: { id: 'p1', date: today, title: 'Обява' } } as Op)).status).toBe(200);
		({ rev, entries } = (await a.get('books/es-1')).body);
		const issue = { ...last.op.r, state: 'work', steps: [{ date: today, state: 'work', text: 'Поръчана е крушка' }], shared: true };
		await ops(a, { t: 'put', c: 'issues', r: { ...issue, text: 'Обадете се на Петър, 0888' } } as Op);
		expect((await b.get('home/es-1')).body.issues[0].steps).toHaveLength(1);
		const shared = (await c.get('home/es-1')).body.issues;
		expect(shared[0]).toMatchObject({ mine: false, state: 'work' });
		expect((await c.file(`home/es-1/file?f=${ref.id}.jpg`)).status).toBe(200);
	});
});

describe('собственик и наемател (RG-87), заместник (RG-88)', () => {
	it('гласува само собственикът; домоуправителят може да смени вида', async () => {
		const a = await manager(false);
		const { notes } = (await a.post('books/es-1/notes', { units: [unit('4')] })).body;
		const t = browser();
		await t.post('claim', { code: notes[0].code, phone: '0888555555', pin: '4826', kind: 'tenant' });
		await ops(a, { t: 'put', c: 'polls', r: poll } as Op);
		const seen = (await t.get('home/es-1')).body;
		expect([seen.votes, seen.polls[0].mine]).toEqual([false, []]);
		expect((await t.post('home/es-1/vote', { poll: 'q1', unit: unit('4'), choice: 'yes' })).status).toBe(403);
		const row = (await a.get('books/es-1/residents')).body.list[0];
		expect(row.kind).toBe('tenant');
		await a.post('books/es-1/residentkind', { resident: row.id, kind: 'owner' });
		expect((await t.post('home/es-1/vote', { poll: 'q1', unit: unit('4'), choice: 'yes' })).status).toBe(200);
	});
	it('заместникът има достъп до последния си ден и не се брои за единствен домоуправител', async () => {
		const a = await manager(false);
		expect((await a.post('books/es-1/members', { email: 'z@example.com', name: 'Заместник', until: '2020-01-01' })).status).toBe(400);
		const r = (await a.post('books/es-1/members', { email: 'z@example.com', name: 'Заместник', until: today })).body;
		const z = browser();
		await z.post('join', { token: r.link.split('#')[1], password: PASS });
		expect((await z.get('books/es-1')).status).toBe(200);
		const me = r.members.find((m: { email: string }) => m.email === 'dom@example.com');
		expect((await a.post('books/es-1/unmember', { member: me.id })).status).toBe(409);
		app.store.db.prepare("UPDATE members SET expires = '2020-01-01' WHERE expires IS NOT NULL").run();
		expect((await z.get('books/es-1')).status).toBe(404);
		expect((await z.get('books')).body).toEqual([]);
	});
});

/** Намереното от независимия преглед на 25.12.2026 (RG-142…RG-147). Всяка проба минаваше преди поправката. */
describe('независим преглед', () => {
	const note = async (a: Browser, ...no: string[]) => (await a.post('books/es-1/notes', { units: no.map(unit) })).body.notes[0].code as string;
	const lock = (phone: string) => app.store.db.prepare('UPDATE users SET pin_fails = 10 WHERE phone = ?').run(phone);

	it('десет грешни ПИН-а не отварят чужд профил с бележка за друг имот', async () => {
		const a = await manager(false);
		const victim = await neighbour(a, '3', '0888333333');
		const code = await note(a, '4');
		lock('359888333333');
		const r = await browser().post('claim', { code, phone: '0888333333', pin: '5937' });
		expect(r.status).toBe(403);
		expect(r.body.error).toContain('заключен');
		expect((await victim.get('home/es-1')).body.book.units.map((u: { number: string }) => u.number)).toEqual(['3']);
		expect((await browser().post('pin', { phone: '0888333333', pin: '5937' })).status).toBe(401);
		// Неговата бележка го отключва, както досега.
		expect((await browser().post('claim', { code: await note(a, '3'), phone: '0888333333', pin: '5937' })).status).toBe(200);
	});
	it('бележка за един от имотите не сменя ПИН-а на профил с повече имоти', async () => {
		const a = await manager(false);
		const b = await neighbour(a, '3', '0888333333');
		expect((await b.post('claim', { code: await note(a, '4') })).status).toBe(200);
		// Наемателят на 4 намира бележката за 4 и знае телефона на собственика, който живее в 3.
		const code = await note(a, '4');
		expect((await browser().post('claim', { code, phone: '0888333333', pin: '5937' })).status).toBe(403);
		lock('359888333333');
		expect((await browser().post('claim', { code, phone: '0888333333', pin: '5937' })).status).toBe(403);
		expect((await browser().post('claim', { code, device: true })).status).toBe(200);
	});
	it('връзка от писмо не замества паролата на управителя', async () => {
		const a = await manager();
		inbox = [];
		const b = browser();
		expect((await b.post('maillink', { email: 'dom@example.com' })).body).toEqual({});
		await vi.waitFor(() => expect(inbox).toHaveLength(1));
		expect(inbox[0].text).toContain('/login');
		expect(inbox[0].text).not.toContain('#v-');
		// Връзка отпреди да поеме управлението или за добавяне на имот: иска вход с парола, но не се губи.
		const id = (await a.get('session')).body.user.id;
		const token = app.store.addEntry(id, 30, { book: 'es-1', units: [unit('4')], kind: 'owner' });
		expect((await b.post('enter', { token })).status).toBe(403);
		expect((await b.get('books')).status).toBe(401);
		expect((await a.post('enter', { token })).status).toBe(200);
		expect((await a.get('home/es-1')).body.book.units).toHaveLength(1);
	});
	it('съсед, поканен да управлява, не получава правата на устройствата си, влезли само с бележка', async () => {
		const a = await manager();
		await a.post('books/es-1/invites');
		await app.settle();
		const b = browser();
		expect((await b.post('enter', { token: linkIn(inbox.find((l) => l.to === 'vtori@example.com')!) })).status).toBe(200);
		expect((await b.get('home')).status).toBe(200);
		await a.post('books/es-1/members', { email: 'vtori@example.com', name: 'Втори', role: 'manager' });
		expect((await b.get('books/es-1')).status).toBe(401);
	});
	it('спрян документ не се връща през сигнал, нито чужда снимка', async () => {
		const a = await manager(false);
		const b = await neighbour(a, '3', '0888333333');
		const c = await neighbour(a, '2', '0888222222');
		const ref = (await a.up('books/es-1/files?ext=pdf', PDF)).body;
		const d = { id: 'd1', date: today, kind: 'protocol', title: 'Протокол', files: [ref], shared: true };
		await ops(a, { t: 'put', c: 'docs', r: d } as Op);
		const path = `home/es-1/file?f=${ref.id}.pdf`;
		expect((await b.file(path)).status).toBe(200);
		await ops(a, { t: 'put', c: 'docs', r: { ...d, shared: undefined } } as Op);
		expect((await b.file(path)).status).toBe(404);
		expect((await b.post('home/es-1/issue', { title: 'x', files: [ref] })).status).toBe(400);
		expect((await b.file(path)).status).toBe(404);
		const own = (await b.up('home/es-1/files?ext=jpg', JPG)).body;
		expect((await c.post('home/es-1/issue', { title: 'x', files: [own] })).status).toBe(400);
		expect((await b.post('home/es-1/issue', { title: 'Лампата', files: [own] })).status).toBe(200);
	});
	it('съсед не напълва лога и не пише в него като домоуправител', async () => {
		const a = await manager(false);
		const b = await neighbour(a, '3', '0888333333');
		const count = (kind: string) => app.store.readLog('es-1').filter((l) => l.kind === kind).length;
		const roles = count('role');
		await b.post('log', { kind: 'role', text: 'Нов домоуправител: Измислен' });
		expect(count('role')).toBe(roles);
		for (let i = 0; i < 200; i++) await b.post('log', { kind: 'page', text: 'x'.repeat(2000) });
		expect(count('page')).toBeLessThanOrEqual(120);
		expect(Math.max(...app.store.readLog('es-1').filter((l) => l.kind === 'page').map((l) => l.text.length))).toBe(500);
		await a.post('log', { kind: 'archive', text: 'Свален архив' });
		expect(count('archive')).toBe(1);
	});
	it('правото и броят се проверяват, преди големият файл да се прочете', async () => {
		const a = await manager(false);
		const b = await neighbour(a, '3', '0888333333');
		expect(await b.early('books/es-1/files?ext=pdf', 20_000_000)).toBe(404);
		expect(await browser().early('books/es-1/files?ext=pdf', 20_000_000)).toBe(401);
		expect(await browser().early('books', 50_000_000, 'application/json')).toBe(401);
		expect(await b.early('books', 50_000_000, 'application/json')).toBe(413);
		for (let i = 0; i < 30; i++) await b.up('home/es-1/files?ext=jpg', JPG);
		expect(await b.early('home/es-1/files?ext=jpg', 5_000_000)).toBe(429);
		expect((await a.up('books/es-1/files?ext=pdf', PDF)).status).toBe(200);
	});
	it('контрольорът вижда всички, затова влиза само с парола: без връзка, без ПИН и за малко', async () => {
		const a = await manager();
		const link = (await a.post('books/es-1/members', { email: 'kontrol@example.com', name: 'Контрольор', role: 'auditor' })).body.link.split('#')[1];
		const c = browser();
		expect((await c.post('join', { token: link, password: 'трета дълга 3' })).status).toBe(200);
		expect((await c.get('books/es-1')).body.role).toBe('auditor');
		inbox = [];
		const b = browser();
		expect((await b.post('maillink', { email: 'kontrol@example.com' })).body).toEqual({});
		await vi.waitFor(() => expect(inbox).toHaveLength(1));
		expect(inbox[0].text).not.toContain('#v-');
		const id = (await c.get('session')).body.user.id;
		expect((await b.post('enter', { token: app.store.addEntry(id, 30, {}) })).status).toBe(403);
		expect((await b.get('books/es-1')).status).toBe(401);
		expect((await c.post('me/forget')).status).not.toBe(200);
		// Щом вече не е контрольор и е само съсед, връзката пак работи.
		const m = (await a.get('books/es-1/members')).body.find((x: { email: string }) => x.email === 'kontrol@example.com');
		expect(m).toBeTruthy();
	});
});
