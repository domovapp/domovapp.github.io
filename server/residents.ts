/**
 * Съседите (RG-77…RG-81): вход без парола, техните екрани, покани, бележки с код, поща и известия.
 * Всичко, което съседът получава, минава през residentView() и съдържа само неговите имоти.
 */
import { addMonths, isMonth, monthOf, todayIso } from '../src/lib/core/months.ts';
import { unitLabels } from '../src/lib/core/names.ts';
import { check, type Op } from '../src/lib/core/ops.ts';
import { pollState, tally, voteId } from '../src/lib/core/polls.ts';
import { monthReport } from '../src/lib/core/report.ts';
import { residentView } from '../src/lib/core/resident.ts';
import type { Book, Choice, Poll, Post, Ruling } from '../src/lib/core/types.ts';
import type { People } from '../src/lib/store/people.ts';
import { checkPassword, hashPassword, Limiter, setupCode } from './auth.ts';
import type { BookRow, Role, Store, User } from './db.ts';
import { letter, sendMail, type MailSettings } from './mail.ts';
import { isSubscription, newKeys, sendPush, type Keys } from './push.ts';
import { say } from './texts.ts';

export interface Ctx {
	user: User | null;
	ip: string;
	body: Record<string, unknown>;
	query: URLSearchParams;
}
/** Общото с app.ts. */
export interface Kit {
	store: Store;
	/** Адресът отвън, ако е зададен при пускането. */
	url?: string;
	fail: (status: number, message: string) => Error;
	need: (c: Ctx) => User;
	needAdmin: (c: Ctx) => User;
	access: (c: Ctx, book: string, write?: boolean) => { user: User; role: Role };
	bookNow: (id: string) => { row: BookRow; book: Book; n: number };
	/** Записва операции от името на човек, без да пита за версия. */
	append: (id: string, user: User, items: Array<{ op: Op; text: string }>) => void;
	enter: (c: Ctx, u: User) => unknown;
	second: (c: Ctx, u: User) => boolean;
	note: (c: Ctx, kind: string, text: string, book?: string, admin?: boolean, user?: User | null) => void;
	members: (id: string) => unknown;
}
type Handler = (c: Ctx, id: string, sub: string) => unknown | Promise<unknown>;

const CODE_DAYS = 120;
/** Семейството ползва една бележка, но не и целият вход. */
const CODE_USES = 5;
const PIN_FAILS = 10;
const LINK_MINUTES = 30;
const INVITE_MINUTES = 14 * 24 * 60;

const str = (v: unknown, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
/** „0888 123 456“, „+359 888 123456“ и „00359…“ са един и същ телефон. */
export function phoneOf(v: unknown): string {
	const d = str(v, 40).replace(/[^\d+]/g, '').replace(/^\+/, '').replace(/^00/, '').replace(/^0/, '359');
	return /^\d{9,15}$/.test(d) ? d : '';
}
const EASY = /^(\d)\1+$/;
const badPin = (p: string) => !/^\d{4,8}$/.test(p) || EASY.test(p) || '01234567890'.includes(p) || '09876543210'.includes(p);
const isEmail = (e: string) => /^[^\s<>@,;"\\]+@[^\s<>@,;"\\]+\.[^\s<>@,;"\\]+$/.test(e);
const codeOf = (v: unknown) => str(v, 40).toUpperCase().replace(/[^A-Z0-9]/g, '');

export function residents(k: Kit) {
	const { store, fail } = k;
	const byPhone = new Limiter(5, 15);
	const byCode = new Limiter(20, 15);
	const byMail = new Limiter(4, 30);
	const slow = (l: Limiter, key: string) => {
		const w = l.wait(key);
		if (w) throw fail(429, say.wait(w));
	};

	const mailSettings = () => store.setting<MailSettings>('mail');
	const home = () => k.url ?? store.setting<string>('url');
	const keys = () => {
		let v = store.setting<Keys>('push');
		if (!v) store.set('push', (v = newKeys()));
		return v;
	};

	// ── Поща ──
	let sending: Promise<void> | null = null;
	/** Праща чакащите имейли един по един. Неуспелите опитва пак след 5, 15, 45 минути… */
	function flush(): Promise<void> {
		sending ??= (async () => {
			for (let m = store.due(); m; m = store.due()) {
				const s = mailSettings();
				if (!s) return;
				try {
					await sendMail(s, { to: m.target, subject: m.subject, text: m.text, html: m.html ?? undefined });
					store.mailed(m.id);
				} catch (e) {
					store.mailFailed(m.id, m.tries + 1, (e as Error).message);
					store.log('error', say.log.mailFailed((e as Error).message));
				}
			}
		})().finally(() => (sending = null));
		return sending;
	}
	/** Влизане по имейл: праща се веднага и не чака опашката. */
	function mailNow(to: string, house: string, x: { subject: string; title: string; text: string; button: string; url: string }) {
		const s = mailSettings();
		if (!s) throw fail(503, say.noMail);
		sendMail({ ...s, name: house || s.name }, { to, subject: x.subject, ...letter({ house, title: x.title, text: x.text, button: x.button, url: x.url, foot: say.letter.foot }) }).catch((e: Error) => store.log('error', say.log.mailFailed(e.message)));
	}
	const base = () => {
		const h = home();
		if (!h) throw fail(503, say.noMail);
		return h;
	};

	// ── Известия ──
	const pending = new Set<Promise<void>>();
	/** Новина до съседите на една книга: на телефона, а който иска — и по имейл. */
	function tell(bookId: string, x: { title: string; body: string; mail: string; button: string; path: string; tag: string }, only?: (unit: string) => boolean) {
		const row = store.book(bookId);
		if (!row) return;
		const users = new Map<string, User>();
		for (const r of store.residents(bookId)) if (!only || only(r.unit)) users.set(r.user, store.user(r.user)!);
		const link = home() ? `${home()}${x.path}` : undefined;
		for (const u of users.values()) {
			for (const s of store.subscriptions(u.id)) {
				const job = sendPush(keys(), s, { title: x.title, body: x.body, url: x.path, tag: x.tag }, home()?.startsWith('https:') ? home()! : 'https://domovapp.github.io')
					.then((ok) => void (ok || store.unsubscribe(s.endpoint)))
					.catch((e: Error) => store.log('error', say.log.pushFailed(e.message)))
					.finally(() => pending.delete(job));
				pending.add(job);
			}
			if (u.email && u.mail && mailSettings()) store.queue({ to: u.email, subject: `${row.name}: ${x.title}`, ...letter({ house: row.name, title: x.title, text: x.mail, button: x.button, url: link, foot: say.letter.newsFoot }) } as { to: string; subject: string; text: string; html?: string });
		}
		flush();
	}
	const dateBg = (iso: string) => iso.split('-').reverse().join('.');
	/** Нова обява, допитване или решение в току-що записаните операции. */
	function announce(bookId: string, before: Book, ops: Op[]) {
		for (const op of ops) {
			if (op.t !== 'put') continue;
			const isNew = (l: Array<{ id: string }>) => !l.some((x) => x.id === op.r.id);
			if (op.c === 'posts' && isNew(before.posts)) {
				const p = op.r as Post;
				tell(bookId, { title: p.title, body: (p.text ?? '').slice(0, 140), mail: p.text || p.title, button: say.letter.open, path: '/home?t=news', tag: p.id });
			}
			if (op.c === 'polls' && isNew(before.polls)) {
				const p = op.r as Poll;
				tell(bookId, { title: say.letter.poll(p.title), body: say.letter.pollBody(dateBg(p.until)), mail: `${p.text ? `${p.text}\n\n` : ''}${say.letter.pollBody(dateBg(p.until))}`, button: say.letter.vote, path: '/home?t=news', tag: p.id });
			}
			if (op.c === 'rulings' && isNew(before.rulings)) {
				const r = op.r as Ruling;
				tell(bookId, { title: say.letter.ruling(r.no, r.title), body: (r.text ?? '').slice(0, 140), mail: r.text || r.title, button: say.letter.open, path: '/home?t=news', tag: r.id });
			}
		}
	}
	/** Ден преди края: само на имотите, които още не са гласували, и само веднъж. */
	function remind(now = new Date()) {
		if (now.getHours() < 9 || now.getHours() >= 20) return;
		const today = todayIso(now);
		const tomorrow = todayIso(new Date(now.getTime() + 864e5));
		for (const id of store.bookIds()) {
			const { book } = k.bookNow(id);
			for (const p of book.polls) {
				if (pollState(p, today) !== 'open' || p.date === today || (p.until !== today && p.until !== tomorrow) || !store.once(`remind|${id}|${p.id}`)) continue;
				const missing = new Set(tally(book, p).missing.map((u) => u.id));
				tell(id, { title: say.letter.last(p.title), body: say.letter.pollBody(dateBg(p.until)), mail: say.letter.lastText(dateBg(p.until)), button: say.letter.vote, path: '/home?t=news', tag: p.id }, (u) => missing.has(u));
			}
		}
	}

	// ── Кой какво има ──
	const mine = (c: Ctx, book: string): { user: User; units: string[] } => {
		const user = k.need(c);
		const units = store.residentOf(user.id).filter((r) => r.book === book).map((r) => r.unit);
		if (!units.length) throw fail(404, say.bookGone);
		return { user, units };
	};
	/** Кодът от бележката: имотите му, ако още е валиден. */
	const byNote = (c: Ctx) => {
		slow(byCode, c.ip);
		const code = codeOf(c.body.code);
		const found = code.length === 8 ? store.unitCode(code, CODE_USES) : undefined;
		const book = found && k.bookNow(found.book).book;
		const units = found ? (JSON.parse(found.units) as string[]).filter((id) => book!.units.some((u) => u.id === id)) : [];
		if (!found || !units.length) {
			byCode.fail(c.ip);
			k.note(c, 'refused', say.log.badNote);
			throw fail(403, say.badNote);
		}
		return { code, id: found.book, book: book!, units, numbers: unitLabels(book!, units) };
	};
	/** ПИН не стига за човек, който вижда данните на всички: той влиза с имейл и парола. */
	const strong = (u: User) => {
		if (u.admin || store.managesAny(u.id)) throw fail(403, say.managerLogin);
	};
	const join = (c: Ctx, u: User, n: { id: string; units: string[]; numbers: string }) => {
		for (const unit of n.units) store.addResident(n.id, unit, u.id);
		k.note(c, 'role', say.log.resident(n.numbers), n.id, false, u);
	};

	const routes: Record<string, Handler> = {
		// ── Вход на съседа ──
		/** Имейл с връзка. Отговорът е един и същ, за да не личи кой има профил. */
		'POST maillink': (c) => {
			const email = str(c.body.email).toLowerCase();
			if (!isEmail(email)) throw fail(400, say.badEmail);
			slow(byMail, email);
			slow(byMail, c.ip);
			byMail.fail(email);
			byMail.fail(c.ip);
			const url = base();
			const u = store.userByEmail(email);
			if (!mailSettings()) throw fail(503, say.noMail);
			if (u) mailNow(email, store.residentOf(u.id)[0]?.name ?? '', { ...say.letter.enter, url: `${url}/login#v-${store.addEntry(u.id, LINK_MINUTES, {})}` });
			return {};
		},
		/** Отваряне на връзката: с натискане на бутон, за да не я изхаби програма, която преглежда пощата. */
		'POST enter': (c) => {
			const key = str(c.body.token);
			const u = store.entry(key);
			if (!u) throw fail(410, say.badLink);
			const data = JSON.parse(u.data) as { email?: string; book?: string; units?: string[] };
			// Нов имейл се потвърждава само от самия човек: сгрешен адрес не дава профила му на друг.
			if (data.email && c.user?.id !== u.id) throw fail(403, say.sameDevice);
			if (!data.email && !k.second(c, u)) return { second: true };
			store.tx(() => {
				store.useToken(key);
				if (data.email && !store.userByEmail(data.email)) store.setEmail(u.id, data.email);
				if (data.book && store.book(data.book)) for (const unit of data.units ?? []) store.addResident(data.book, unit, u.id);
			});
			k.note(c, 'role', say.log.login, undefined, false, u);
			return k.enter(c, store.user(u.id)!);
		},
		'POST pin': async (c) => {
			const phone = phoneOf(c.body.phone);
			slow(byPhone, phone);
			slow(byCode, c.ip);
			const u = phone ? store.userByPhone(phone) : undefined;
			const ok = await checkPassword(str(c.body.pin, 20), u && u.pin_fails < PIN_FAILS ? u.pin : null);
			if (!ok) {
				byPhone.fail(phone);
				byCode.fail(c.ip);
				if (u) store.pinFailed(u.id);
				k.note(c, 'refused', say.log.badPin, undefined, false, u);
				throw fail(401, u && u.pin_fails + 1 >= PIN_FAILS ? say.pinLocked : say.wrongPin);
			}
			strong(u!);
			byPhone.clear(phone);
			store.pinPassed(u!.id);
			k.note(c, 'role', say.log.login, undefined, false, u);
			return k.enter(c, u!);
		},
		/** Какво отваря кодът — преди човекът да си избере начин за вход. */
		'POST note': (c) => {
			const n = byNote(c);
			return { name: n.book.settings.name, units: n.numbers, mail: !!mailSettings() && !!home() };
		},
		'POST claim': async (c) => {
			const n = byNote(c);
			const name = str(c.body.name, 100) || say.unitName(n.numbers);
			// Вече влязъл човек само добавя имота.
			if (c.user) {
				store.tx(() => {
					join(c, c.user!, n);
					store.usedUnitCode(n.code);
				});
				return k.enter(c, c.user);
			}
			if (str(c.body.email)) {
				const email = str(c.body.email).toLowerCase();
				if (!isEmail(email)) throw fail(400, say.badEmail);
				const url = base();
				if (!mailSettings()) throw fail(503, say.noMail);
				slow(byMail, email);
				byMail.fail(email);
				const u = store.userByEmail(email) ?? store.addUser(email, name, null);
				store.usedUnitCode(n.code);
				mailNow(email, n.book.settings.name, { ...say.letter.enter, url: `${url}/login#v-${store.addEntry(u.id, LINK_MINUTES, { book: n.id, units: n.units })}` });
				return { sent: true };
			}
			const phone = phoneOf(c.body.phone);
			const pin = str(c.body.pin, 20);
			if (!phone) throw fail(400, say.badPhone);
			slow(byPhone, phone);
			let u = store.userByPhone(phone);
			if (u) strong(u);
			if (u && u.pin_fails < PIN_FAILS && !store.residentOf(u.id).some((r) => r.book === n.id && n.units.includes(r.unit))) {
				// Телефонът вече е на някого: без неговия ПИН кодът не му дава чужд профил.
				if (!(await checkPassword(pin, u.pin))) {
					byPhone.fail(phone);
					throw fail(403, say.phoneTaken);
				}
			} else {
				if (badPin(pin)) throw fail(400, say.badPin);
				const hash = await hashPassword(pin);
				u = store.userByPhone(phone) ?? store.addUser(null, name, null);
				store.setPhone(u.id, phone, hash);
				store.endSessions(u.id);
			}
			store.tx(() => {
				join(c, u!, n);
				store.usedUnitCode(n.code);
			});
			return k.enter(c, store.user(u.id)!);
		},

		// ── Екраните на съседа ──
		'GET home': (c) => {
			const u = k.need(c);
			const books = new Map(store.residentOf(u.id).map((r) => [r.book, r.name]));
			return { books: [...books].map(([id, name]) => ({ id, name })), noticed: !!u.noticed, mail: !!u.mail, email: u.email, phone: u.phone, push: keys().pub, mailWorks: !!mailSettings() && !!home() };
		},
		'GET home/:id': (c, id) => {
			const { units } = mine(c, id);
			return residentView(k.bookNow(id).book, units, todayIso());
		},
		'GET home/:id/report': (c, id) => {
			mine(c, id);
			const { book } = k.bookNow(id);
			const last = addMonths(monthOf(todayIso()), -1);
			const m = c.query.get('m') ?? '';
			return monthReport(book, isMonth(m) && m >= book.settings.startMonth && m <= monthOf(todayIso()) ? m : last < book.settings.startMonth ? book.settings.startMonth : last);
		},
		'POST home/:id/vote': (c, id) => {
			const { user, units } = mine(c, id);
			const { book } = k.bookNow(id);
			const poll = book.polls.find((p) => p.id === c.body.poll);
			const unitId = str(c.body.unit, 100);
			if (!poll || !units.includes(unitId)) throw fail(404, say.notFound);
			const op: Op = { t: 'put', c: 'votes', r: { id: voteId(poll.id, unitId), pollId: poll.id, unitId, choice: c.body.choice as Choice, date: todayIso() } };
			const err = check(book, op, todayIso());
			if (err) throw fail(409, err);
			k.append(id, user, [{ op, text: say.voted(poll.title, unitLabels(book, [unitId])) }]);
			return residentView(k.bookNow(id).book, units, todayIso());
		},
		'POST me/:id': async (c, what) => {
			const u = k.need(c);
			switch (what) {
				case 'notice':
					if (!u.noticed) store.noticed(u.id);
					return {};
				case 'mail':
					store.wantsMail(u.id, c.body.on === true);
					return {};
				case 'push':
					if (!isSubscription(c.body.sub)) throw fail(400, say.badRequest);
					store.subscribe(u.id, c.body.sub);
					return {};
				case 'unpush':
					store.unsubscribe(str(c.body.endpoint, 1000), u.id);
					return {};
				/** Нов имейл се записва чак когато човекът отвори връзката в него. */
				case 'email': {
					const email = str(c.body.email).toLowerCase();
					if (!isEmail(email)) throw fail(400, say.badEmail);
					slow(byMail, u.id);
					byMail.fail(u.id);
					const url = base();
					if (store.userByEmail(email)) throw fail(409, say.emailTaken);
					mailNow(email, store.residentOf(u.id)[0]?.name ?? '', { ...say.letter.confirm, url: `${url}/login#v-${store.addEntry(u.id, LINK_MINUTES, { email })}` });
					return {};
				}
				case 'pin': {
					const pin = str(c.body.pin, 20);
					const phone = u.phone ?? phoneOf(c.body.phone);
					if (!phone) throw fail(400, say.badPhone);
					if (badPin(pin)) throw fail(400, say.badPin);
					const other = store.userByPhone(phone);
					if (other && other.id !== u.id) throw fail(409, say.phoneBusy);
					store.setPhone(u.id, phone, await hashPassword(pin));
					k.note(c, 'role', say.log.pin);
					return {};
				}
				case 'forget':
					if (u.admin || store.managesAny(u.id)) throw fail(409, say.notManagers);
					for (const r of store.residentOf(u.id)) store.log('role', say.log.forgot, { book: r.book });
					store.forget(u.id, say.gone);
					return {};
			}
			throw fail(404, say.notFound);
		},

		// ── За домоуправителя ──
		'GET books/:id/residents': (c, id) => {
			k.access(c, id);
			return { list: store.residents(id).map((r) => ({ ...r, active: !!r.active, push: !!r.push })), mail: !!mailSettings() && !!home(), stuck: store.stuck() };
		},
		/** Покани до всички контакти с имейл, които още нямат профил за имота си. */
		'POST books/:id/invites': (c, id) => {
			const { user } = k.access(c, id, true);
			const url = base();
			if (!mailSettings()) throw fail(503, say.noMail);
			const { row, book } = k.bookNow(id);
			const people = JSON.parse(row.people) as People;
			const only = Array.isArray(c.body.units) ? new Set(c.body.units as string[]) : null;
			const have = new Set(store.residents(id).filter((r) => r.active).map((r) => `${r.unit}|${r.email}`));
			const by = new Map<string, { units: string[]; name: string }>();
			for (const u of book.units) {
				const p = people[u.id];
				const email = p?.email?.trim().toLowerCase() ?? '';
				if (!isEmail(email) || (only && !only.has(u.id)) || have.has(`${u.id}|${email}`)) continue;
				const g = by.get(email) ?? { units: [], name: p?.name ?? '' };
				g.units.push(u.id);
				by.set(email, g);
			}
			for (const [email, g] of by) {
				const numbers = unitLabels(book, g.units);
				const u = store.userByEmail(email) ?? store.addUser(email, g.name || say.unitName(numbers), null);
				for (const unit of g.units) store.addResident(id, unit, u.id);
				const link = `${url}/login#v-${store.addEntry(u.id, INVITE_MINUTES, {})}`;
				const l = say.letter.invite(book.settings.name, numbers, user.name);
				const m = letter({ house: book.settings.name, title: l.title, text: l.text, button: l.button, url: link, foot: say.letter.inviteFoot });
				store.queue({ to: email, subject: l.subject, text: m.text, html: m.html });
			}
			k.note(c, 'role', say.log.invited(by.size), id);
			flush();
			return { sent: by.size };
		},
		/** Бележки с код: показват се веднъж, за печат. В базата остава само отпечатък. */
		'POST books/:id/notes': (c, id) => {
			k.access(c, id, true);
			const { book } = k.bookNow(id);
			const only = Array.isArray(c.body.units) ? new Set(c.body.units as string[]) : null;
			const groups = new Map<string, string[]>();
			for (const u of book.units) if (!only || only.has(u.id)) groups.set(u.owner ?? u.id, [...(groups.get(u.owner ?? u.id) ?? []), u.id]);
			const notes = [...groups.values()].map((units) => ({ units, code: setupCode(8) }));
			store.tx(() => notes.forEach((n) => store.addUnitCode(id, n.units, n.code.replace('-', ''), CODE_DAYS)));
			k.note(c, 'role', say.log.notes(notes.length), id);
			return { notes, days: CODE_DAYS };
		},
		'POST books/:id/unresident': (c, id) => {
			k.access(c, id, true);
			const r = store.residents(id).find((x) => x.id === c.body.resident);
			if (!r || !store.endResident(id, r.id)) throw fail(404, say.notFound);
			k.note(c, 'role', say.log.unresident(k.bookNow(id).book.units.find((u) => u.id === r.unit)?.number ?? ''), id);
			return {};
		},
		/** Домоуправителят също е съсед: свързва се със своя имот. */
		'POST books/:id/mine': (c, id) => {
			const { user } = k.access(c, id, true);
			const unit = str(c.body.unit, 100);
			if (!k.bookNow(id).book.units.some((u) => u.id === unit)) throw fail(404, say.notFound);
			store.addResident(id, unit, user.id);
			return {};
		},
		'GET mail': (c) => {
			k.needAdmin(c);
			const s = mailSettings();
			return s ? { host: s.host, port: s.port, user: s.user, from: s.from, name: s.name, url: home(), stuck: store.stuck() } : {};
		},
		/** Записва се само ако пробният имейл тръгне. */
		'POST mail': async (c) => {
			const u = k.needAdmin(c);
			const old = mailSettings();
			const s: MailSettings = { host: str(c.body.host).toLowerCase(), port: Number(c.body.port), user: str(c.body.user), pass: str(c.body.pass, 500) || (old && old.host === str(c.body.host).toLowerCase() && old.user === str(c.body.user) ? old.pass : ''), from: (str(c.body.from) || str(c.body.user)).toLowerCase(), name: str(c.body.name, 100) || 'Domovapp' };
			if (!/^[a-z0-9.-]+$/.test(s.host) || !Number.isInteger(s.port) || s.port < 1 || s.port > 65535) throw fail(400, say.mail.badHost);
			if (!isEmail(s.from)) throw fail(400, say.badEmail);
			// Паролите за приложения на Google се показват с интервали.
			if (s.host === 'smtp.gmail.com') s.pass = s.pass.replace(/\s/g, '');
			const url = str(c.body.url, 300).replace(/\/+$/, '');
			if (!k.url && !/^https?:\/\/[^\s/]+$/.test(url)) throw fail(400, say.badRequest);
			try {
				await sendMail(s, { to: u.email!, subject: say.letter.test.title, ...letter({ house: s.name, title: say.letter.test.title, text: say.letter.test.text, foot: say.letter.foot }) });
			} catch (e) {
				throw fail(502, (e as Error).message);
			}
			store.set('mail', s);
			if (!k.url) store.set('url', url);
			k.note(c, 'role', say.log.mailSet(s.from), undefined, true);
			flush();
			return { to: u.email };
		}
	};

	return {
		routes,
		mailWorks: () => !!mailSettings() && !!home(),
		announce,
		flush,
		/** За тестовете: чака и известията. */
		settle: async () => {
			await flush();
			await Promise.all(pending);
		},
		/** На половин час: напомняния и чакаща поща. */
		tick: (now?: Date) => {
			remind(now);
			void flush();
		}
	};
}
