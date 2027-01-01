/**
 * Съседите (RG-77…RG-81): вход без парола, техните екрани, покани, бележки с код, поща и известия.
 * Всичко, което съседът получава, минава през residentView() и съдържа само неговите имоти.
 */
import { fileKey, IMAGES, isRef } from '../src/lib/core/files.ts';
import { formatEur } from '../src/lib/core/money.ts';
import { addMonths, isMonth, lastDayOf, monthLabel, monthOf, todayIso } from '../src/lib/core/months.ts';
import { cap, low, unitLabels, unitName } from '../src/lib/core/names.ts';
import { check, isClosed, newId, type Op } from '../src/lib/core/ops.ts';
import { heldOn, itemResult, phase } from '../src/lib/core/assembly.ts';
import { pollState, tally, voteId } from '../src/lib/core/polls.ts';
import { monthReport, statements } from '../src/lib/core/report.ts';
import { inviteTo, residentView, type AskData, type ResidentView } from '../src/lib/core/resident.ts';
import type { Assembly, Book, Choice, Doc, Issue, Poll, Post, Ruling, Unit } from '../src/lib/core/types.ts';
import { ics, type CalEvent } from '../src/lib/core/calendar.ts';
import { summaryTable } from '../src/lib/core/table.ts';
import { changeUnit, defaultFrom, diff, UNIT_STATE, unitAt } from '../src/lib/core/timeline.ts';
import { attach, type People } from '../src/lib/store/people.ts';
import { checkPassword, hashPassword, Limiter, setupCode } from './auth.ts';
import type { AskRow, BookRow, ResidentKind, Role, Store, User } from './db.ts';
import { FileOut, TextOut, type Files } from './files.ts';
import { letter, sendMail, type MailSettings } from './mail.ts';
import { isSubscription, newKeys, sendPush, type Keys, type Subscription } from './push.ts';
import { say } from './texts.ts';

export interface Ctx {
	user: User | null;
	ip: string;
	body: Record<string, unknown>;
	raw: Buffer;
	query: URLSearchParams;
}
/** Общото с app.ts. */
export interface Kit {
	store: Store;
	vault: Files;
	/** Адресът отвън, ако е зададен при пускането. */
	url?: string;
	fail: (status: number, message: string) => Error;
	need: (c: Ctx) => User;
	needAdmin: (c: Ctx) => User;
	access: (c: Ctx, book: string, write?: boolean) => { user: User; role: Role };
	bookNow: (id: string) => { row: BookRow; book: Book; n: number };
	/** Записва операции от името на човек, без да пита за версия. */
	append: (id: string, user: User, items: Array<{ op: Op; text: string }>) => void;
	enter: (c: Ctx, u: User, dev?: string) => unknown;
	/** Кой е влязъл, без нова сесия. */
	me: (u: User) => unknown;
	second: (c: Ctx, u: User) => boolean;
	note: (c: Ctx, kind: string, text: string, book?: string, admin?: boolean, user?: User | null) => void;
	members: (id: string) => unknown;
}
type Handler = (c: Ctx, id: string, sub: string) => unknown | Promise<unknown>;

const CODE_DAYS = 120;
/** Кодът от екрана на домоуправителя, докато съседът е пред него (RG-129). */
const SHOW_MINUTES = 15;
/** Семейството ползва една бележка, но не и целият вход. */
const CODE_USES = 5;
const PIN_FAILS = 10;
const LINK_MINUTES = 30;
const INVITE_MINUTES = 14 * 24 * 60;
/** Снимка от съсед: приложението я смалява, затова повече не трябва. */
const MAX_PHOTO = 6 * 1024 * 1024;
const PHOTOS = 3;
const ISSUES_A_DAY = 10;

const str = (v: unknown, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
/** „0888 123 456“, „+359 888 123456“ и „00359…“ са един и същ телефон. */
export function phoneOf(v: unknown): string {
	const d = str(v, 40).replace(/[^\d+]/g, '').replace(/^\+/, '').replace(/^00/, '').replace(/^0/, '359');
	return /^\d{9,15}$/.test(d) ? d : '';
}
const EASY = /^(\d)\1+$/;
const badPin = (p: string) => !/^\d{4,8}$/.test(p) || EASY.test(p) || '01234567890'.includes(p) || '09876543210'.includes(p);
const kindOf = (v: unknown): ResidentKind => (v === 'tenant' ? 'tenant' : 'owner');
const isEmail = (e: string) => /^[^\s<>@,;"\\]+@[^\s<>@,;"\\]+\.[^\s<>@,;"\\]+$/.test(e);
const codeOf = (v: unknown) => str(v, 40).toUpperCase().replace(/[^A-Z0-9]/g, '');

export function residents(k: Kit) {
	const { store, vault, fail } = k;
	const byPhone = new Limiter(5, 15);
	const byCode = new Limiter(20, 15);
	const byMail = new Limiter(4, 30);
	const byUpload = new Limiter(30, 24 * 60);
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
		})().finally(() => {
			sending = null;
			// Писмо, сложено докато обиколката е свършвала, не бива да чака следващото напомняне.
			if (mailSettings() && store.due()) void flush();
		});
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
	interface News {
		title: string;
		body: string;
		mail: string;
		button: string;
		path: string;
		tag: string;
		urgent?: boolean;
	}
	/** Новина до съседите на една книга: на телефона, а който иска — и по имейл. */
	function tell(bookId: string, x: News, only?: (r: { unit: string; kind: ResidentKind }) => boolean) {
		send(bookId, x, store.residents(bookId).filter((r) => !only || only(r)).map((r) => r.user));
	}
	function ring(s: Subscription, message: { title: string; body: string; url: string; tag: string }, urgent?: boolean) {
		const job = sendPush(keys(), s, message, home()?.startsWith('https:') ? home()! : 'https://domovapp.github.io', urgent)
			.then((ok) => void (ok || store.unsubscribe(s.endpoint)))
			.catch((e: Error) => store.log('error', say.log.pushFailed(e.message)))
			.finally(() => pending.delete(job));
		pending.add(job);
	}
	function send(bookId: string, x: News, ids: string[]) {
		const row = store.book(bookId);
		if (!row) return;
		const users = new Map<string, User>();
		for (const id of ids) {
			const u = store.user(id);
			if (u) users.set(id, u);
		}
		const link = home() ? `${home()}${x.path}` : undefined;
		for (const u of users.values()) {
			for (const s of store.subscriptions(u.id)) ring(s, { title: x.title, body: x.body, url: x.path, tag: x.tag }, x.urgent);
			if (x.mail && u.email && u.mail && mailSettings()) store.queue({ to: u.email, subject: `${row.name}: ${x.title}`, ...letter({ house: row.name, title: x.title, text: x.mail, button: x.button, url: link, foot: say.letter.newsFoot }) } as { to: string; subject: string; text: string; html?: string });
		}
		flush();
	}
	/** Писмо до един човек, ако пощата на сградата работи. */
	function write(to: string, house: string, x: { subject: string; title: string; text: string; button: string }, path: string): boolean {
		if (!mailSettings() || !home()) return false;
		store.queue({ to, subject: x.subject, ...letter({ house, title: x.title, text: x.text, button: x.button, url: `${home()}${path}`, foot: say.letter.inviteFoot }) } as { to: string; subject: string; text: string; html?: string });
		void flush();
		return true;
	}
	/** Месечният отчет до съседите (RG-102): всеки получава своята сметка и общото за входа. */
	function monthNews(bookId: string, month: string): { people: number; mail: number; push: number } {
		const { book } = k.bookNow(bookId);
		const label = monthLabel(month);
		const r = monthReport(book, month);
		// Всеки имот поотделно: наемателят на апартамента не вижда гаража на собственика.
		const own = new Map(statements({ ...book, units: book.units.map((u) => ({ ...u, owner: undefined })) }, month).map((s) => [s.units[0].id, s]));
		const by = new Map<string, string[]>();
		for (const x of store.residents(bookId)) if (own.has(x.unit)) by.set(x.user, [...(by.get(x.user) ?? []), x.unit]);
		const out = { people: by.size, mail: 0, push: 0 };
		for (const [user, units] of by) {
			const mine = units.map((u) => own.get(u)!);
			const sum = (f: (s: (typeof mine)[number]) => number) => mine.reduce((t, s) => t + f(s), 0);
			const bills = new Map<string, { name: string; part: number; total: number }>();
			for (const s of mine) {
				for (const b of s.bills) for (const x of b.shares.values()) bills.set(b.id, { name: b.name, part: (bills.get(b.id)?.part ?? 0) + x.amount, total: b.total });
				for (const x of s.fund.values()) if (x) bills.set('fund', { name: 'Фонд „Ремонт“', part: (bills.get('fund')?.part ?? 0) + x, total: 0 });
			}
			const closing = sum((s) => s.closing);
			const paid = sum((s) => s.paid);
			const mail = say.letter.monthBody({
				units: unitLabels(book, units),
				before: formatEur(sum((s) => s.opening), { sign: true }),
				paid: paid ? formatEur(paid) : undefined,
				charged: formatEur(sum((s) => s.charged)),
				bills: [...bills.values()].map((b) => `${b.name}: ${formatEur(b.part)}${b.total ? ` от ${formatEur(b.total)}` : ''}`),
				end: dateBg(lastDayOf(month)),
				closing: closing < 0 ? say.letter.owes(formatEur(-closing)) : closing > 0 ? say.letter.ahead(formatEur(closing)) : say.letter.even,
				house: book.settings.name,
				total: formatEur(book.expenses.filter((e) => e.month === month).reduce((t, e) => t + e.amount, 0)),
				cash: formatEur(r.cash.end),
				fund: r.fund ? formatEur(r.fund.end) : undefined
			});
			const u = store.user(user);
			if (u?.email && u.mail && mailSettings()) out.mail++;
			if (store.subscriptions(user).length) out.push++;
			send(bookId, { title: say.letter.month(label), body: say.letter.monthPush, mail, button: say.letter.seeReport, path: '/home?t=house', tag: `month-${month}` }, [user]);
		}
		return out;
	}
	const newManager = (bookId: string, name: string) => tell(bookId, { title: say.letter.newManager(name), body: say.letter.newManagerBody, mail: say.letter.newManagerBody, button: say.letter.open, path: '/home', tag: `m-${bookId}` });
	const dateBg = (iso: string) => iso.split('-').reverse().join('.');
	/** Нова обява, допитване, събрание или решение в току-що записаните операции. */
	function announce(bookId: string, before: Book, after: Book, ops: Op[]) {
		for (const op of ops) {
			if (op.t !== 'put') continue;
			const isNew = (l: Array<{ id: string }>) => !l.some((x) => x.id === op.r.id);
			if (op.c === 'posts' && isNew(before.posts)) {
				const p = op.r as Post;
				tell(bookId, { title: p.urgent ? say.letter.urgent(p.title) : p.title, body: (p.text ?? '').slice(0, 140), mail: p.text || p.title, button: say.letter.open, path: '/home?t=news', tag: p.id, urgent: p.urgent });
			}
			if (op.c === 'polls' && isNew(before.polls)) {
				const p = op.r as Poll;
				tell(bookId, { title: say.letter.poll(p.title), body: say.letter.pollBody(dateBg(p.until)), mail: `${p.text ? `${p.text}\n\n` : ''}${say.letter.pollBody(dateBg(p.until))}`, button: say.letter.vote, path: '/home?t=news', tag: p.id }, (r) => r.kind === 'owner');
			}
			if (op.c === 'docs') {
				const d = op.r as Doc;
				// Бележките към сметките са по няколко на месец: стоят в „Документи“, но без известие за всяка.
				if (d.shared && !d.expense && !before.docs.find((x) => x.id === d.id)?.shared) tell(bookId, { title: say.letter.doc(d.title), body: say.letter.docBody, mail: say.letter.docBody, button: say.letter.open, path: '/home?t=docs', tag: d.id });
			}
			if (op.c === 'issues') {
				// Отговорът е само за подалия сигнала.
				const i = op.r as Issue;
				const was = before.issues.find((x) => x.id === i.id);
				const step = i.steps.at(-1);
				if (i.from && was && step && i.steps.length > was.steps.length) send(bookId, { title: `${say.letter.issueState[step.state]}: ${i.title}`, body: (step.text ?? '').slice(0, 140), mail: step.text || i.title, button: say.letter.open, path: '/home?t=news', tag: i.id }, [i.from]);
			}
			if (op.c === 'assemblies') {
				const a = op.r as Assembly;
				const was = before.assemblies.find((x) => x.id === a.id);
				const path = '/home?t=news';
				const list = (l: Assembly['items']) => l.map((i, n) => `${n + 1}. ${i.title}`).join('\n');
				if (a.cancelled && !was?.cancelled && was?.posted) tell(bookId, { title: say.letter.meetOff(dateBg(a.on)), body: a.cancelled.reason.slice(0, 140), mail: a.cancelled.reason, button: say.letter.open, path, tag: a.id });
				else if (a.posted && !was?.posted && phase(a) === 'posted') tell(bookId, { title: say.letter.meet(dateBg(a.on), a.at), body: a.place, mail: `${say.letter.meetBody(a.place, list(a.items))}\n\n${say.letter.meetProxy}`, button: say.letter.open, path, tag: a.id });
				else if (a.closed && !was?.closed) {
					const text = say.letter.minutesBody(list(a.items.filter((i) => itemResult(after, a, i)?.passed)));
					tell(bookId, { title: say.letter.minutes(dateBg(heldOn(a))), body: text.slice(0, 140), mail: text, button: say.letter.open, path, tag: a.id });
				}
			}
			if (op.c === 'rulings' && isNew(before.rulings)) {
				const r = op.r as Ruling;
				// Решенията от събрание идват наведнъж, с протокола.
				if (r.assemblyId) continue;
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
			for (const a of book.assemblies) {
				if (phase(a) !== 'posted' || (a.on !== today && a.on !== tomorrow) || a.posted!.date === today || !store.once(`meet|${id}|${a.id}`)) continue;
				tell(id, { title: say.letter.meetSoon(a.at, a.on === today), body: a.place, mail: `${say.letter.meetBody(a.place, a.items.map((i, n) => `${n + 1}. ${i.title}`).join('\n'))}\n\n${say.letter.meetProxy}`, button: say.letter.open, path: '/home?t=news', tag: a.id });
			}
			for (const p of book.polls) {
				if (pollState(p, today) !== 'open' || p.date === today || (p.until !== today && p.until !== tomorrow) || !store.once(`remind|${id}|${p.id}`)) continue;
				const missing = new Set(tally(book, p).missing.map((u) => u.id));
				tell(id, { title: say.letter.last(p.title), body: say.letter.pollBody(dateBg(p.until)), mail: say.letter.lastText(dateBg(p.until)), button: say.letter.vote, path: '/home?t=news', tag: p.id }, (r) => r.kind === 'owner' && missing.has(r.unit));
			}
		}
	}

	// ── Кой какво има ──
	const mine = (c: Ctx, book: string): { user: User; units: string[]; owned: string[] } => {
		const user = k.need(c);
		const list = store.residentOf(user.id).filter((r) => r.book === book);
		if (!list.length) throw fail(404, say.bookGone);
		return { user, units: list.map((r) => r.unit), owned: list.filter((r) => r.kind === 'owner').map((r) => r.unit) };
	};
	/** Всичко, което съседът вижда. Текстът на сигналите е при личните данни, затова се връща само за тях. */
	const view = (m: ReturnType<typeof mine>, id: string): ResidentView => ({
		...residentView(full(id), m.units, todayIso(), m.owned, m.user.id),
		owned: m.owned,
		asks: store.asksBy(id, m.user.id).filter((a) => m.units.includes(a.unit)).map(askOf)
	});
	const askOf = (a: AskRow & { name?: string }) => ({ id: a.id, unit: a.unit, data: JSON.parse(a.data) as AskData, state: a.state, at: a.at, ...(a.reason ? { reason: a.reason } : {}), ...(a.name ? { name: a.name } : {}) });
	/** Исканията, които чакат. Книга от стар архив може да няма имота, за който е искането. */
	const waiting = (id: string) => {
		const units = new Set(k.bookNow(id).book.units.map((u) => u.id));
		return store.waiting(id).filter((a) => units.has(a.unit)).map(askOf);
	};
	/** Домоуправителите на книгата, чийто достъп важи. */
	const managers = (id: string) => store.members(id).filter((x) => x.role === 'manager' && !x.until && (!x.expires || x.expires >= todayIso())).map((x) => x.user);
	/** Каквото съседът иска да се смени: само различното от записаното и само в разумни граници (RG-135). */
	const askData = (b: Record<string, unknown>, unit: Unit, owner: boolean): AskData => {
		const now = unitAt(unit, monthOf(todayIso()));
		const out: AskData = {};
		for (const f of ['residents', 'kidsUnder6', 'pets'] as const) {
			if (b[f] === undefined || b[f] === null) continue;
			const n = Number(b[f]);
			if (!Number.isInteger(n) || n < 0 || n > 30) throw fail(400, say.badCount);
			if (n !== now[f]) out[f] = n;
		}
		if ((out.kidsUnder6 ?? now.kidsUnder6) > (out.residents ?? now.residents)) throw fail(400, say.badKids);
		const phone = str(b.phone, 30);
		const email = str(b.email, 200).toLowerCase();
		// Контактът на имота е собственикът: наемател не го сменя.
		if ((phone || email) && !owner) throw fail(403, say.ownersContact);
		if (phone && !phoneOf(phone)) throw fail(400, say.badPhone);
		if (email && !isEmail(email)) throw fail(400, say.badEmail);
		if (phone && phone !== unit.contact?.phone) out.phone = phone;
		if (email && email !== unit.contact?.email?.toLowerCase()) out.email = email;
		if (!Object.keys(out).length) throw fail(400, say.sameData);
		const note = str(b.note, 300);
		return note ? { ...out, note } : out;
	};
	const unitsOf = (id: string): { book: Book; units: Unit[] } => {
		const { row, book } = k.bookNow(id);
		return { book, units: attach(book, JSON.parse(row.people) as People)!.units };
	};
	/** Годината, както я вижда домоуправителят в „Таблица“: общите приходи и разходи, без имоти и имена (RG-133). */
	const yearOf = (c: Ctx, book: Book) => {
		const [from, to] = [Number(book.settings.startMonth.slice(0, 4)), Number(todayIso().slice(0, 4))];
		const y = Number(c.query.get('y'));
		return summaryTable(book, Number.isInteger(y) && y >= from && y <= to ? y : to);
	};
	/** Обява или събрание, които съседът вижда, като събитие за календара (RG-137). */
	const eventOf = (c: Ctx, v: ResidentView): TextOut => {
		const post = v.posts.find((p) => p.id === c.query.get('p') && p.when);
		const a = v.assemblies.find((x) => x.a.id === c.query.get('a') && !x.a.cancelled)?.a;
		const house = v.book.settings.name;
		const e: CalEvent | null = post ? { uid: post.id, title: `${post.title} (${house})`, day: post.when!, at: post.at, text: post.text } : a ? { uid: a.id, title: `${say.assembly} (${house})`, day: a.on, at: a.at, minutes: 90, place: a.place } : null;
		if (!e) throw fail(404, say.notFound);
		return new TextOut('text/calendar', ics(e), 'domovapp.ics');
	};
	/** Книгата с това от личните данни, което съседите виждат: текстът на сигналите и телефонът за тях. */
	const full = (id: string): Book => {
		const { row, book } = k.bookNow(id);
		const { issues, settings } = attach(book, JSON.parse(row.people) as People)!;
		return { ...book, issues, settings };
	};
	/** „Както го вижда съседът“ (RG-130): само гледане, за който и без това вижда цялата книга. */
	const asked = (c: Ctx, id: string) => {
		k.access(c, id);
		const { book } = k.bookNow(id);
		const units = str(c.query.get('u'), 2000).split(',').filter((u) => book.units.some((x) => x.id === u));
		if (!units.length) throw fail(404, say.notFound);
		return { book, units };
	};
	const reportOf = (c: Ctx, book: Book) => {
		const last = addMonths(monthOf(todayIso()), -1);
		const m = c.query.get('m') ?? '';
		return monthReport(book, isMonth(m) && m >= book.settings.startMonth && m <= monthOf(todayIso()) ? m : last < book.settings.startMonth ? book.settings.startMonth : last);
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
	/** Спирачка за сигналите: по брой за деня, за да не се напълни дискът. */
	const tooMany = (u: User, id: string) => {
		const today = todayIso();
		if (k.bookNow(id).book.issues.filter((i) => i.from === u.id && i.date === today).length >= ISSUES_A_DAY) throw fail(429, say.tooMany);
	};
	/** ПИН не стига за човек, който вижда данните на всички: той влиза с имейл и парола. */
	/** Вижда данните на всички: Администратор, домоуправител, заместник или контрольор. */
	const isStrong = (u: User) => !!u.admin || store.seesAny(u.id);
	const strong = (u: User) => {
		if (isStrong(u)) throw fail(403, say.managerLogin);
	};
	/** Бележката се брои точно тук, заедно със записа: две устройства наведнъж не минават с последното място. */
	const join = (c: Ctx, u: User, n: { code: string; id: string; units: string[]; numbers: string }) => {
		if (!store.useUnitCode(n.code, CODE_USES)) throw fail(403, say.badNote);
		for (const unit of n.units) store.addResident(n.id, unit, u.id, kindOf(c.body.kind));
		k.note(c, 'role', say.log.resident(n.numbers), n.id, false, u);
	};

	const routes: Record<string, Handler> = {
		/** Праща се от домоуправителя, само за приключен месец. Второ пращане иска изрично „пак“. */
		'POST books/:id/monthmail': (c, id) => {
			k.access(c, id, true);
			const month = str(c.body.month, 7);
			const { book } = k.bookNow(id);
			if (!isMonth(month) || !isClosed(book, month)) throw fail(409, say.monthOpen);
			const key = `month|${id}|${month}`;
			const was = store.setting<string>(key);
			if (was && c.body.again !== true) return { sentOn: was };
			const r = monthNews(id, month);
			store.set(key, todayIso());
			k.note(c, 'role', say.log.month(monthLabel(month), r.people), id);
			return r;
		},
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
			const house = u ? (store.residentOf(u.id)[0]?.name ?? '') : '';
			// Който вижда данните на всички, влиза с парола: прочетено писмо не бива да стига. Отговорът на екрана е същият.
			if (u && isStrong(u)) mailNow(email, house, { ...say.letter.enterManager, url: `${url}/login` });
			else if (u) mailNow(email, house, { ...say.letter.enter, url: `${url}/login#v-${store.addEntry(u.id, LINK_MINUTES, {})}` });
			return {};
		},
		/** Отваряне на връзката: с натискане на бутон, за да не я изхаби програма, която преглежда пощата. */
		'POST enter': (c) => {
			const key = str(c.body.token);
			const u = store.entry(key);
			if (!u) throw fail(410, say.badLink);
			const data = JSON.parse(u.data) as { email?: string; book?: string; units?: string[]; kind?: ResidentKind; icon?: string };
			// Записът за иконата се отваря само през „POST icon“, със своята проверка.
			if (data.icon) throw fail(410, say.badLink);
			// Нов имейл се потвърждава само от самия човек: сгрешен адрес не дава профила му на друг.
			const here = c.user?.id === u.id;
			if (data.email && !here) throw fail(403, say.sameDevice);
			if (!here) {
				// Връзката не замества паролата. Не се изхабява: щом човекът влезе с парола, тя добавя имота му.
				strong(u);
				if (!k.second(c, u)) return { second: true };
			}
			store.tx(() => {
				store.useToken(key);
				if (data.email && !store.userByEmail(data.email)) store.setEmail(u.id, data.email);
				if (data.book && store.book(data.book)) for (const unit of data.units ?? []) store.addResident(data.book, unit, u.id, kindOf(data.kind));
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
			const u = c.user;
			const has = u ? store.residentOf(u.id).filter((r) => r.book === n.id).map((r) => r.unit) : [];
			return {
				name: n.book.settings.name,
				units: n.numbers,
				mail: !!mailSettings() && !!home(),
				// Ако другите виждат дали имотът дължи, човекът го научава, преди да влезе (RG-131).
				...(n.book.settings.showDebts ? { debts: true } : {}),
				// Имотите вече са в този профил: няма какво да се потвърждава.
				...(u && n.units.every((x) => has.includes(x)) ? { mine: true } : {}),
				// Който води или проверява книгата, може да види екрана на съседа (RG-130).
				...(u && (store.role(n.id, u.id) || u.admin) ? { as: { book: n.id, units: n.units } } : {})
			};
		},
		/** Иконата на iPhone (RG-127): еднократният запис от Safari отваря същия профил, докато онзи вход важи. */
		'POST icon': (c) => {
			slow(byCode, c.ip);
			const key = str(c.body.token);
			const u = store.entry(key);
			const icon = u && (JSON.parse(u.data) as { icon?: string }).icon;
			const from = icon ? store.sessionDev(icon, u.id) : undefined;
			if (!u || !from) {
				byCode.fail(c.ip);
				throw fail(410, say.badLink);
			}
			strong(u);
			store.useToken(key);
			k.note(c, 'role', say.log.login, undefined, false, u);
			return k.enter(c, store.user(u.id)!, from.dev ?? undefined);
		},
		'POST claim': async (c) => {
			const n = byNote(c);
			const name = str(c.body.name, 100) || cap(n.numbers);
			// Вече влязъл човек само добавя имота.
			if (c.user) {
				const u = c.user;
				const has = new Set(store.residentOf(u.id).filter((r) => r.book === n.id).map((r) => r.unit));
				if (!n.units.every((x) => has.has(x))) store.tx(() => join(c, u, n));
				return k.me(store.user(u.id)!);
			}
			// „Да, това съм аз“ (RG-125): без телефон и ПИН. Второ устройство със същата бележка влиза в същия профил.
			if (c.body.device === true) {
				const u = store.tx(() => {
					const u = store.noteUser(n.id, n.units, kindOf(c.body.kind)) ?? store.addUser(null, cap(n.numbers), null);
					join(c, u, n);
					// Краткото за личните данни е на същия екран.
					if (!u.noticed) store.noticed(u.id);
					return store.user(u.id)!;
				});
				return k.enter(c, u);
			}
			if (str(c.body.email)) {
				const email = str(c.body.email).toLowerCase();
				if (!isEmail(email)) throw fail(400, say.badEmail);
				const url = base();
				if (!mailSettings()) throw fail(503, say.noMail);
				slow(byMail, email);
				byMail.fail(email);
				if (!store.useUnitCode(n.code, CODE_USES)) throw fail(403, say.badNote);
				const u = store.userByEmail(email) ?? store.addUser(email, name, null);
				mailNow(email, n.book.settings.name, { ...say.letter.enter, url: `${url}/login#v-${store.addEntry(u.id, LINK_MINUTES, { book: n.id, units: n.units, kind: kindOf(c.body.kind) })}` });
				return { sent: true };
			}
			const phone = phoneOf(c.body.phone);
			const pin = str(c.body.pin, 20);
			if (!phone) throw fail(400, say.badPhone);
			slow(byPhone, phone);
			let u = store.userByPhone(phone);
			if (u) strong(u);
			// Нов ПИН без стария дава само бележка за всичко, което е в профила. Заключеният ПИН не променя това:
			// иначе десет грешни опита биха отворили чужд профил с която и да е бележка.
			const lives = u ? store.residentOf(u.id) : [];
			const own = lives.length > 0 && lives.every((r) => r.book === n.id && n.units.includes(r.unit));
			if (u && !own) {
				if (u.pin_fails >= PIN_FAILS) throw fail(403, say.phoneLocked);
				// Телефонът вече е на някого: без неговия ПИН кодът не му дава чужд профил.
				if (!(await checkPassword(pin, u.pin))) {
					byPhone.fail(phone);
					throw fail(403, say.phoneTaken);
				}
			} else {
				if (badPin(pin)) throw fail(400, say.badPin);
				const hash = await hashPassword(pin);
				u = store.tx(() => {
					const u = store.userByPhone(phone) ?? store.addUser(null, name, null);
					join(c, u, n);
					store.setPhone(u.id, phone, hash);
					store.endSessions(u.id);
					return u;
				});
				return k.enter(c, store.user(u.id)!);
			}
			const known = u;
			store.tx(() => join(c, known, n));
			return k.enter(c, store.user(known.id)!);
		},

		// ── Екраните на съседа ──
		'GET home': (c) => {
			const u = k.need(c);
			const books = new Map(store.residentOf(u.id).map((r) => [r.book, r.name]));
			return { books: [...books].map(([id, name]) => ({ id, name })), noticed: !!u.noticed, mail: !!u.mail, email: u.email, phone: u.phone, push: keys().pub, mailWorks: !!mailSettings() && !!home() };
		},
		'GET home/:id': (c, id) => {
			return view(mine(c, id), id);
		},
		/** Файл само от споделен документ, от споделен сигнал или от собствен сигнал. */
		'GET home/:id/file': (c, id) => {
			const v = view(mine(c, id), id);
			const key = str(c.query.get('f'));
			const allowed = [...v.docs, ...v.issues].some((x) => x.files.some((f) => fileKey(f) === key));
			const path = allowed ? vault.path(id, key) : null;
			if (!path) throw fail(404, say.noFile);
			return new FileOut(path, key.split('.')[1], str(c.query.get('n'), 120) || key);
		},
		'POST home/:id/files': (c, id) => {
			const ext = str(c.query.get('ext'), 5);
			const ref = IMAGES.includes(ext) ? vault.put(id, c.raw, ext) : null;
			if (!ref) throw fail(415, say.badFile);
			store.uploaded(id, fileKey(ref), k.need(c).id);
			return ref;
		},
		/** Сигнал за повреда: вижда го само домоуправителят, докато не реши да го покаже на всички. */
		'POST home/:id/issue': (c, id) => {
			const m = mine(c, id);
			tooMany(m.user, id);
			const files = Array.isArray(c.body.files) ? c.body.files.slice(0, PHOTOS) : [];
			// Само качено от самия човек: отпечатъкът на документ, който вече не е споделен, не го връща.
			if (!files.every((f) => isRef(f) && store.hasUploaded(id, fileKey(f), m.user.id) && vault.path(id, fileKey(f)))) throw fail(400, say.noFile);
			const { book } = k.bookNow(id);
			const unitId = m.units.includes(str(c.body.unit, 100)) ? str(c.body.unit, 100) : m.units[0];
			const r: Issue = { id: newId('i'), date: todayIso(), title: str(c.body.title), text: str(c.body.text, 2000) || undefined, unitId, from: m.user.id, files: files.map(({ id, ext, size }) => ({ id, ext, size })), state: 'new', steps: [] };
			const op: Op = { t: 'put', c: 'issues', r };
			const err = check(book, op, todayIso());
			if (err) throw fail(409, err);
			const unit = unitLabels(book, [unitId]);
			k.append(id, m.user, [{ op, text: say.issueLog(r.title, unit) }]);
			send(id, { title: say.letter.issue(r.title, unit), body: say.letter.issueBody, mail: `${r.text ? `${r.text}\n\n` : ''}${say.letter.issueBody}`, button: say.letter.open, path: '/app/issues', tag: r.id }, managers(id));
			return view(m, id);
		},
		/** Съседът иска промяна на данните за имота си; влиза чак след „Одобри“ (RG-135). */
		'POST home/:id/details': (c, id) => {
			const m = mine(c, id);
			const unitId = str(c.body.unit, 100);
			const unit = m.units.includes(unitId) ? unitsOf(id).units.find((u) => u.id === unitId) : undefined;
			if (!unit) throw fail(404, say.notFound);
			if (store.asksToday(m.user.id) >= ISSUES_A_DAY) throw fail(429, say.tooMany);
			store.addAsk(id, unitId, m.user.id, JSON.stringify(askData(c.body, unit, m.owned.includes(unitId))));
			const label = unitLabels(k.bookNow(id).book, [unitId]);
			k.note(c, 'role', say.log.asked(label), id);
			send(id, { title: say.letter.ask(label), body: say.letter.askBody, mail: say.letter.askBody, button: say.letter.open, path: '/app/neighbors', tag: `ask-${unitId}` }, managers(id));
			return view(m, id);
		},
		'GET home/:id/year': (c, id) => {
			mine(c, id);
			return yearOf(c, k.bookNow(id).book);
		},
		'GET home/:id/event': (c, id) => eventOf(c, view(mine(c, id), id)),
		'GET home/:id/report': (c, id) => {
			mine(c, id);
			return reportOf(c, k.bookNow(id).book);
		},
		'GET books/:id/as': (c, id) => {
			const { units } = asked(c, id);
			return residentView(full(id), units, todayIso(), units);
		},
		'GET books/:id/asreport': (c, id) => reportOf(c, asked(c, id).book),
		'GET books/:id/asyear': (c, id) => yearOf(c, asked(c, id).book),
		'GET books/:id/asevent': (c, id) => eventOf(c, residentView(full(id), asked(c, id).units, todayIso())),
		'GET books/:id/asks': (c, id) => {
			k.access(c, id);
			return waiting(id);
		},
		'POST books/:id/ask': (c, id) => {
			const { user } = k.access(c, id, true);
			const a = store.ask(id, Number(c.body.id));
			const { book, units } = unitsOf(id);
			const unit = units.find((u) => u.id === a?.unit);
			if (!a || !unit) throw fail(404, say.askGone);
			const { phone, email, note: _, ...state } = JSON.parse(a.data) as AskData;
			const ok = c.body.ok === true;
			const reason = ok ? null : str(c.body.reason, 300) || null;
			const label = unitLabels(book, [unit.id]);
			if (ok) {
				const from = defaultFrom(book, monthOf(todayIso()));
				const patch = diff(unitAt(unit, from), { ...unitAt(unit, from), ...state }, UNIT_STATE);
				const r = { ...changeUnit(unit, patch, from, book.settings.startMonth), ...(phone || email ? { contact: { ...unit.contact, ...(phone ? { phone } : {}), ...(email ? { email } : {}) } } : {}) };
				const op: Op = { t: 'put', c: 'units', r };
				const err = check(book, op, todayIso());
				if (err) throw fail(409, err);
				k.append(id, user, [{ op, text: say.askLog(cap(label), { ...state, contact: !!(phone || email) }, monthLabel(from)) }]);
			}
			// Телефонът и имейлът вече са при контакта на имота; в искането не остават.
			store.decideAsk(a.id, ok, JSON.stringify({ ...state, ...(phone ? { phone: '•' } : {}), ...(email ? { email: '•' } : {}) }), reason);
			k.note(c, 'role', say.log.askDone(label, ok), id);
			send(id, { title: ok ? say.letter.askYes : say.letter.askNo, body: reason ?? label, mail: reason ?? label, button: say.letter.open, path: '/home', tag: `ask-${a.id}` }, [a.user]);
			return waiting(id);
		},
		'POST home/:id/vote': (c, id) => {
			const m = mine(c, id);
			const { user, units } = m;
			const { book } = k.bookNow(id);
			const poll = book.polls.find((p) => p.id === c.body.poll);
			const unitId = str(c.body.unit, 100);
			if (!poll || !units.includes(unitId)) throw fail(404, say.notFound);
			if (!m.owned.includes(unitId)) throw fail(403, say.ownersVote);
			const op: Op = { t: 'put', c: 'votes', r: { id: voteId(poll.id, unitId), pollId: poll.id, unitId, choice: c.body.choice as Choice, date: todayIso() } };
			const err = check(book, op, todayIso());
			if (err) throw fail(409, err);
			k.append(id, user, [{ op, text: say.voted(poll.title, unitLabels(book, [unitId])) }]);
			return view(m, id);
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
					// Първото идва веднага: така човекът вижда, че работи (RG-177).
					if (c.body.hello === true) ring(c.body.sub, { ...say.pushHello, url: '/', tag: 'hello' }, true);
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
					if (isStrong(u)) throw fail(409, say.notManagers);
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
				const email = inviteTo(book.units, u, (x) => people[x.id]?.email);
				if (!isEmail(email) || (only && !only.has(u.id)) || have.has(`${u.id}|${email}`)) continue;
				const g = by.get(email) ?? { units: [], name: '' };
				g.name ||= people[u.id]?.name ?? '';
				g.units.push(u.id);
				by.set(email, g);
			}
			for (const [email, g] of by) {
				const numbers = unitLabels(book, g.units);
				const u = store.userByEmail(email) ?? store.addUser(email, g.name || cap(numbers), null);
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
		/**
		 * Бележки с код: показват се веднъж, за печат. В базата остава само отпечатък.
		 * temp: код за екрана, докато съседът е пред домоуправителя (RG-129). stop: телефонът е изгубен, досегашните устройства спират (RG-126).
		 */
		'POST books/:id/notes': (c, id) => {
			k.access(c, id, true);
			const { book } = k.bookNow(id);
			const only = Array.isArray(c.body.units) ? new Set(c.body.units as string[]) : null;
			const temp = c.body.temp === true;
			const stop = c.body.stop === true;
			if ((temp || stop) && (!only?.size || temp === stop)) throw fail(400, say.badRequest);
			const groups = new Map<string, string[]>();
			for (const u of book.units) if (!only || only.has(u.id)) groups.set(u.owner ?? u.id, [...(groups.get(u.owner ?? u.id) ?? []), u.id]);
			const notes = [...groups.values()].map((units) => ({ units, code: setupCode(8) }));
			if ((temp || stop) && !notes.length) throw fail(404, say.notFound);
			let stopped = 0;
			store.tx(() => {
				// Чужд домоуправител не може да изкара от профила им Администратора и другите управители.
				if (stop) stopped = store.stopDevices(id, notes.flatMap((n) => n.units), isStrong);
				for (const n of notes) store.addUnitCode(id, n.units, n.code.replace('-', ''), temp ? SHOW_MINUTES : CODE_DAYS * 24 * 60, temp);
			});
			const units = unitLabels(book, notes.flatMap((n) => n.units));
			k.note(c, 'role', temp ? say.log.shown(units) : stop ? say.log.stopped(units, stopped) : say.log.notes(notes.length), id);
			return temp ? { notes, minutes: SHOW_MINUTES } : { notes, days: CODE_DAYS, ...(stop ? { stopped } : {}) };
		},
		'POST books/:id/unresident': (c, id) => {
			k.access(c, id, true);
			const r = store.residents(id).find((x) => x.id === c.body.resident);
			if (!r || !store.endResident(id, r.id)) throw fail(404, say.notFound);
			k.note(c, 'role', say.log.unresident(unitLabels(k.bookNow(id).book, [r.unit])), id);
			return {};
		},
		'POST books/:id/residentkind': (c, id) => {
			k.access(c, id, true);
			if (!store.setKind(id, Number(c.body.resident), kindOf(c.body.kind))) throw fail(404, say.notFound);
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
		kit: k,
		/** Дошли са сметки от доставчици: само известие на телефона, защото имейлът вече е в пощата. */
		billsWait: (id: string, n: number) => send(id, { title: say.letter.bills(n), body: say.letter.billsBody, mail: '', button: say.letter.open, path: '/app/expenses', tag: `bills-${id}` }, managers(id)),
		MAX_PHOTO,
		/** Може ли човекът да качи снимка — пита се и се брои, преди да е прочетена. */
		beforePhoto: (c: Ctx, id: string) => {
			const { user } = mine(c, id);
			tooMany(user, id);
			slow(byUpload, user.id);
			byUpload.fail(user.id);
		},
		mailWorks: () => !!mailSettings() && !!home(),
		announce,
		waiting,
		write,
		newManager,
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
