/** Сметки по пощата през истински HTTP и истинска (местна) IMAP кутия: RG-139…RG-141. */
import { existsSync, mkdtempSync, readFileSync, rmSync, utimesSync } from 'node:fs';
import { createServer, type AddressInfo, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { monthOf, todayIso } from '../src/lib/core/months.ts';
import { FORMAT_VERSION, replay, type Entry, type Op } from '../src/lib/core/ops.ts';
import { setupOps, toEntries } from '../src/lib/core/setup.ts';
import type { FileRef } from '../src/lib/core/types.ts';
import { createApp } from './app.ts';
import { fromHtml, readLetter, words } from './mime.ts';
import { pdfText } from './pdf.ts';

const PDF = readFileSync(new URL('./fixtures/faktura.pdf', import.meta.url));
const b64 = (s: string | Buffer) => Buffer.from(s).toString('base64').replace(/(.{76})(?=.)/g, '$1\r\n');
interface Mail {
	from?: string;
	subject?: string;
	text?: string;
	pdf?: Buffer[];
	id?: string;
	auth?: string;
	date?: Date;
}
const compose = (m: Mail) =>
	Buffer.from(
		[
			...(m.auth === undefined ? [] : [`Authentication-Results: mx.example.com;\r\n ${m.auth}`]),
			`From: =?UTF-8?B?${b64('Асансьори Пример')}?= <${m.from ?? 'faktura@asansyori.example.com'}>`,
			`Subject: =?UTF-8?B?${b64(m.subject ?? 'Фактура')}?=`,
			`Date: ${(m.date ?? new Date()).toUTCString()}`,
			`Message-ID: <${m.id ?? Math.random().toString(36)}@example.com>`,
			'Content-Type: multipart/mixed; boundary="a.b+c"',
			'',
			`--a.b+c\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${b64(m.text ?? 'Здравейте, изпращаме ви фактурата.')}`,
			...(m.pdf ?? [PDF]).map((p, i) => `--a.b+c\r\nContent-Type: application/octet-stream; name="f${i}.pdf"\r\nContent-Transfer-Encoding: base64\r\nContent-Disposition: attachment; filename="f${i}.pdf"\r\n\r\n${b64(p)}`),
			'--a.b+c--',
			''
		].join('\r\n')
	);

/** Прост PDF с един шрифт с по два байта на буква, както ги правят програмите за фактури. */
function pdf(lines: string[], tail = ''): Buffer {
	const all = [...new Set(lines.join(''))];
	const hex = (s: string) => [...s].map((c) => (all.indexOf(c) + 1).toString(16).padStart(4, '0')).join('');
	const cmap = `1 begincodespacerange <0000> <ffff> endcodespacerange ${all.length} beginbfchar ${all.map((c, i) => `<${(i + 1).toString(16).padStart(4, '0')}> <${c.charCodeAt(0).toString(16).padStart(4, '0')}>`).join(' ')} endbfchar`;
	const stream = (s: string) => {
		const z = deflateSync(Buffer.from(s, 'latin1'));
		return `<< /Filter /FlateDecode /Length ${z.length} >>\nstream\n${z.toString('latin1')}\nendstream`;
	};
	const page = `BT /F 10 Tf 1 0 0 1 50 800 Tm ${lines.map((l) => `<${hex(l)}> Tj 0 -14 Td`).join(' ')} ET`;
	const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 /Resources << /Font << /F 5 0 R >> >> >>', '<< /Type /Page /Parent 2 0 R /Contents [4 0 R] >>', stream(page), '<< /Type /Font /Subtype /Type0 /ToUnicode 6 0 R /DescendantFonts [<< /DW 600 >>] >>', stream(cmap)];
	return Buffer.from(`%PDF-1.4\n${objects.map((o, i) => `${i + 1} 0 obj\n${o}\nendobj`).join('\n')}\n${tail}trailer << /Root 1 0 R >>\n%%EOF`, 'latin1');
}

let box: Array<{ uid: number; raw: Buffer; from: string; date: Date }> = [];
let validity = 7;
let asked: string[] = [];
let down = false;
let imap: Server;
const put = (m: Mail = {}) => box.push({ uid: (box.at(-1)?.uid ?? 100) + 1, raw: compose(m), from: m.from ?? 'faktura@asansyori.example.com', date: m.date ?? new Date() });
let dir = '';
let app: ReturnType<typeof createApp>;
let base = '';
beforeEach(async () => {
	[box, validity, asked, down] = [[], 7, [], false];
	imap = createServer((s) => {
		if (down) return void s.destroy();
		let data = Buffer.alloc(0);
		// На малки парчета: буква и дължина могат да се разкъсат по средата.
		const say = (x: string | Buffer) => {
			const b = Buffer.from(x);
			for (let i = 0; i < b.length; i += 1000) s.write(b.subarray(i, i + 1000));
		};
		s.on('error', () => undefined);
		say('* OK proba\r\n');
		s.on('data', (d) => {
			data = Buffer.concat([data, d]);
			for (let i = data.indexOf('\r\n'); i >= 0; i = data.indexOf('\r\n')) {
				const [, tag, line] = /^(\S+) (.*)$/.exec(data.subarray(0, i).toString())!;
				data = data.subarray(i + 2);
				asked.push(line.replace(/tajna/, '…'));
				const one = box.find((x) => x.uid === Number(/^UID FETCH (\d+)/.exec(line)?.[1]));
				if (line.startsWith('LOGIN')) say(line === 'LOGIN "vhod@example.com" "tajna"' ? `${tag} OK\r\n` : `${tag} NO no\r\n`);
				else if (line === 'EXAMINE INBOX') say(`* ${box.length} EXISTS\r\n* OK [UIDVALIDITY ${validity}] ok\r\n${tag} OK [READ-ONLY]\r\n`);
				else if (line.startsWith('UID SEARCH')) {
					const [, after, since, from] = /^UID SEARCH UID (\d+):\* SINCE (\S+) FROM "(.*)"$/.exec(line)!;
					// Както истинските сървъри: „:*“ връща и последното писмо, дори да е по-старо от началото.
					const list = box.filter((x) => (x.uid >= Number(after) || x === box.at(-1)) && x.date >= new Date(`${since} UTC`) && (x.from.includes(from) || x.raw.includes(from)));
					say(`* SEARCH${list.map((x) => ` ${x.uid}`).join('')}\r\n${tag} OK\r\n`);
				} else if (one && line.includes('RFC822.SIZE')) say(`* 1 FETCH (UID ${one.uid} RFC822.SIZE ${one.raw.length})\r\n${tag} OK\r\n`);
				else if (one && line.includes('BODY.PEEK[]')) say(Buffer.concat([Buffer.from(`* 1 FETCH (UID ${one.uid} BODY[] {${one.raw.length}}\r\n`), one.raw, Buffer.from(`)\r\n${tag} OK\r\n`)]));
				else if (line === 'LOGOUT') s.end(`* BYE\r\n${tag} OK\r\n`);
				else say(`${tag} BAD\r\n`);
			}
		});
	});
	await new Promise<void>((ok) => imap.listen(0, '127.0.0.1', ok));
	dir = mkdtempSync(join(tmpdir(), 'dv-'));
	app = createApp({ data: dir, version: '0.0.1' });
	app.store.migrate();
	await new Promise<void>((ok) => app.server.listen(0, '127.0.0.1', ok));
	base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
});
afterEach(async () => {
	await app.settle();
	app.server.closeAllConnections();
	await new Promise((ok) => app.server.close(ok));
	await new Promise((ok) => imap.close(ok));
	app.store.close();
	rmSync(dir, { recursive: true, force: true });
});
function browser() {
	let cookie = '';
	const call = async (method: string, path: string, body?: unknown) => {
		const r = await fetch(`${base}/api/${path}`, { method, headers: { 'x-domovapp-format': String(FORMAT_VERSION), ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
		const set = r.headers.get('set-cookie');
		if (set) cookie = set.split(';')[0];
		return { status: r.status, body: (await r.json()) as any };
	};
	return { get: (p: string) => call('GET', p), post: (p: string, b: unknown = {}) => call('POST', p, b) };
}
type Browser = ReturnType<typeof browser>;
const month = monthOf(todayIso());
let entries: Entry[] = [];
let rev = 0;
async function manager(mail = true): Promise<Browser> {
	const a = browser();
	await a.post('setup', { code: app.firstCode(), name: 'Домоуправител Примеров', email: 'dom@example.com', password: 'дълга парола 1' });
	const items = setupOps({ settings: { name: 'бл. 7, вх. А', startMonth: month, openingCash: 10_000, fund: { method: 'off', amount: 0 }, minWage: {} }, buildings: [{ name: 'Блок', entrances: [{ name: 'А', from: 1, to: 4, floors: 2, firstFloor: 1 }] }] });
	expect((await a.post('books', { id: 'es-1', entries: toEntries(items) })).status).toBe(200);
	({ rev, entries } = (await a.get('books/es-1')).body);
	if (mail) app.store.set('mail', { host: 'smtp.example.com', port: 465, user: 'vhod@example.com', pass: 'tajna', from: 'vhod@example.com', name: 'бл. 7' });
	return a;
}
const category = () => replay(entries)!.categories[0].id;
const rule = (x: object = {}) => ({ email: 'faktura@asansyori.example.com', has: '', category: category(), scope: { level: 'all' }, host: '127.0.0.1', port: (imap.address() as AddressInfo).port, ...x });
/** Както го прави приложението: сметката и документът влизат в книгата, после писмото се отбелязва. */
async function accept(a: Browser, b: any) {
	const list: Op[] = [
		{ t: 'put', c: 'expenses', r: { id: `xm-${b.key}`, month, categoryId: b.category, amount: b.amount ?? 100, scope: { level: 'all' }, doc: b.doc, unpaid: true, paid: { from: 'cash' } } },
		{ t: 'put', c: 'docs', r: { id: `dm-${b.key}`, date: todayIso(), kind: 'invoice', title: 'Фактура', files: b.files as FileRef[], expense: `xm-${b.key}` } }
	];
	const r = await a.post('books/es-1/ops', { rev, n: entries.length, items: list.map((op) => ({ op, text: 'x' })) });
	expect(r.status, JSON.stringify(r.body)).toBe(200);
	rev = r.body.rev;
	entries = [...entries, ...r.body.added];
	return a.post('books/es-1/bill', { id: b.id, ok: true });
}

describe('RG-139: сметка от доставчик по пощата', () => {
	it('предлага сумата, номера и файла; влиза чак след записа', async () => {
		const a = await manager();
		put({ id: 'edno', auth: 'dkim=pass header.i=@asansyori.example.com; spf=pass' });
		put({ from: 'priyatel@example.com', subject: 'Лично писмо', text: 'Общо 99,00 €' });
		const r = await a.post('books/es-1/sender', rule());
		expect(r.status, JSON.stringify(r.body)).toBe(200);
		expect(r.body).toMatchObject({ ready: true, admin: true, box: { user: 'vhod@example.com', host: '127.0.0.1' } });
		expect(r.body.senders).toMatchObject([{ email: 'faktura@asansyori.example.com', skipped: 0 }]);
		expect(r.body.list).toHaveLength(1);
		const b = r.body.list[0];
		expect(b).toMatchObject({ amount: 5250, sure: true, doc: '0000001234', name: 'Асансьори Пример', subject: 'Фактура', proven: true, category: category() });
		expect(b.files).toMatchObject([{ ext: 'pdf', size: PDF.length }]);
		expect((await a.post('books/es-1/bill', { id: b.id, ok: true })).status).toBe(409);
		const done = await accept(a, b);
		expect(done.body.list).toEqual([]);
		// Същото писмо не идва пак, нито при ново четене, нито при махнат и върнат доставчик, нито при преномерирана кутия.
		validity = 8;
		await app.checkBills();
		const id = done.body.senders[0].id;
		await a.post('books/es-1/sender', { id, gone: true });
		expect((await a.post('books/es-1/sender', rule())).body.list).toEqual([]);
		// Нищо в пощата не се променя, а паролата минава само при вход.
		expect(asked.every((x) => /^(LOGIN|EXAMINE|UID SEARCH|UID FETCH \d+ \((RFC822\.SIZE|BODY\.PEEK\[\])\)|LOGOUT)/.test(x))).toBe(true);
	});
	it('ново писмо идва при следващото четене; отказаното не се връща', async () => {
		const a = await manager();
		await a.post('books/es-1/sender', rule());
		put({ subject: 'Реклама', pdf: [], text: 'Нови асансьори!' });
		await app.checkBills();
		let list = (await a.get('books/es-1/bills')).body.list;
		expect(list).toMatchObject([{ subject: 'Реклама', files: [], proven: null }]);
		expect(list[0].amount).toBeUndefined();
		expect((await a.post('books/es-1/bill', { id: list[0].id, ok: false })).body.list).toEqual([]);
		put({ subject: 'Фактура 2' });
		await app.checkBills();
		list = (await a.get('books/es-1/bills')).body.list;
		expect(list.map((x: any) => x.subject)).toEqual(['Фактура 2']);
		expect(asked.filter((x) => x.includes('BODY.PEEK'))).toHaveLength(2);
	});
	it('един подател, два номера: всеки доставчик взема своята фактура', async () => {
		const a = await manager();
		const cats = replay(entries)!.categories;
		put({ from: 'noreply@tok.example.com', pdf: [pdf(['Клиентски № 4100 111', 'Сума за плащане: 12,30 €']), pdf(['Клиентски № 4100 222', 'Сума за плащане: 45,60 €'])] });
		put({ from: 'noreply@tok.example.com', pdf: [pdf(['Клиентски № 999', 'Сума за плащане: 7,00 €'])] });
		await a.post('books/es-1/sender', rule({ email: '@tok.example.com', has: '4100111' }));
		const r = await a.post('books/es-1/sender', rule({ email: 'noreply@tok.example.com', has: '4100-222', category: cats[1].id }));
		expect(r.body.list.map((x: any) => [x.amount, x.category, x.files.length])).toEqual([[1230, cats[0].id, 1], [4560, cats[1].id, 1]]);
		expect(r.body.senders.map((x: any) => x.skipped)).toEqual([1, 1]);
	});
	it('казва кога нещо не е наред: друга сметка, непотвърден подател, същият номер', async () => {
		const a = await manager();
		put({ pdf: [pdf(['Фактура № 111111', 'Сума за плащане: 10,00 €', 'IBAN BG80BNBG96611020345678'])] });
		const first = (await a.post('books/es-1/sender', rule())).body.list[0];
		expect(first).toMatchObject({ iban: 'BG80BNBG96611020345678', doc: '111111' });
		expect(first.was).toBeUndefined();
		await accept(a, first);
		put({ auth: 'dkim=fail; spf=pass smtp.mailfrom=drug.example.com; dmarc=fail', pdf: [pdf(['Фактура № 111111', 'Сума за плащане: 10,00 €', 'IBAN BG18RZBB91550123456789'])] });
		await app.checkBills();
		expect((await a.get('books/es-1/bills')).body.list[0]).toMatchObject({ proven: false, was: 'BG80BNBG96611020345678', iban: 'BG18RZBB91550123456789', same: month });
	});
	it('чужд адрес в името на подателя не минава', async () => {
		const a = await manager();
		box.push({ uid: 101, from: '', date: new Date(), raw: Buffer.from('From: "faktura@asansyori.example.com" <lad@example.net>\r\nSubject: x\r\n\r\nОбщо 5,00 €') });
		const r = await a.post('books/es-1/sender', rule());
		expect(r.body).toMatchObject({ list: [], senders: [{ skipped: 0 }] });
	});
	it('пощата не отговаря: нищо не се губи и причината се вижда', async () => {
		const a = await manager();
		expect((await a.post('books/es-1/sender', rule({ port: 1 }))).status).toBe(502);
		expect((await a.get('books/es-1/bills')).body.senders).toEqual([]);
		await a.post('books/es-1/sender', rule());
		put();
		down = true;
		await app.checkBills();
		await app.checkBills();
		expect((await a.get('books/es-1/bills')).body.box.error).toBeTruthy();
		expect(app.store.readLog('es-1').filter((l) => l.kind === 'error')).toHaveLength(1);
		down = false;
		await app.checkBills();
		const r = (await a.get('books/es-1/bills')).body;
		expect(r.box.error).toBeUndefined();
		expect(r.list).toHaveLength(1);
	});
	it('файлът на чакаща сметка не се чисти, а след отказ се маха', async () => {
		const a = await manager();
		put();
		const [b] = (await a.post('books/es-1/sender', rule())).body.list;
		const path = join(dir, 'files', 'es-1', `${b.files[0].id}.pdf`);
		const old = new Date(Date.now() - 3 * 864e5);
		utimesSync(path, old, old);
		app.sweepFiles();
		expect(existsSync(path)).toBe(true);
		await a.post('books/es-1/bill', { id: b.id, ok: false });
		app.sweepFiles();
		expect(existsSync(path)).toBe(false);
	});
	it('без поща, грешен адрес и чужд човек', async () => {
		const a = await manager(false);
		expect((await a.post('books/es-1/sender', rule())).status).toBe(400);
		expect((await a.get('books/es-1/bills')).body).toEqual({ ready: false, admin: true, senders: [], list: [] });
		app.store.set('mail', { host: 'smtp.example.com', port: 465, user: 'vhod@example.com', pass: 'tajna', from: 'vhod@example.com', name: 'x' });
		for (const x of [{ email: 'не е адрес' }, { email: 'a@b.c" OR ALL' }, { category: 'няма' }, { scope: { level: 'entrance', id: 'чужд' } }, { host: 'лош адрес' }]) expect((await a.post('books/es-1/sender', rule(x))).status, JSON.stringify(x)).toBe(400);
		expect((await browser().get('books/es-1/bills')).status).toBe(401);
		// Друг домоуправител вижда сметките, но не избира чии писма се четат и не вижда адреса на кутията.
		await a.post('books/es-1/sender', rule());
		put();
		await app.checkBills();
		const token = (await a.post('books/es-1/members', { email: 'drug@example.com', name: 'Друг', role: 'manager' })).body.link.split('#')[1];
		const b = browser();
		expect((await b.post('join', { token, password: 'друга дълга 2' })).status).toBe(200);
		const seen = (await b.post('books/es-1/billcheck')).body;
		expect(seen.box).toBeUndefined();
		expect(seen.list).toHaveLength(1);
		expect((await b.post('books/es-1/sender', rule())).status).toBe(403);
	});
});

describe('писмото', () => {
	it('кирилица в заглавията', () => {
		expect(words('=?UTF-8?B?0KTQsNC=?= =?UTF-8?B?utGC0YPRgNCw?=')).toContain('Ф');
		expect(words('=?windows-1251?Q?=D4=E0=EA=F2=F3=F0=E0_=B9_5?=')).toBe('Фактура № 5');
		expect(words('Re: plain')).toBe('Re: plain');
	});
	it('вложени части, html, име на файл на кирилица и картинка в текста', () => {
		const raw = Buffer.from(
			['From: "Ток, ЕАД" <TOK@Example.com>', 'Subject: x', 'Content-Type: multipart/mixed;', ' boundary=AAA', '', '--AAA', 'Content-Type: multipart/alternative; boundary="AAA1"', '', '--AAA1', 'Content-Type: text/html; charset="windows-1251"', 'Content-Transfer-Encoding: quoted-printable', '', '<style>p{}</style><p>=CE=E1=F9=EE</p><td>5,00&nbsp;&euro;</td>=', '', '--AAA1--', '--AAA', 'Content-Type: image/png; name="logo.png"', 'Content-ID: <logo>', 'Content-Transfer-Encoding: base64', '', 'iVBORw0KGgo=', '--AAA', "Content-Type: application/pdf", "Content-Disposition: attachment;", " filename*0*=UTF-8''%D0%A4%D0%B0;", ' filename*1*=%D0%BA%D1%82.pdf', 'Content-Transfer-Encoding: base64', '', 'JVBERi0=', '--AAA--', ''].join('\r\n')
		);
		const l = readLetter(raw);
		expect(l).toMatchObject({ from: 'tok@example.com', fromName: 'Ток, ЕАД', proven: null });
		expect(l.text).toContain('Общо\n5,00 €');
		expect(l.files.map((f) => [f.name, f.type, f.inline, f.bytes.length])).toEqual([['logo.png', 'image/png', true, 8], ['Факт.pdf', 'application/pdf', false, 5]]);
	});
	it('подателят е потвърден само от своя домейн', () => {
		const of = (auth: string) => readLetter(compose({ auth })).proven;
		expect(of('dkim=pass header.i=@asansyori.example.com')).toBe(true);
		expect(of('dkim=pass header.d=example.com')).toBe(true);
		expect(of('dkim=pass header.d=izmamnik.example.net')).toBe(false);
		expect(of('dmarc=pass header.from=asansyori.example.com')).toBe(true);
		expect(of('spf=pass')).toBe(false);
	});
	it('счупени писма не спират нищо', () => {
		for (const s of ['', '\r\n\r\n', 'Content-Type: multipart/mixed\r\n\r\nx', 'Content-Type: multipart/mixed; boundary="("\r\n\r\n--(\r\n--(\r\n', 'Subject: =?x-няма?B?AAA?=\r\n\r\n', `Content-Type: multipart/mixed; boundary=a\r\n\r\n${'--a\r\nContent-Type: multipart/mixed; boundary=a\r\n\r\n'.repeat(50)}`]) expect(() => readLetter(Buffer.from(s))).not.toThrow();
		expect(fromHtml('a&#0;&#x10FFFFF;&unknown;<b>c')).toContain('c');
	});
});

describe('текстът в PDF', () => {
	it('фактура от офис програма', () => {
		expect(pdfText(PDF)).toContain('Сума за плащане 52,50 €\nКраен срок: 20.12.2026 г.');
	});
	it('шрифт с два байта на буква', () => expect(pdfText(pdf(['Сума за плащане: 12,30 €', 'втори ред']))).toBe('Сума за плащане: 12,30 €\nвтори ред'));
	it('заключен, счупен, чужд и празен файл връщат празно', () => {
		expect(pdfText(pdf(['тайна'], '9 0 obj << /Encrypt 8 0 R >> endobj\n'))).toBe('');
		expect(pdfText(Buffer.from('не е pdf'))).toBe('');
		expect(pdfText(Buffer.alloc(0))).toBe('');
		for (let i = 1; i < 12; i++) expect(typeof pdfText(PDF.subarray(0, (PDF.length * i) / 12))).toBe('string');
	});
	it('малък файл, който се разгъва в огромен, не изяжда паметта', () => {
		const z = deflateSync(Buffer.alloc(80_000_000, 32)).toString('latin1');
		expect(pdfText(Buffer.from(`%PDF-1.4\n1 0 obj << /Type /Page /Contents 2 0 R >> endobj\n2 0 obj << /Filter /FlateDecode /Length ${z.length} >>\nstream\n${z}\nendstream endobj`, 'latin1'))).toBe('');
	});
	it('една и съща част, повторена безброй пъти, спира бързо', () => {
		const at = performance.now();
		const again = '/X Do '.repeat(300);
		pdfText(Buffer.from(`%PDF-1.4\n1 0 obj << /Type /Page /Contents 2 0 R /Resources << /XObject << /X 2 0 R >> >> >> endobj\n2 0 obj << /Subtype /Form /Length ${again.length} >>\nstream\n${again}\nendstream endobj`, 'latin1'));
		expect(performance.now() - at).toBeLessThan(4000);
	});
	it('нарочно направен файл или писмо не спира сървъра за другите', () => {
		const time = (f: () => unknown) => {
			const at = performance.now();
			f();
			return performance.now() - at;
		};
		expect(time(() => pdfText(Buffer.from(`%PDF-1.4\n${'1 0 obj [[[[[[\n'.repeat(700_000)}`)))).toBeLessThan(2500);
		expect(time(() => pdfText(Buffer.from(`%PDF-1.4\n${'1 0 obj << /a (\n'.repeat(600_000)}`)))).toBeLessThan(2500);
		expect(time(() => fromHtml('<style '.repeat(500_000)))).toBeLessThan(1000);
		expect(time(() => fromHtml('<'.repeat(5_000_000)))).toBeLessThan(1000);
		expect(time(() => readLetter(Buffer.from(`From: ${'a'.repeat(3_000_000)}\r\n${'X: y\r\n'.repeat(300_000)}\r\nx`)))).toBeLessThan(1500);
	});
	it('кръгови връзки не въртят безкрайно', () => {
		expect(pdfText(Buffer.from('%PDF-1.4\n1 0 obj 1 0 R endobj\n2 0 obj << /Type /Page /Parent 2 0 R /Contents 1 0 R /Resources 1 0 R >> endobj', 'latin1'))).toBe('');
	});
});
