/**
 * Domovapp Server: същото ядро като в браузъра, но решава сървърът. Всяка промяна минава през check()
 * тук, приключеният месец се смята тук, а времето и човекът се записват от сървъра.
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createReadStream, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';
import { fileKey, MAX_FILE, usedFiles } from '../src/lib/core/files.ts';
import { unlock } from '../src/lib/core/fix.ts';
import { chargesForMonth, summarize } from '../src/lib/core/ledger.ts';
import { todayIso } from '../src/lib/core/months.ts';
import { unitLabels } from '../src/lib/core/names.ts';
import { todos, total } from '../src/lib/core/todos.ts';
import { apply, check, FORMAT_VERSION, replay, type Entry, type Op } from '../src/lib/core/ops.ts';
import type { Book, OwnerChange } from '../src/lib/core/types.ts';
import { attach, detach, extract, type People } from '../src/lib/store/people.ts';
import { checkPassword, hashPassword, Limiter, MIN_PASSWORD, otpSecret, otpStep, otpUri, setupCode } from './auth.ts';
import { newId, Store, type Role, type User } from './db.ts';
import { audit, badClosing } from '../src/lib/core/audit.ts';
import type { Outside } from './backup.ts';
import { bills } from './bills.ts';
import { FileOut, Files, TextOut } from './files.ts';
import { residents } from './residents.ts';
import { say } from './texts.ts';
import type { Updates } from './updates.ts';

export interface Options {
	data: string;
	/** Папката с готовото приложение (npm run build). */
	web?: string;
	version: string;
	/** Адресът отвън, напр. https://vhod.example.com. Нужен е зад прокси. */
	url?: string;
	/** Вярва на X-Forwarded-For за адреса на посетителя. */
	proxy?: boolean;
	/** Нови версии (RG-112). */
	updates?: (store: Store) => Updates;
}

class Fail extends Error {
	status: number;
	constructor(status: number, message: string) {
		super(message);
		this.status = status;
	}
}

const SESSION_DAYS = 30;
const RESIDENT_DAYS = 180;
/** Колко време иконата на iPhone чака първото си отваряне. */
const ICON_DAYS = 7;
const INVITE_DAYS = 14;
const COOKIE = 'dv';
const COLLS = new Set(['buildings', 'entrances', 'units', 'categories', 'expenses', 'payments', 'transfers', 'incomes', 'ownerChanges', 'movements', 'posts', 'polls', 'votes', 'rulings', 'docs', 'issues', 'assemblies', 'handovers']);
const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.pdf': 'application/pdf', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
/** Отварят се и с обикновена връзка, извън заявките на приложението. */
const OPEN = new Set(['file', 'asevent']);
const HEADERS = {
	'X-Content-Type-Options': 'nosniff',
	'Referrer-Policy': 'no-referrer',
	// Камерата е само за „Сканирай кода“ в самото приложение (RG-123). Другото не се ползва.
	'Permissions-Policy': 'camera=(self), microphone=(), geolocation=(), payment=(), usb=(), display-capture=()',
	'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
};

/** Колко се чете от непознат: вход, код, имена. */
const SMALL = 100_000;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const emailOf = (v: unknown) => {
	const e = str(v).toLowerCase();
	if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new Fail(400, say.badEmail);
	return e;
};
const passwordOf = (v: unknown) => {
	if (typeof v !== 'string' || v.length < MIN_PASSWORD || v.length > 200) throw new Fail(400, say.shortPassword(MIN_PASSWORD));
	return v;
};
const nameOf = (v: unknown) => {
	const n = str(v, 100);
	if (!n) throw new Fail(400, say.needName);
	return n;
};

/** Само познати операции с познати таблици. Останалото решава check(). */
function readOp(v: unknown): Op {
	const bad = () => new Fail(400, say.badRequest);
	if (!isObj(v)) throw bad();
	const id = (x: unknown) => typeof x === 'string' && x.length > 0 && x.length < 100;
	const month = (x: unknown) => typeof x === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(x);
	const ok =
		((v.t === 'init' || v.t === 'settings') && isObj(v.settings)) ||
		(v.t === 'put' && COLLS.has(v.c as string) && isObj(v.r) && id(v.r.id)) ||
		(v.t === 'del' && COLLS.has(v.c as string) && id(v.id)) ||
		(v.t === 'reverse' && id(v.id) && typeof v.reason === 'string') ||
		(v.t === 'reopen' && month(v.month) && typeof v.reason === 'string') ||
		(v.t === 'close' && month(v.month) && Array.isArray(v.charges));
	if (!ok) throw bad();
	return v as unknown as Op;
}

export function createApp(o: Options) {
	const store = new Store(o.data);
	const vault = new Files(o.data);
	const updates = o.updates?.(store);
	/** Кога някой последно е записал нещо: тогава сървърът не се спира сам. */
	let lastUse = Date.now();
	const byLogin = new Limiter(5, 15);
	const byIp = new Limiter(30, 15);
	const byTeamLog = new Limiter(3000, 60);
	const byFolkLog = new Limiter(120, 60);
	/** Книгите, изчислени от историята. Ключът е и по rev, за да не остарее. */
	const cache = new Map<string, { rev: number; book: Book; n: number }>();
	/** Ключове за втора защита, които още не са потвърдени с код. */
	const pendingOtp = new Map<string, string>();
	let code = '';

	// ── Файловете на приложението: известни са от началото, затова чужд път не може да се поиска. ──
	const files = new Map<string, string>();
	if (o.web) {
		const walk = (dir: string) => {
			for (const f of readdirSync(dir, { withFileTypes: true })) {
				const p = join(dir, f.name);
				if (f.isDirectory()) walk(p);
				else files.set(`/${relative(o.web!, p).split(sep).join('/')}`, p);
			}
		};
		walk(o.web);
	}

	function bookNow(id: string) {
		const row = store.book(id);
		if (!row) throw new Fail(404, say.bookGone);
		let c = cache.get(id);
		if (!c || c.rev !== row.rev) {
			const entries = store.entries(id);
			c = { rev: row.rev, book: replay(entries)!, n: entries.length };
			cache.set(id, c);
		}
		return { row, book: c.book, n: c.n };
	}

	interface Ctx {
		req: IncomingMessage;
		res: ServerResponse;
		user: User | null;
		key: string;
		ip: string;
		body: Record<string, unknown>;
		/** Качен файл. */
		raw: Buffer;
		query: URLSearchParams;
	}
	const need = (c: Ctx): User => {
		if (!c.user) throw new Fail(401, say.needLogin);
		return c.user;
	};
	const needAdmin = (c: Ctx): User => {
		const u = need(c);
		if (!u.admin) throw new Fail(403, say.forbidden);
		return u;
	};
	/** Ролята на човека в книгата. Без достъп отговорът е същият като за книга, която я няма. */
	function access(c: Ctx, book: string, write = false): { user: User; role: Role } {
		const user = need(c);
		const role = store.role(book, user.id) ?? (user.admin ? 'manager' : undefined);
		if (!role || !store.book(book)) throw new Fail(404, say.bookGone);
		if (write && role !== 'manager') throw new Fail(403, say.readOnly);
		return { user, role };
	}
	const note = (c: Ctx, kind: string, text: string, book?: string, admin = false, user = c.user) => store.log(kind, text, { user: user?.id, book, ip: c.ip, admin });

	const secure = (req: IncomingMessage) => (o.url ? o.url.startsWith('https:') : !!o.proxy && req.headers['x-forwarded-proto'] === 'https');
	const cookie = (c: Ctx, value: string, days: number) => c.res.setHeader('Set-Cookie', `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${days * 86400}${secure(c.req) ? '; Secure' : ''}`);
	/** Съседите влизат рядко и виждат само своето, затова при тях входът се помни по-дълго. */
	const days = (u: User) => (u.admin || store.seesAny(u.id) ? SESSION_DAYS : RESIDENT_DAYS);
	function enter(c: Ctx, user: User, dev?: string) {
		cookie(c, store.addSession(user.id, days(user), String(c.req.headers['user-agent'] ?? ''), dev), days(user));
		return me(user);
	}
	const me = (u: User) => {
		const manages = !!u.admin || store.managesAny(u.id);
		// Адресът отвън е за бележките и кода на екрана: знае го само който управлява.
		return { user: { id: u.id, name: u.name, email: u.email, admin: !!u.admin, manages, second: !!u.otp, resident: store.residentOf(u.id).length > 0 }, ...(manages ? { url: o.url ?? null } : {}) };
	};

	/**
	 * Втората защита (RG-66). false — човекът трябва първо да напише кода; грешен код се брои като грешна парола.
	 */
	function second(c: Ctx, u: User): boolean {
		if (!u.otp) return true;
		const code = str(c.body.otp, 40).toUpperCase().replace(/[^A-Z0-9]/g, '');
		if (!code) return false;
		const email = u.email ?? '';
		if (byLogin.wait(email)) throw new Fail(429, say.wait(byLogin.wait(email)));
		const step = otpStep(u.otp, code, u.otp_step);
		if (step && store.usedStep(u.id, step)) return true;
		if (code.length === 8 && store.useCode(u.id, code)) {
			note(c, 'role', say.log.otpSpare, undefined, false, u);
			return true;
		}
		byLogin.fail(email);
		byIp.fail(c.ip);
		note(c, 'refused', say.log.otpFailed(email), undefined, false, u);
		throw new Fail(403, say.wrongOtp);
	}
	async function samePassword(c: Ctx, u: User, field = 'password') {
		const email = u.email ?? '';
		if (byLogin.wait(email)) throw new Fail(429, say.wait(byLogin.wait(email)));
		if (await checkPassword(String(c.body[field] ?? '').slice(0, 200), u.pass)) return;
		byLogin.fail(email);
		throw new Fail(403, say.wrongLogin);
	}

	const link = (key: string) => `/login#${key}`;
	/** Започнато предаване на управлението (RG-100): кой, на кого и какво става с досегашния. */
	interface Passing {
		id: string;
		from: string;
		to: string;
		/** До кога досегашният остава заместник. */
		stay: string | null;
		admin: boolean;
		/** Новият е получил достъп с това предаване: при отказ достъпът му спира. */
		added: boolean;
	}
	const passing = (book: string) => store.setting<Passing | null>(`handover|${book}`) ?? null;
	const passView = (book: string, user: User) => {
		const p = passing(book);
		return p ? { id: p.id, me: p.to === user.id ? 'to' : p.from === user.id ? 'from' : null, from: store.user(p.from)?.name ?? '', to: store.user(p.to)?.name ?? '', stay: p.stay, admin: p.admin } : null;
	};
	const members = (id: string) => store.members(id).map((m) => ({ ...m, pending: !!m.pending, second: !!m.second }));

	/** Проверява историята от архив или внасяне: чете се цялата и книгата се смята. */
	function readHistory(v: unknown, people: unknown) {
		if (!Array.isArray(v) || !v.length || v.length > 500_000) throw new Fail(400, say.badBook);
		const list = v.map((e, i): Entry => {
			if (!isObj(e)) throw new Fail(400, say.badBook);
			const at = str(e.at, 40);
			return { n: i + 1, at: Number.isNaN(Date.parse(at)) ? new Date().toISOString() : at, text: str(e.text, 2000), ...(e.by === 'admin' ? { by: 'admin' as const } : {}), op: readOp(e.op) };
		});
		const out = isObj(people) ? { entries: list, people: people as People } : extract(list);
		try {
			let book: Book | null = null;
			for (const { op } of out.entries) {
				if (badClosing(book, op)) throw new Error();
				book = apply(book, op);
			}
			if (!book?.settings.name) throw new Error();
			summarize(attach(book, out.people)!);
			return { ...out, name: book.settings.name };
		} catch {
			throw new Fail(400, say.badBook);
		}
	}

	/** Записва операции от името на съсед: проверени са вече, а версията на книгата расте. */
	function append(id: string, user: User, asked: Array<{ op: Op; text: string }>) {
		const { row, book: start, n } = bookNow(id);
		const { items, people } = detach(asked, JSON.parse(row.people));
		const at = new Date().toISOString();
		const book = items.reduce((b, x) => apply(b, x.op), start);
		store.tx(() => {
			store.addEntries(id, items.map((x, i) => ({ n: n + i + 1, at, text: x.text, op: x.op })), user.id);
			store.touch(id, row.name, people, at);
		});
		cache.set(id, { rev: row.rev + 1, book, n: n + items.length });
	}
	const social = residents({ store, vault, url: o.url, fail: (s, m) => new Fail(s, m), need: (c) => need(c as Ctx), needAdmin: (c) => needAdmin(c as Ctx), access: (c, b, w) => access(c as Ctx, b, w), bookNow, append, enter: (c, u, d) => enter(c as Ctx, u, d), me, second: (c, u) => second(c as Ctx, u), note: (c, ...a) => note(c as Ctx, ...a), members: (id) => members(id) });

	const invoices = bills(social.kit, social.billsWait);

	type Handler = (c: Ctx, id: string, sub: string) => unknown | Promise<unknown>;
	const routes: Record<string, Handler> = {
		// Общото приложение пита оттук дали адресът е на сграда (RG-107). Друго не се отваря за чужди страници.
		'GET health': (c) => {
			c.res.setHeader('Access-Control-Allow-Origin', '*');
			return { ok: true, version: o.version };
		},

		// ── Вход ──
		'GET session': (c) => {
			if (!store.hasUsers()) return { setup: true };
			const v = c.user ? me(c.user) : null;
			return { ...v, mail: social.mailWorks() };
		},
		/**
		 * Манифестът за иконата на iPhone (RG-127). Safari и иконата не делят входа, затова адресът на иконата носи еднократен запис.
		 * Стои след #: не стига до сървър, лог или друг сайт. Дава се само на влязъл съсед; на другите — обикновеният манифест.
		 */
		'GET manifest': (c) => {
			const file = files.get('/manifest.webmanifest');
			if (!file) throw new Fail(404, say.notFound);
			const m = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown> & { icons: Array<{ src: string }> };
			const at = (l: Array<{ src: string }>) => l.map((x) => ({ ...x, src: `/${x.src}` }));
			const u = c.user;
			const mine = u && !u.admin && !store.managesAny(u.id) && store.residentOf(u.id).length > 0;
			const { screenshots: _, ...rest } = m;
			return new TextOut('application/manifest+json', JSON.stringify({ ...rest, icons: at(m.icons), scope: '/', start_url: mine ? `/login#i-${store.addIcon(u.id, c.key, ICON_DAYS)}` : '/start' }));
		},
		'POST setup': async (c) => {
			if (store.hasUsers()) throw new Fail(409, say.alreadySetUp);
			const wait = byIp.wait(c.ip);
			if (wait) throw new Fail(429, say.wait(wait));
			if (!code || str(c.body.code).toUpperCase().replace(/[^A-Z0-9]/g, '') !== code.replace(/-/g, '')) {
				byIp.fail(c.ip);
				throw new Fail(403, say.wrongCode);
			}
			const email = emailOf(c.body.email);
			const name = nameOf(c.body.name);
			const pass = await hashPassword(passwordOf(c.body.password));
			if (store.hasUsers()) throw new Fail(409, say.alreadySetUp);
			const user = store.addUser(email, name, pass, true);
			code = '';
			note(c, 'app', say.log.setup(email), undefined, true, user);
			return enter(c, user);
		},
		'POST login': async (c) => {
			const email = str(c.body.email).toLowerCase();
			const wait = Math.max(byLogin.wait(email), byIp.wait(c.ip));
			if (wait) {
				note(c, 'refused', say.log.blocked(email));
				throw new Fail(429, say.wait(wait));
			}
			const user = store.userByEmail(email);
			if (!(await checkPassword(typeof c.body.password === 'string' ? c.body.password.slice(0, 200) : '', user?.pass))) {
				byLogin.fail(email);
				byIp.fail(c.ip);
				note(c, 'refused', say.log.failed(email));
				throw new Fail(401, say.wrongLogin);
			}
			if (!second(c, user!)) return { second: true };
			byLogin.clear(email);
			note(c, 'role', say.log.login, undefined, false, user!);
			return enter(c, user!);
		},
		'POST logout': (c) => {
			if (c.user) note(c, 'role', say.log.logout);
			store.endSession(c.key);
			cookie(c, '', 0);
			return {};
		},
		/** Кой е поканен — преди да си избере парола. */
		'POST invited': (c) => {
			const u = store.token(str(c.body.token));
			if (!u) throw new Fail(410, say.badLink);
			return { name: u.name, email: u.email };
		},
		'POST join': async (c) => {
			const key = str(c.body.token);
			const u = store.token(key);
			if (!u) throw new Fail(410, say.badLink);
			const pass = await hashPassword(passwordOf(c.body.password));
			if (!store.token(key)) throw new Fail(410, say.badLink);
			// Връзката за нова парола не заобикаля втората защита.
			if (!second(c, u)) return { second: true };
			store.tx(() => {
				store.useToken(key);
				store.setPassword(u.id, pass);
				if (str(c.body.name)) store.rename(u.id, nameOf(c.body.name));
				store.endSessions(u.id);
			});
			byLogin.clear(u.email ?? '');
			note(c, 'role', say.log.joined, undefined, false, u);
			return enter(c, store.user(u.id)!);
		},
		'POST password': async (c) => {
			const u = need(c);
			await samePassword(c, u, 'old');
			const pass = await hashPassword(passwordOf(c.body.password));
			store.setPassword(u.id, pass);
			// Другите устройства излизат; това остава.
			store.endSessions(u.id);
			note(c, 'role', say.log.password);
			return enter(c, store.user(u.id)!);
		},

		/** Втора защита: start дава ключ, on го потвърждава с код, off я маха. */
		'POST otp/:id': async (c, step) => {
			const u = need(c);
			if (step === 'start') {
				await samePassword(c, u);
				const key = otpSecret();
				pendingOtp.set(u.id, key);
				return { key, uri: otpUri(key, u.email ?? u.name) };
			}
			if (step === 'on') {
				const key = pendingOtp.get(u.id);
				if (!key) throw new Fail(409, say.otpFirst);
				const at = otpStep(key, str(c.body.otp, 40).replace(/\D/g, ''));
				if (!at) throw new Fail(403, say.wrongOtp);
				const codes = Array.from({ length: 8 }, () => setupCode(8));
				store.tx(() => {
					store.setOtp(u.id, key, codes.map((x) => x.replace('-', '')));
					store.usedStep(u.id, at);
					store.endSessions(u.id);
				});
				pendingOtp.delete(u.id);
				byLogin.clear(u.email ?? '');
				note(c, 'role', say.log.otpOn);
				return { ...enter(c, store.user(u.id)!), codes };
			}
			if (step === 'off') {
				await samePassword(c, u);
				if (!second(c, u)) throw new Fail(403, say.wrongOtp);
				store.setOtp(u.id, null);
				note(c, 'role', say.log.otpOff);
				return me(store.user(u.id)!);
			}
			throw new Fail(404, say.notFound);
		},

		// ── Книги ──
		'GET books': (c) => {
			const u = need(c);
			// Колко неща чакат във всяка сграда (RG-162). Контрольорът само гледа и не го чака нищо.
			const waits = (id: string, role: string) => {
				if (role === 'auditor') return 0;
				try {
					return total(todos(bookNow(id).book, todayIso(), { asks: social.waiting(id).length, bills: store.bills(id).length, handover: passView(id, u)?.me === 'to' }));
				} catch {
					return 0;
				}
			};
			return store.books(u).map((b) => ({ ...b, role: b.role ?? 'manager', waits: waits(b.id, b.role ?? 'manager') }));
		},
		'POST books': (c) => {
			const u = need(c);
			if (!u.admin && !store.managesAny(u.id)) throw new Fail(403, say.forbidden);
			const h = readHistory(c.body.entries, c.body.people);
			const id = /^[\w-]{3,60}$/.test(str(c.body.id)) ? str(c.body.id) : newId('es');
			const old = store.book(id);
			if (old) {
				access(c, id, true);
				if (c.body.replace !== true) throw new Fail(409, say.exists);
				const dir = join(o.data, 'backups');
				mkdirSync(dir, { recursive: true });
				writeFileSync(join(dir, `${id}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`), JSON.stringify(archiveOf(id)), { mode: 0o600 });
			} else if (store.taken(id)) store.retire(id);
			store.tx(() => {
				const team = old ? store.members(id).filter((m) => !m.until) : [];
				// Съседите остават свързани с имотите си, ако ги има и в новата книга.
				const units = new Set(replay(h.entries)!.units.map((x) => x.id));
				const people = old ? store.residents(id).filter((r) => units.has(r.unit)) : [];
				if (old) store.retire(id);
				store.addBook(id, h.name, h.people);
				store.addEntries(id, h.entries, null);
				for (const m of team) store.addMember(id, m.user, m.role, m.expires);
				for (const r of people) store.addResident(id, r.unit, r.user, r.kind);
				if (!team.some((m) => m.user === u.id)) store.addMember(id, u.id, 'manager');
			});
			cache.delete(id);
			note(c, 'book', old ? say.log.replaced(h.name) : say.log.created(h.name, h.entries.length), id);
			// Екранът ги е показал, преди да се отвори; тук остават и ако някой го е прескочил.
			const odd = audit(h.entries);
			if (odd.length) note(c, 'book', say.log.odd(odd.join(' | ').slice(0, 1500)), id);
			return { id };
		},
		'GET books/:id': (c, id) => {
			const { role, user } = access(c, id);
			const row = store.book(id)!;
			note(c, 'book', say.log.opened(row.name), id);
			return { id, name: row.name, rev: row.rev, updatedAt: row.updated, people: JSON.parse(row.people), entries: store.entries(id), role, passing: passView(id, user) };
		},
		/** Колко неща чакат домоуправителя: за значките в менюто (RG-162). */
		'GET books/:id/waiting': (c, id) => {
			access(c, id);
			return { asks: social.waiting(id).length, bills: store.bills(id).length };
		},
		/** Опити за вход в моя профил от място, от което аз не съм влизал (RG-163). */
		'GET alerts': (c) => {
			const u = need(c);
			if (!u.email || !u.pass) return { tries: 0, code: 0, last: null };
			return store.strangers(u.id, [say.log.failed(u.email), say.log.blocked(u.email)], say.log.otpFailed(u.email), [say.log.password, say.log.joined], new Date(Date.now() - 30 * 864e5).toISOString());
		},
		'GET books/:id/rev': (c, id) => {
			access(c, id);
			return { rev: store.book(id)!.rev };
		},
		'POST books/:id/ops': (c, id) => {
			const { user } = access(c, id, true);
			const admin = c.body.admin === true && !!user.admin;
			const { row, book: start, n } = bookNow(id);
			// Пропуснатото му се връща заедно с неговото.
			const missed = c.body.rev !== row.rev && Number.isInteger(c.body.n) ? store.entries(id, Number(c.body.n)) : [];
			if (!Array.isArray(c.body.items) || !c.body.items.length || c.body.items.length > 5000) throw new Fail(400, say.badRequest);
			const touches = new Set(c.body.items.map((x) => (isObj(x) && isObj(x.op) ? String(isObj(x.op.r) ? x.op.r.id : x.op.id) : '')));
			// Гласовете и новите сигнали на съседите не пречат, освен ако записът е по същия сигнал.
			const harmless = (e: Entry) => e.op.t === 'put' && (e.op.c === 'votes' || (e.op.c === 'issues' && !touches.has(e.op.r.id)));
			if (c.body.rev !== row.rev && !(missed.length && missed.every(harmless))) throw new Fail(409, say.conflict);
			const at = new Date().toISOString();
			const today = todayIso();
			const asked = c.body.items.map((x: unknown) => ({ op: readOp(isObj(x) ? x.op : null), text: str(isObj(x) ? x.text : '', 2000) }));
			const { items, people } = detach(asked, JSON.parse(row.people));

			let book = start;
			const plan: typeof items = [];
			for (const { op, text } of items) {
				if (op.t === 'init') throw new Fail(400, say.badRequest);
				// Времето и дяловете ги дава сървърът, а не браузърът.
				if (op.t === 'close') plan.push({ op: { ...op, at, charges: chargesForMonth(plan.length ? plan.reduce((b, x) => apply(b, x.op), book) : book, op.month) }, text });
				else plan.push({ op: op.t === 'reverse' || op.t === 'reopen' ? { ...op, at } : op, text });
			}
			const added: Entry[] = [];
			for (const { op, text } of admin ? unlock(book, plan, at, today) : plan) {
				const err = check(book, op, today);
				if (err) {
					note(c, 'refused', say.log.refused(text, err), id, admin);
					return { error: err };
				}
				book = apply(book, op);
				added.push({ n: n + added.length + 1, at, text, ...(admin ? { by: 'admin' as const } : {}), op });
			}
			store.tx(() => {
				store.addEntries(id, added, user.id);
				store.touch(id, book.settings.name, people, at);
				// Продаден имот: старият собственик не бива да вижда сметката на новия (RG-77).
				for (const { op } of added)
					if (op.t === 'put' && op.c === 'ownerChanges' && !start.ownerChanges.some((o) => o.id === op.r.id)) {
						const unit = (op.r as OwnerChange).unitId;
						if (store.freeUnit(id, unit)) note(c, 'role', say.log.sold(unitLabels(book, [unit])), id, admin);
					} else if (op.t === 'del' && op.c === 'units' && store.freeUnit(id, op.id)) note(c, 'role', say.log.unitGone(unitLabels(start, [op.id])), id, admin);
			});
			cache.set(id, { rev: row.rev + 1, book, n: n + added.length });
			social.announce(id, start, book, added.map((e) => e.op));
			// Файл, който вече не е към нищо, се трие наистина.
			const still = usedFiles(book);
			vault.drop(id, [...usedFiles(start).keys()].filter((k) => !still.has(k)));
			return { rev: row.rev + 1, name: book.settings.name, updatedAt: at, people, added: [...missed, ...added.map((e) => ({ ...e, who: user.name }))] };
		},
		/** Файловете: качват се преди записа, който ги ползва; ненужните се махат през нощта. */
		'POST books/:id/files': (c, id) => {
			access(c, id, true);
			const ref = vault.put(id, c.raw, str(c.query.get('ext'), 5));
			if (!ref) throw new Fail(415, say.badFile);
			return ref;
		},
		'GET books/:id/files': (c, id) => {
			access(c, id);
			return vault.list(id);
		},
		'GET books/:id/file': (c, id) => {
			access(c, id);
			const key = str(c.query.get('f'));
			const path = vault.path(id, key);
			if (!path) throw new Fail(404, say.noFile);
			return new FileOut(path, key.split('.')[1], str(c.query.get('n'), 120) || key);
		},
		'DELETE books/:id': (c, id) => {
			needAdmin(c);
			const row = store.book(id);
			if (!row) throw new Fail(404, say.bookGone);
			store.remove(id);
			cache.delete(id);
			note(c, 'book', say.log.deleted(row.name), id, true);
			return {};
		},

		// ── Нова версия (RG-112…RG-114): вижда я който управлява, а я пуска Администраторът ──
		'GET update': (c) => {
			const u = need(c);
			if (!updates || !(u.admin || store.managesAny(u.id))) throw new Fail(404, say.notFound);
			return { ...updates.view(), admins: u.admin ? [] : store.adminNames() };
		},
		'POST update': async (c) => {
			needAdmin(c);
			if (!updates) throw new Fail(404, say.notFound);
			const err = updates.begin();
			if (err) throw new Fail(409, err);
			const v = updates.view();
			if (v.next) note(c, 'app', say.log.update(v.next.version, false), undefined, true);
			return v;
		},
		'POST update/:id': async (c, id) => {
			// Отворено приложение: пита за нова версия и за управителя, който не може да я сложи (RG-167).
			if (id === 'open') {
				const u = need(c);
				if (!updates || !(u.admin || store.managesAny(u.id))) throw new Fail(404, say.notFound);
				await updates.ask();
				return { ...updates.view(), admins: u.admin ? [] : store.adminNames() };
			}
			needAdmin(c);
			if (!updates) throw new Fail(404, say.notFound);
			if (id === 'check') await updates.ask();
			else if (id === 'auto') {
				updates.setAuto(c.body.on === true);
				note(c, 'app', say.log.updateAuto(c.body.on === true), undefined, true);
			} else throw new Fail(404, say.notFound);
			return updates.view();
		},

		// ── Достъп ──
		'GET books/:id/members': (c, id) => {
			access(c, id);
			return members(id);
		},
		'POST books/:id/members': (c, id) => {
			access(c, id, true);
			const role: Role = c.body.role === 'auditor' ? 'auditor' : 'manager';
			const email = emailOf(c.body.email);
			const expires = str(c.body.until, 10) || null;
			if (expires && (!/^\d{4}-\d\d-\d\d$/.test(expires) || expires < todayIso())) throw new Fail(400, say.badUntil);
			let u = store.userByEmail(email);
			if (u && store.role(id, u.id)) throw new Fail(409, say.already);
			u ??= store.addUser(email, nameOf(c.body.name), null);
			store.addMember(id, u.id, role, expires);
			// Досега е влизал като съсед, само с бележка: правата започват, след като си избере парола.
			if (!u.pass) store.endSessions(u.id);
			note(c, 'role', say.log.member(email, say.role[role], expires?.split('-').reverse().join('.')), id);
			return { members: members(id), link: u.pass ? null : link(store.addToken(u.id, INVITE_DAYS)) };
		},
		/** Нова връзка за покана, която още не е приета. */
		'POST books/:id/invite': (c, id) => {
			access(c, id, true);
			const m = store.members(id).find((x) => x.id === c.body.member && !x.until);
			if (!m || !m.pending) throw new Fail(404, say.notFound);
			return { link: link(store.addToken(m.user, INVITE_DAYS)) };
		},
		'POST books/:id/unmember': (c, id) => {
			access(c, id, true);
			const active = store.members(id).filter((x) => !x.until);
			const m = active.find((x) => x.id === c.body.member);
			if (!m) throw new Fail(404, say.notFound);
			const p = passing(id);
			if (p && (p.to === m.user || p.from === m.user)) throw new Fail(409, say.handing);
			// Заместник със срок не стига: след срока книгата би останала без човек.
			if (m.role === 'manager' && !m.expires && active.filter((x) => x.role === 'manager' && !x.expires).length === 1) throw new Fail(409, say.lastManager);
			store.endMember(m.id);
			note(c, 'role', say.log.unmember(m.email ?? m.name), id);
			return { members: members(id) };
		},

		// ── Предаване на управлението (RG-99…RG-101) ──
		'POST books/:id/handover': (c, id) => {
			const { user } = access(c, id, true);
			if (passing(id)) throw new Fail(409, say.handing);
			const email = emailOf(c.body.email);
			const name = nameOf(c.body.name);
			if (email === user.email) throw new Fail(400, say.selfHand);
			const stay = str(c.body.stay, 10) || null;
			if (stay && (!/^\d{4}-\d\d-\d\d$/.test(stay) || stay < todayIso())) throw new Fail(400, say.badUntil);
			const op = readOp({ t: 'put', c: 'handovers', r: c.body.record });
			const { book, row } = bookNow(id);
			const err = check(book, op, todayIso());
			if (err) return { error: err };
			const u = store.userByEmail(email) ?? store.addUser(email, name, null);
			const was = store.members(id).find((m) => m.user === u.id && !m.until && (!m.expires || m.expires >= todayIso()));
			append(id, user, [{ op, text: say.hand.start }]);
			store.tx(() => {
				if (was?.role === 'auditor') store.endMember(was.id);
				if (was?.role !== 'manager') store.addMember(id, u.id, 'manager');
				if (!u.pass) store.endSessions(u.id);
				store.set(`handover|${id}`, { id: String(isObj(c.body.record) ? c.body.record.id : ''), from: user.id, to: u.id, stay, admin: !!user.admin && c.body.admin === true, added: !was } satisfies Passing);
			});
			note(c, 'role', say.log.hand(email), id);
			const key = u.pass ? null : link(store.addToken(u.id, INVITE_DAYS));
			return { link: key, mailed: social.write(email, row.name, say.letter.hand(row.name, user.name), key ?? '/login') };
		},
		/** Приема го само новият, от своя профил. Чак тогава достъпът на досегашния спира. */
		'POST books/:id/accept': (c, id) => {
			const u = need(c);
			const p = passing(id);
			if (!p || p.to !== u.id) throw new Fail(404, say.notFound);
			const { book, row } = bookNow(id);
			const h = attach(book, JSON.parse(row.people) as People)!.handovers.find((x) => x.id === p.id);
			if (h) append(id, u, [{ op: { t: 'put', c: 'handovers', r: { ...h, accepted: todayIso() } }, text: say.hand.done }]);
			store.tx(() => {
				for (const m of store.members(id)) {
					if (m.until || m.role !== 'manager') continue;
					if (m.user === p.to) store.setExpires(m.id, null);
					if (m.user !== p.from) continue;
					if (p.stay) store.setExpires(m.id, p.stay);
					else store.endMember(m.id);
				}
				if (p.admin) {
					store.setAdmin(p.to, true);
					store.setAdmin(p.from, false);
				}
				store.set(`handover|${id}`, null);
			});
			note(c, 'role', say.log.handDone(u.email ?? u.name, p.admin), id);
			social.newManager(id, u.name);
			return me(store.user(u.id)!);
		},
		'POST books/:id/nohandover': (c, id) => {
			const u = need(c);
			const p = passing(id);
			if (!p || (p.to !== u.id && p.from !== u.id && !u.admin)) throw new Fail(404, say.notFound);
			if (bookNow(id).book.handovers.some((x) => x.id === p.id)) append(id, u, [{ op: { t: 'del', c: 'handovers', id: p.id }, text: say.hand.off }]);
			store.tx(() => {
				if (p.added) for (const m of store.members(id)) if (m.user === p.to && !m.until) store.endMember(m.id);
				store.set(`handover|${id}`, null);
			});
			note(c, 'role', say.log.handOff, id);
			return {};
		},

		// ── Лог ──
		'GET books/:id/log': (c, id) => {
			needAdmin(c);
			return store.readLog(id);
		},
		'POST log': (c) => {
			const u = need(c);
			const kind = str(c.body.kind, 20);
			const book = str(c.body.book, 100);
			// Съсед записва само отворени страници и грешки: не може да напълни лога или да пише в него като домоуправител.
			const team = !!u.admin || store.seesAny(u.id);
			const slow = team ? byTeamLog : byFolkLog;
			if (slow.wait(u.id)) return {};
			slow.fail(u.id);
			if ((team ? ['page', 'app', 'file', 'archive', 'role', 'error'] : ['page', 'app', 'file', 'error']).includes(kind)) note(c, kind, str(c.body.text, team ? 2000 : 500), book && store.role(book, u.id) ? book : undefined, c.body.admin === true && !!u.admin);
			return {};
		},
		/** Второто място за архива не отговаря: Администраторът го вижда на таблото, а не само в лога. */
		'GET backup': (c) => {
			needAdmin(c);
			return store.setting<Outside>('backup') ?? {};
		},
		'DELETE log': (c) => {
			needAdmin(c);
			store.clearLog();
			note(c, 'role', say.log.cleared, undefined, true);
			return {};
		},
		...(social.routes as Record<string, Handler>),
		...(invoices.routes as Record<string, Handler>)
	};

	/** Същият файл като „Изтегли архив“ в приложението. */
	function archiveOf(id: string) {
		const row = store.book(id)!;
		return { format: 'domovapp', version: FORMAT_VERSION, exportedAt: new Date().toISOString(), book: { id, name: row.name, entries: store.entries(id).map(({ who: _, ...e }) => e), people: JSON.parse(row.people) } };
	}

	/** Чужда страница не може да прати тези видове съдържание без разрешение, което не даваме. */
	async function readRaw(req: IncomingMessage, max: number, type: string): Promise<Buffer> {
		if ((req.headers['content-type'] ?? '').split(';')[0].trim() !== type) throw new Fail(415, say.badRequest);
		if (Number(req.headers['content-length'] ?? 0) > max) throw new Fail(413, say.tooBig);
		const parts: Buffer[] = [];
		let size = 0;
		for await (const p of req as AsyncIterable<Buffer>) {
			size += p.length;
			if (size > max) throw new Fail(413, say.tooBig);
			parts.push(p);
		}
		return Buffer.concat(parts);
	}
	async function readBody(req: IncomingMessage, max: number): Promise<Record<string, unknown>> {
		const raw = await readRaw(req, max, 'application/json');
		try {
			const v: unknown = JSON.parse(raw.toString('utf8') || '{}');
			if (isObj(v)) return v;
		} catch {
			// пада към грешката отдолу
		}
		throw new Fail(400, say.badRequest);
	}

	function sameOrigin(req: IncomingMessage): boolean {
		const origin = req.headers.origin;
		if (!origin) return true;
		try {
			const host = new URL(origin).host;
			return host === req.headers.host || (!!o.url && host === new URL(o.url).host);
		} catch {
			return false;
		}
	}

	function serveFile(req: IncomingMessage, res: ServerResponse, path: string) {
		const clean = path.length > 1 ? path.replace(/\/$/, '') : path;
		const hit = files.get(clean === '/' ? '/index.html' : clean) ?? files.get(`${clean}.html`);
		const file = hit ?? files.get('/404.html');
		if (!file) return void res.writeHead(404, HEADERS).end();
		const info = statSync(file);
		const tag = `"${info.size.toString(36)}-${info.mtimeMs.toString(36)}"`;
		const cache = clean.includes('/immutable/') ? 'public, max-age=31536000, immutable' : 'no-cache';
		if (hit && req.headers['if-none-match'] === tag) return void res.writeHead(304, { ETag: tag, 'Cache-Control': cache }).end();
		res.writeHead(hit ? 200 : 404, { ...HEADERS, 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream', 'Content-Length': info.size, ETag: tag, 'Cache-Control': cache });
		res.end(req.method === 'HEAD' ? undefined : readFileSync(file));
	}

	function sendFile(res: ServerResponse, f: FileOut) {
		const info = statSync(f.path);
		// В PDF и снимки няма код на страница, а останалото само се сваля.
		const { 'Content-Security-Policy': _, ...rest } = HEADERS;
		res.writeHead(200, {
			...rest,
			'Content-Type': f.type,
			'Content-Length': info.size,
			'Content-Disposition': `${f.inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name).replace(/['()*]/g, (x) => `%${x.charCodeAt(0).toString(16)}`)}`,
			// При PDF строга политика спира четеца на браузъра.
			'Content-Security-Policy': f.type === 'application/pdf' ? "frame-ancestors 'none'" : "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; frame-ancestors 'none'",
			'Cache-Control': 'private, max-age=3600'
		});
		createReadStream(f.path).on('error', () => res.destroy()).pipe(res);
	}

	const server = createServer(async (req, res) => {
		const send = (status: number, v: unknown) => {
			if (res.headersSent) return void res.end();
			res.writeHead(status, { ...HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Domovapp': o.version }).end(JSON.stringify(v));
		};
		let c: Ctx | undefined;
		try {
			let path: string;
			let query: URLSearchParams;
			try {
				const url = new URL(req.url ?? '/', 'http://x');
				path = decodeURIComponent(url.pathname);
				query = url.searchParams;
			} catch {
				throw new Fail(400, say.badRequest);
			}
			if (!path.startsWith('/api/')) {
				if (req.method !== 'GET' && req.method !== 'HEAD') return void res.writeHead(405, HEADERS).end();
				return serveFile(req, res, path);
			}
			const [a, id = '', sub = ''] = path.slice(5).split('/');
			const run = routes[`${req.method} ${a}${id ? '/:id' : ''}${sub ? `/${sub}` : ''}`];
			if (!run) throw new Fail(404, say.notFound);
			if (req.method !== 'GET' && !sameOrigin(req)) throw new Fail(403, say.forbidden);
			// Телефон със старо приложение не може да прочете книга в по-нов формат и би показал грешни суми (RG-115).
			// Файл и събитие за календара се отварят и с обикновена връзка, без този ред в заявката, и нямат суми.
			if (a === 'books' && !(req.method === 'GET' && OPEN.has(sub)) && Number(req.headers['x-domovapp-format'] || 11) < FORMAT_VERSION) throw new Fail(426, say.old);
			if (req.method !== 'GET' && a !== 'log' && !(a === 'update' && id === 'open')) lastUse = Date.now();
			const key = /(?:^|;\s*)dv=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1] ?? '';
			const s = key ? store.session(key) : undefined;
			const ip = (o.proxy && String(req.headers['x-forwarded-for'] ?? '').split(',').at(-1)?.trim()) || req.socket.remoteAddress || '';
			c = { req, res, key, ip, user: s ?? null, body: {}, raw: Buffer.alloc(0), query };
			// Който ползва приложението, не излиза сам след месец.
			if (s && s.expires - Date.now() < (days(s) - 1) * 864e5) {
				store.extend(key, days(s));
				cookie(c, key, days(s));
			}
			if (req.method === 'POST' && sub === 'files') {
				// Без профил не се приема нищо голямо.
				need(c);
				// И правото, и броят за деня се проверяват, преди файлът да е в паметта.
				if (a === 'books') access(c, id, true);
				else social.beforePhoto(c, id);
				c.raw = await readRaw(req, a === 'books' ? MAX_FILE : social.MAX_PHOTO, 'application/octet-stream');
			} else if (req.method === 'POST') {
				// Цяла книга праща само който управлява. От непознат и от съсед се чете малко.
				const team = !!c.user && (!!c.user.admin || store.managesAny(c.user.id));
				if (!team && Number(req.headers['content-length'] ?? 0) > SMALL) need(c);
				c.body = await readBody(req, !team ? SMALL : a === 'books' && !id ? 60_000_000 : 3_000_000);
			}
			const out = await run(c, id, sub);
			if (out instanceof FileOut) sendFile(res, out);
			else if (out instanceof TextOut) res.writeHead(200, { ...HEADERS, 'Content-Type': `${out.type}; charset=utf-8`, 'Cache-Control': 'no-store', ...(out.name ? { 'Content-Disposition': `inline; filename="${out.name}"` } : {}) }).end(out.body);
			else send(200, out);
		} catch (e) {
			if (e instanceof Fail) return send(e.status, { error: e.message });
			console.error(e);
			try {
				store.log('error', `${req.method} ${(req.url ?? '').split('?')[0]}: ${(e as Error).stack ?? e}`, { user: c?.user?.id, ip: c?.ip });
			} catch {
				// Базата не пише; грешката е на екрана на сървъра.
			}
			send(500, { error: say.broken });
		}
	});

	return {
		server,
		store,
		/** Код за първото влизане, докато няма хора. */
		firstCode: () => (store.hasUsers() ? '' : (code ||= setupCode())),
		/** Връзка за нова парола — от командния ред на сървъра. */
		resetLink(email: string): string | null {
			const u = store.userByEmail(email.trim().toLowerCase());
			return u ? link(store.addToken(u.id, 1)) : null;
		},
		/** Изгубен телефон: втората защита се маха само от командния ред на сървъра. */
		dropOtp(email: string): boolean {
			const u = store.userByEmail(email.trim().toLowerCase());
			if (!u?.otp) return false;
			store.setOtp(u.id, null);
			store.log('role', say.log.otpReset(u.email ?? u.name), { user: u.id, admin: true });
			return true;
		},
		archiveOf,
		/** През нощта ненужните файлове се махат. Нужни са и тези на заменената книга: иначе върнатият архив би бил без документите си. */
		sweepFiles() {
			for (const id of store.bookIds()) {
				const old = store.retired(id).flatMap((x) => [...usedFiles(replay(store.entries(x))!).keys()]);
				vault.sweep(id, new Set([...usedFiles(bookNow(id).book).keys(), ...invoices.files(id).map(fileKey), ...old]));
			}
		},
		/** Новите файлове на второто място за архива. */
		copyFiles: (extra: string, keep = 30) => vault.copyTo(extra, keep),
		tick: (now?: Date) => {
			social.tick(now);
			invoices.tick();
		},
		/** За тестовете: чете пощата веднага. */
		checkBills: invoices.check,
		updates,
		/** Нощното обновяване, ако е включено. */
		async tickUpdate() {
			const v = await updates?.tick(lastUse);
			if (v) store.log('app', say.log.update(v, true));
		},
		settle: social.settle
	};
}
