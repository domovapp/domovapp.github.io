/**
 * Сметки от доставчици по пощата (RG-139…RG-141). Сървърът чете кутията на сградата, само писмата от
 * доставчиците, които администраторът е добавил, и предлага сметка. Нищо не влиза без домоуправителя.
 */
import { createHash } from 'node:crypto';
import { readBill } from '../src/lib/core/bill.ts';
import { matches } from '../src/lib/core/files.ts';
import type { Book, FileRef, Scope } from '../src/lib/core/types.ts';
import type { BillRow, SenderRow } from './db.ts';
import { Imap, imapHost, type Box } from './imap.ts';
import type { MailSettings } from './mail.ts';
import { readLetter, type Attached, type Letter } from './mime.ts';
import { pdfText } from './pdf.ts';
import type { Ctx, Kit } from './residents.ts';
import { say } from './texts.ts';

/** Каквото е прочетено от писмото. */
interface BillData {
	from: string;
	name: string;
	subject: string;
	files: FileRef[];
	amount?: number;
	sure?: boolean;
	doc?: string;
	iban?: string;
	/** Пощата е потвърдила подателя. null — не казва. */
	proven: boolean | null;
	/** Писмото е прекалено голямо и не е свалено. */
	big?: true;
}
/** Адресът за четене, ако не се познава от този за пращане. */
interface BoxHost {
	/** За коя настройка на пощата е. */
	smtp: string;
	host: string;
	port: number;
}
interface State {
	at?: string;
	error?: string;
}
const DAYS = 60;
const MOST = 40;
const MAX_LETTER = 25 * 1024 * 1024;
const SMALL_PICTURE = 15 * 1024;
const EVERY = 25 * 60_000;
const SENDER = /^(?:[a-z0-9._%+-]+)?@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/;

const str = (v: unknown, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
/** „4100 123 456“ и „4100123456“ са един и същ клиентски номер. */
const squash = (s: string) => s.toLowerCase().replace(/[\s\u00a0.\-/]/g, '');

/** Фактурите в писмото: PDF, а ако няма — снимки, без логата и подписите. */
function papers(all: Attached[]): Array<{ ext: string; bytes: Buffer }> {
	const pdf = all.filter((f) => matches(f.bytes, 'pdf')).map((f) => ({ ext: 'pdf', bytes: f.bytes }));
	if (pdf.length) return pdf.slice(0, 5);
	return all.flatMap((f) => (f.inline || f.bytes.length < SMALL_PICTURE ? [] : ['jpg', 'png', 'webp'].filter((ext) => matches(f.bytes, ext)).map((ext) => ({ ext, bytes: f.bytes })))).slice(0, 5);
}

/** Счупено писмо не бива да спре четенето на останалите. */
function open(raw: Buffer): Letter | null {
	try {
		return readLetter(raw);
	} catch {
		return null;
	}
}

export function bills(k: Kit, tellManagers: (book: string, n: number) => void) {
	const { store, vault, fail } = k;
	const mail = () => store.setting<MailSettings>('mail');
	const boxOf = (): Box | null => {
		const s = mail();
		if (!s) return null;
		const own = store.setting<BoxHost>('imap');
		return { ...(own?.smtp === s.host ? { host: own.host, port: own.port } : { host: imapHost(s.host), port: 993 }), user: s.user, pass: s.pass };
	};
	const state = () => store.setting<State>('billbox') ?? {};

	/** Едно писмо за един доставчик. false — не е за него. */
	function take(book: string, s: SenderRow, letter: Letter, raw: Buffer, at: string): boolean {
		const found = papers(letter.files).map((f) => ({ ...f, text: f.ext === 'pdf' ? pdfText(f.bytes) : '' }));
		const body = `${letter.subject}\n${letter.text}`;
		const has = squash(s.has);
		const mine = has ? found.filter((f) => squash(f.text).includes(has)) : [];
		if (has && !mine.length && !squash(body).includes(has)) return false;
		// Няколко фактури в едно писмо: само тази с търсения номер.
		const use = mine.length ? mine : found;
		const key = createHash('sha256').update(letter.id || raw).update(`|${s.email}|${has}`).digest('hex').slice(0, 24);
		if (store.hasBill(book, key)) return true;
		const reads = [...use.map((f) => readBill(f.text)), readBill(body)];
		const first = <T extends 'doc' | 'iban'>(p: T) => reads.find((r) => r[p])?.[p];
		const sum = reads.find((r) => r.amount && r.sure) ?? reads.find((r) => r.amount);
		const files = use.map((f) => vault.put(book, f.bytes, f.ext)).filter((f): f is FileRef => !!f);
		const data: BillData = { from: letter.from, name: letter.fromName.slice(0, 100), subject: letter.subject.slice(0, 200), files, amount: sum?.amount, sure: sum?.sure || undefined, doc: first('doc'), iban: first('iban'), proven: letter.proven, ...(raw.length ? {} : { big: true as const }) };
		store.addBill(book, key, s.id, at, JSON.stringify(data));
		return true;
	}

	let running: Promise<void> | null = null;
	let last = 0;
	/** Чете кутията. Никога не хвърля: причината остава на екрана при доставчиците. */
	function check(): Promise<void> {
		running ??= run().finally(() => {
			running = null;
			last = Date.now();
		});
		return running;
	}
	async function run(): Promise<void> {
		const box = boxOf();
		const books = store.bookIds().map((id) => ({ id, senders: store.senders(id) })).filter((b) => b.senders.length);
		if (!box || !books.length) return;
		const was = state().error;
		try {
			const c = await Imap.open(box);
			try {
				const validity = await c.inbox();
				const since = new Date(Date.now() - DAYS * 864e5);
				for (const { id, senders } of books) {
					const before = store.bills(id).length;
					for (const s of senders) {
						let seen = s.box === validity ? s.seen : 0;
						for (const uid of (await c.from(s.email, since, seen)).slice(0, MOST)) {
							const big = (await c.size(uid)) > MAX_LETTER;
							const raw = await c.read(uid, big);
							seen = uid;
							const letter = raw && open(raw);
							// Търсенето в пощата гледа и името на подателя; тук важи само адресът.
							const his = !!letter && (s.email[0] === '@' ? letter.from.endsWith(s.email) : letter.from === s.email);
							const sent = letter ? new Date(letter.date) : new Date(NaN);
							const at = (Number.isNaN(sent.getTime()) || sent.getTime() > Date.now() ? new Date() : sent).toISOString();
							const ok = his && take(id, s, letter, big ? Buffer.alloc(0) : raw, at);
							store.readTo(s.id, validity, uid, ok ? at : null, his && !ok ? 1 : 0);
						}
						if (seen === 0 || s.box !== validity) store.readTo(s.id, validity, seen, null, 0);
					}
					const n = store.bills(id).length - before;
					if (n > 0) tellManagers(id, n);
				}
			} finally {
				await c.close();
			}
			store.set('billbox', { at: new Date().toISOString() } satisfies State);
		} catch (e) {
			const error = (e as Error).message;
			store.set('billbox', { at: new Date().toISOString(), error } satisfies State);
			if (error !== was) store.log('error', say.log.billBox(error));
		}
	}

	/** Екранът: предложените сметки, а при тях — всичко, което трябва да се провери преди плащане. */
	function view(c: Ctx, id: string) {
		const u = k.need(c);
		const { book } = k.bookNow(id);
		const senders = store.senders(id);
		const s = mail();
		const box = boxOf();
		const st = state();
		return {
			ready: !!s,
			admin: !!u.admin,
			// Адресът на кутията и грешките ѝ са за администратора: тя може да е обща за няколко сгради.
			...(u.admin && s && box ? { box: { user: s.user, host: box.host, port: box.port, at: st.at, error: st.error } } : {}),
			senders: senders.map((x) => ({ id: x.id, email: x.email, has: x.has, category: x.category, scope: JSON.parse(x.scope) as Scope, last: x.last, skipped: x.skipped })),
			list: store.bills(id).map((b) => {
				const d = JSON.parse(b.data) as BillData;
				const from = senders.find((x) => x.id === b.sender);
				const same = d.doc ? book.expenses.find((e) => e.doc === d.doc) : undefined;
				return { id: b.id, key: b.key, at: b.at, category: from?.category, scope: from ? (JSON.parse(from.scope) as Scope) : undefined, ...d, was: from?.iban && d.iban && from.iban !== d.iban ? from.iban : undefined, same: same?.month };
			})
		};
	}
	function senderOf(b: Record<string, unknown>, book: Book) {
		const email = str(b.email).toLowerCase();
		if (!SENDER.test(email)) throw fail(400, say.bills.badSender);
		const category = str(b.category, 100);
		if (!book.categories.some((x) => x.id === category)) throw fail(400, say.bills.needCategory);
		const s = b.scope as Scope | undefined;
		const ok = s?.level === 'building' ? book.buildings.some((x) => x.id === s.id) : s?.level === 'entrance' ? book.entrances.some((x) => x.id === s.id) : true;
		if (!ok) throw fail(400, say.badRequest);
		const scope: Scope = s?.level === 'building' || s?.level === 'entrance' ? { level: s.level, id: s.id } : { level: 'all' };
		return { email, has: str(b.has, 60), category, scope: JSON.stringify(scope) };
	}

	type Handler = (c: Ctx, id: string) => unknown | Promise<unknown>;
	const routes: Record<string, Handler> = {
		'GET books/:id/bills': (c, id) => {
			k.access(c, id);
			return view(c, id);
		},
		/**
		 * Кои писма се четат, решава само администраторът: кутията е негова и може да е обща за няколко сгради.
		 * Първо се опитва връзката: доставчик, чиято поща не се чете, не се записва.
		 */
		'POST books/:id/sender': async (c, id) => {
			k.access(c, id, true);
			k.needAdmin(c);
			const s = mail();
			if (!s) throw fail(400, say.bills.noMailbox);
			const old = store.senders(id).find((x) => x.id === Number(c.body.id));
			if (c.body.id !== undefined && !old) throw fail(404, say.notFound);
			if (c.body.gone === true && old) {
				store.dropSender(id, old.id);
				k.note(c, 'role', say.log.senderGone(old.email), id, true);
				return view(c, id);
			}
			const next = senderOf(c.body, k.bookNow(id).book);
			const host = str(c.body.host).toLowerCase();
			const port = Number(c.body.port ?? 993);
			if (host && (!/^[a-z0-9.-]+$/.test(host) || !Number.isInteger(port) || port < 1 || port > 65535)) throw fail(400, say.mail.badHost);
			const box = { ...boxOf()!, ...(host ? { host, port } : {}) };
			try {
				const t = await Imap.open(box, 15_000);
				await t.inbox().finally(() => t.close());
			} catch (e) {
				throw fail(502, say.bills.noBox(box.host, (e as Error).message));
			}
			if (host) store.set('imap', { smtp: s.host, host, port } satisfies BoxHost);
			store.saveSender(id, old?.id ?? null, next);
			k.note(c, 'role', say.log.sender(next.email), id, true);
			await running;
			await check();
			return view(c, id);
		},
		'POST books/:id/billcheck': async (c, id) => {
			k.access(c, id, true);
			if (!mail()) throw fail(400, say.bills.noMailbox);
			// Две натискания поред не отварят пощата два пъти.
			if (running || Date.now() - last > 5000) await check();
			return view(c, id);
		},
		/** Решението на домоуправителя. Самата сметка вече е записана в книгата от приложението, с файла. */
		'POST books/:id/bill': (c, id) => {
			k.access(c, id, true);
			const b = store.bill(id, Number(c.body.id));
			if (b) {
				const ok = c.body.ok === true;
				if (ok && !k.bookNow(id).book.expenses.some((e) => e.id === expenseId(b))) throw fail(409, say.bills.notSaved);
				store.decideBill(b, ok, (JSON.parse(b.data) as BillData).iban);
			}
			return view(c, id);
		}
	};
	const expenseId = (b: BillRow) => `xm-${b.key}`;

	return {
		routes,
		/** Файловете на чакащите сметки не се чистят през нощта. */
		files: (id: string) => store.bills(id).flatMap((b) => (JSON.parse(b.data) as BillData).files),
		check,
		tick: () => {
			if (Date.now() - last > EVERY) void check();
		}
	};
}
export type Bills = ReturnType<typeof bills>;
