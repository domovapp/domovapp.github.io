/** Базата: един файл SQLite. Историята на всяка книга само се допълва. */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import type { Entry } from '../src/lib/core/ops.ts';
import type { People } from '../src/lib/store/people.ts';

/** Всяка стъпка се изпълнява веднъж. Нова версия на базата = нов ред отдолу; старите не се пипат. */
const MIGRATIONS = [
	`CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT UNIQUE, phone TEXT, name TEXT NOT NULL, pass TEXT, admin INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL) STRICT;
	CREATE TABLE books (id TEXT PRIMARY KEY, name TEXT NOT NULL, people TEXT NOT NULL DEFAULT '{}', rev INTEGER NOT NULL DEFAULT 1, updated TEXT NOT NULL, deleted TEXT) STRICT;
	CREATE TABLE entries (book TEXT NOT NULL REFERENCES books(id), n INTEGER NOT NULL, at TEXT NOT NULL, by TEXT, user TEXT, text TEXT NOT NULL, op TEXT NOT NULL, PRIMARY KEY (book, n)) STRICT, WITHOUT ROWID;
	CREATE TABLE members (id INTEGER PRIMARY KEY, book TEXT NOT NULL REFERENCES books(id), user TEXT NOT NULL REFERENCES users(id), role TEXT NOT NULL, since TEXT NOT NULL, until TEXT) STRICT;
	CREATE INDEX members_user ON members(user);
	CREATE INDEX members_book ON members(book);
	CREATE TABLE sessions (hash TEXT PRIMARY KEY, user TEXT NOT NULL REFERENCES users(id), created TEXT NOT NULL, expires INTEGER NOT NULL, agent TEXT) STRICT;
	CREATE TABLE tokens (hash TEXT PRIMARY KEY, user TEXT NOT NULL REFERENCES users(id), created TEXT NOT NULL, expires INTEGER NOT NULL) STRICT;
	CREATE TABLE log (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, kind TEXT NOT NULL, user TEXT, book TEXT, text TEXT NOT NULL, ip TEXT, admin INTEGER NOT NULL DEFAULT 0) STRICT;
	CREATE INDEX log_book ON log(book);`,
	`ALTER TABLE users ADD COLUMN otp TEXT;
	ALTER TABLE users ADD COLUMN otp_step INTEGER NOT NULL DEFAULT 0;
	CREATE TABLE codes (hash TEXT PRIMARY KEY, user TEXT NOT NULL REFERENCES users(id)) STRICT;`,
	// Съседите (v0.6): вход с телефон и ПИН, връзка с имотите, поща, известия.
	`ALTER TABLE users ADD COLUMN pin TEXT;
	ALTER TABLE users ADD COLUMN pin_fails INTEGER NOT NULL DEFAULT 0;
	ALTER TABLE users ADD COLUMN noticed TEXT;
	ALTER TABLE users ADD COLUMN mail INTEGER NOT NULL DEFAULT 1;
	CREATE UNIQUE INDEX users_phone ON users(phone) WHERE phone IS NOT NULL;
	ALTER TABLE tokens ADD COLUMN data TEXT;
	CREATE TABLE residents (id INTEGER PRIMARY KEY, book TEXT NOT NULL REFERENCES books(id), unit TEXT NOT NULL, user TEXT NOT NULL REFERENCES users(id), since TEXT NOT NULL, until TEXT) STRICT;
	CREATE INDEX residents_user ON residents(user);
	CREATE INDEX residents_book ON residents(book);
	CREATE TABLE unit_codes (hash TEXT PRIMARY KEY, book TEXT NOT NULL REFERENCES books(id), units TEXT NOT NULL, created TEXT NOT NULL, expires INTEGER NOT NULL, uses INTEGER NOT NULL DEFAULT 0) STRICT;
	CREATE TABLE settings (k TEXT PRIMARY KEY, v TEXT NOT NULL) STRICT;
	CREATE TABLE push (endpoint TEXT PRIMARY KEY, user TEXT NOT NULL REFERENCES users(id), p256dh TEXT NOT NULL, auth TEXT NOT NULL, created TEXT NOT NULL) STRICT;
	CREATE TABLE outbox (id INTEGER PRIMARY KEY AUTOINCREMENT, target TEXT NOT NULL, subject TEXT NOT NULL, text TEXT NOT NULL, html TEXT, tries INTEGER NOT NULL DEFAULT 0, next INTEGER NOT NULL DEFAULT 0, error TEXT, created TEXT NOT NULL) STRICT;
	CREATE TABLE sent (k TEXT PRIMARY KEY, at TEXT NOT NULL) STRICT;`,
	// Собственик или наемател; заместник със срок (v0.7).
	`ALTER TABLE residents ADD COLUMN kind TEXT NOT NULL DEFAULT 'owner';
	ALTER TABLE members ADD COLUMN expires TEXT;`,
	// Вход само с бележката (v0.16): кое устройство е сесията и кодове за малко, които не спират бележката.
	`ALTER TABLE sessions ADD COLUMN dev TEXT;
	ALTER TABLE unit_codes ADD COLUMN temp INTEGER NOT NULL DEFAULT 0;`,
	// Съсед иска промяна на данните за имота си (v0.17). Вътре може да има телефон, затова стои извън историята.
	`CREATE TABLE asks (id INTEGER PRIMARY KEY, book TEXT NOT NULL, unit TEXT NOT NULL, user TEXT NOT NULL, at TEXT NOT NULL, data TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'wait', reason TEXT, done TEXT) STRICT;
	CREATE INDEX asks_book ON asks (book, state);`,
	// Сметки от пощата (v0.17): кои доставчици се четат и какво чака домоуправителя.
	`CREATE TABLE senders (id INTEGER PRIMARY KEY, book TEXT NOT NULL, email TEXT NOT NULL, has TEXT NOT NULL DEFAULT '', category TEXT NOT NULL, scope TEXT NOT NULL, iban TEXT, box INTEGER NOT NULL DEFAULT 0, seen INTEGER NOT NULL DEFAULT 0, last TEXT, skipped INTEGER NOT NULL DEFAULT 0) STRICT;
	CREATE TABLE bills (id INTEGER PRIMARY KEY, book TEXT NOT NULL, key TEXT NOT NULL, sender INTEGER NOT NULL, at TEXT NOT NULL, data TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'wait', done TEXT, UNIQUE (book, key)) STRICT;`,
	// Кой какво е качил (v0.17.1): в сигнал влиза само снимка от самия човек.
	`CREATE TABLE uploads (book TEXT NOT NULL, key TEXT NOT NULL, user TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (book, key, user)) STRICT, WITHOUT ROWID;`
];

/** Достъпът важи: не е спрян и срокът на заместника не е минал. */
const NOW_IN = "m.until IS NULL AND (m.expires IS NULL OR m.expires >= date('now', 'localtime'))";

export type Role = 'manager' | 'auditor';
export interface User {
	id: string;
	email: string | null;
	name: string;
	pass: string | null;
	admin: number;
	/** Ключът на втората защита и последният приет код (RG-66). */
	otp: string | null;
	otp_step: number;
	/** Съсед: телефон и отпечатък на ПИН-а, грешни опити поред, кога е видял уведомлението за личните данни. */
	phone: string | null;
	pin: string | null;
	pin_fails: number;
	noticed: string | null;
	/** Иска ли новини по имейл. */
	mail: number;
}
export interface Resident {
	id: number;
	book: string;
	unit: string;
	user: string;
	since: string;
	/** Гласува само собственикът (RG-87). */
	kind: ResidentKind;
}
export type ResidentKind = 'owner' | 'tenant';
export interface ResidentRow extends Resident {
	name: string;
	email: string | null;
	phone: string | null;
	/** Влизал ли е вече. */
	active: number;
	push: number;
	/** На колко устройства е влязъл сега (RG-126). */
	devices: number;
}
export interface AskRow {
	id: number;
	book: string;
	unit: string;
	user: string;
	at: string;
	data: string;
	state: 'wait' | 'yes' | 'no';
	reason: string | null;
}
export interface SenderRow {
	id: number;
	book: string;
	/** Адрес или цял домейн: „@example.com“. */
	email: string;
	/** Само писма, в които пише това: клиентски номер, когато от един адрес идват няколко сметки. */
	has: string;
	category: string;
	scope: string;
	/** Сметката от последната потвърдена фактура. */
	iban: string | null;
	/** Докъде е прочетено: номерацията на кутията и последното писмо. */
	box: number;
	seen: number;
	last: string | null;
	skipped: number;
}
export interface BillRow {
	id: number;
	book: string;
	key: string;
	sender: number;
	at: string;
	data: string;
	state: 'wait' | 'yes' | 'no';
}
export interface Outgoing {
	id: number;
	target: string;
	subject: string;
	text: string;
	html: string | null;
	tries: number;
}
export interface BookRow {
	id: string;
	name: string;
	people: string;
	rev: number;
	updated: string;
}
export interface Member {
	id: number;
	user: string;
	name: string;
	email: string | null;
	role: Role;
	since: string;
	until: string | null;
	/** Последният ден на заместник. */
	expires: string | null;
	/** Поканата още не е приета. */
	pending: number;
	/** Включена втора защита. */
	second: number;
}
export interface LogRow {
	at: string;
	kind: string;
	text: string;
	book: string | null;
	who: string | null;
	admin: number;
}

export const hash = (s: string) => createHash('sha256').update(s).digest('hex');
export const secret = () => randomBytes(32).toString('base64url');
export const newId = (p: string) => p + randomUUID().replace(/-/g, '').slice(0, 16);
const now = () => new Date().toISOString();
const LOG_KEEP = 200_000;
const PAGES_KEEP = 50_000;

export class Store {
	readonly db: DatabaseSync;
	readonly fresh: boolean;

	constructor(dir: string) {
		mkdirSync(dir, { recursive: true });
		this.db = new DatabaseSync(join(dir, 'domovapp.db'));
		this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
		const done = this.version();
		if (done > MIGRATIONS.length) throw new Error('Базата е от по-нова версия на Domovapp Server. Обновете програмата.');
		this.fresh = done === 0;
	}

	version = () => (this.db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
	/** Чакат ли промени по базата. Преди тях се прави архив. */
	outdated = () => this.version() < MIGRATIONS.length;
	migrate() {
		for (let v = this.version(); v < MIGRATIONS.length; v++) this.tx(() => this.db.exec(`${MIGRATIONS[v]}; PRAGMA user_version = ${v + 1};`));
	}

	/** Всичко вътре се записва наведнъж или никак. */
	tx<T>(fn: () => T): T {
		this.db.exec('BEGIN IMMEDIATE');
		try {
			const r = fn();
			this.db.exec('COMMIT');
			return r;
		} catch (e) {
			this.db.exec('ROLLBACK');
			throw e;
		}
	}
	private one = <T>(sql: string, ...p: SQLInputValue[]) => this.db.prepare(sql).get(...p) as T | undefined;
	private all = <T>(sql: string, ...p: SQLInputValue[]) => this.db.prepare(sql).all(...p) as T[];
	private run = (sql: string, ...p: SQLInputValue[]) => this.db.prepare(sql).run(...p);

	// ── Хора ──
	hasUsers = () => !!this.one('SELECT 1 FROM users LIMIT 1');
	user = (id: string) => this.one<User>('SELECT * FROM users WHERE id = ?', id);
	userByEmail = (email: string) => this.one<User>('SELECT * FROM users WHERE email = ?', email);
	userByPhone = (phone: string) => this.one<User>('SELECT * FROM users WHERE phone = ?', phone);
	setPhone = (id: string, phone: string, pin: string) => this.run('UPDATE users SET phone = ?, pin = ?, pin_fails = 0 WHERE id = ?', phone, pin, id);
	setEmail = (id: string, email: string | null) => this.run('UPDATE users SET email = ? WHERE id = ?', email, id);
	pinFailed = (id: string) => this.run('UPDATE users SET pin_fails = pin_fails + 1 WHERE id = ?', id);
	pinPassed = (id: string) => this.run('UPDATE users SET pin_fails = 0 WHERE id = ?', id);
	noticed = (id: string) => this.run('UPDATE users SET noticed = ? WHERE id = ?', now(), id);
	wantsMail = (id: string, on: boolean) => this.run('UPDATE users SET mail = ? WHERE id = ?', on ? 1 : 0, id);
	/** Маха всичко лично; номерът остава само за да не се чупят записите в историята. */
	forget(id: string, name: string): void {
		this.run('UPDATE users SET email = NULL, phone = NULL, pin = NULL, pass = NULL, otp = NULL, name = ? WHERE id = ?', name, id);
		for (const t of ['sessions', 'tokens', 'codes', 'push', 'asks', 'uploads']) this.run(`DELETE FROM ${t} WHERE user = ?`, id);
		this.run('UPDATE residents SET until = ? WHERE user = ? AND until IS NULL', now(), id);
	}
	addUser(email: string | null, name: string, pass: string | null, admin = false): User {
		const id = newId('u');
		this.run('INSERT INTO users (id, email, name, pass, admin, created) VALUES (?, ?, ?, ?, ?, ?)', id, email, name, pass, admin ? 1 : 0, now());
		return this.user(id)!;
	}
	setPassword = (id: string, pass: string) => this.run('UPDATE users SET pass = ? WHERE id = ?', pass, id);
	setOtp(id: string, secret: string | null, codes: string[] = []): void {
		this.run('UPDATE users SET otp = ?, otp_step = 0 WHERE id = ?', secret, id);
		this.run('DELETE FROM codes WHERE user = ?', id);
		for (const c of codes) this.run('INSERT INTO codes VALUES (?, ?)', hash(id + c), id);
	}
	/** Всеки код минава веднъж, дори две заявки да дойдат едновременно. */
	usedStep = (id: string, step: number) => this.run('UPDATE users SET otp_step = ?1 WHERE id = ?2 AND otp_step < ?1', step, id).changes === 1;
	useCode = (id: string, code: string) => this.run('DELETE FROM codes WHERE hash = ? AND user = ?', hash(id + code), id).changes === 1;
	setAdmin = (id: string, on: boolean) => this.run('UPDATE users SET admin = ? WHERE id = ?', on ? 1 : 0, id);
	rename = (id: string, name: string) => this.run('UPDATE users SET name = ? WHERE id = ?', name, id);

	// ── Сесии и връзки. В базата е само отпечатъкът, а не самият ключ. ──
	/** dev: устройството. На iPhone Safari и иконата са две сесии на един телефон. */
	addSession(user: string, days: number, agent: string, dev = newId('d')): string {
		const key = secret();
		this.run('INSERT INTO sessions (hash, user, created, expires, agent, dev) VALUES (?, ?, ?, ?, ?, ?)', hash(key), user, now(), Date.now() + days * 864e5, agent.slice(0, 200), dev);
		return key;
	}
	/** Сесията, от която е тръгнала иконата: ако е спряна, и иконата не отваря нищо. */
	sessionDev = (hashed: string, user: string) => this.one<{ dev: string | null }>('SELECT dev FROM sessions WHERE hash = ? AND user = ? AND expires > ?', hashed, user, Date.now());
	session = (key: string) => this.one<User & { expires: number }>('SELECT u.*, s.expires FROM sessions s JOIN users u ON u.id = s.user WHERE s.hash = ? AND s.expires > ?', hash(key), Date.now());
	extend = (key: string, days: number) => this.run('UPDATE sessions SET expires = ? WHERE hash = ?', Date.now() + days * 864e5, hash(key));
	endSession = (key: string) => this.run('DELETE FROM sessions WHERE hash = ?', hash(key));
	endSessions = (user: string) => this.run('DELETE FROM sessions WHERE user = ?', user);
	/** Връзка за покана или нова парола. Предишните за човека спират да важат. */
	addToken(user: string, days: number): string {
		const key = secret();
		this.run('DELETE FROM tokens WHERE user = ?', user);
		this.run('INSERT INTO tokens (hash, user, created, expires) VALUES (?, ?, ?, ?)', hash(key), user, now(), Date.now() + days * 864e5);
		return key;
	}
	/** Връзка за влизане по имейл: без парола, важи веднъж. data казва какво да стане при отварянето. */
	addEntry(user: string, minutes: number, data: object): string {
		const key = secret();
		this.run('INSERT INTO tokens VALUES (?, ?, ?, ?, ?)', hash(key), user, now(), Date.now() + minutes * 60_000, JSON.stringify(data));
		return key;
	}
	/** Еднократен запис за иконата на iPhone (RG-127). Телефонът може да го поиска няколко пъти, затова се пазят последните. */
	addIcon(user: string, session: string, days: number): string {
		const data = JSON.stringify({ icon: hash(session) });
		this.run('DELETE FROM tokens WHERE user = ?1 AND data = ?2 AND hash NOT IN (SELECT hash FROM tokens WHERE user = ?1 AND data = ?2 ORDER BY expires DESC LIMIT 19)', user, data);
		return this.addEntry(user, days * 24 * 60, { icon: hash(session) });
	}
	entry = (key: string) => this.one<User & { data: string }>('SELECT u.*, t.data FROM tokens t JOIN users u ON u.id = t.user WHERE t.hash = ? AND t.expires > ? AND t.data IS NOT NULL', hash(key), Date.now());
	token = (key: string) => this.one<User>('SELECT u.* FROM tokens t JOIN users u ON u.id = t.user WHERE t.hash = ? AND t.expires > ? AND t.data IS NULL', hash(key), Date.now());
	useToken = (key: string) => this.run('DELETE FROM tokens WHERE hash = ?', hash(key));
	sweep() {
		this.run('DELETE FROM sessions WHERE expires < ?', Date.now());
		this.run('DELETE FROM tokens WHERE expires < ?', Date.now());
		this.run('DELETE FROM unit_codes WHERE expires < ?', Date.now());
		this.run("UPDATE members SET until = expires WHERE until IS NULL AND expires < date('now', 'localtime')");
		this.run("DELETE FROM outbox WHERE created < ?", new Date(Date.now() - 7 * 864e5).toISOString());
		this.run('DELETE FROM uploads WHERE at < ?', new Date(Date.now() - 2 * 864e5).toISOString());
		// Отворените страници са отделно: колкото и да са, не изместват влизанията и промените.
		this.run("DELETE FROM log WHERE kind = 'page' AND id <= (SELECT id FROM log WHERE kind = 'page' ORDER BY id DESC LIMIT 1 OFFSET ?)", PAGES_KEEP);
		this.run("DELETE FROM log WHERE kind <> 'page' AND id <= (SELECT id FROM log WHERE kind <> 'page' ORDER BY id DESC LIMIT 1 OFFSET ?)", LOG_KEEP);
	}

	// ── Книги ──
	books = (user: User) =>
		this.all<{ id: string; name: string; updated: string; role: Role | null }>(
			`SELECT b.id, b.name, b.updated, (SELECT role FROM members m WHERE m.book = b.id AND m.user = ?1 AND ${NOW_IN} ORDER BY role DESC LIMIT 1) role
			 FROM books b WHERE b.deleted IS NULL AND (?2 = 1 OR EXISTS (SELECT 1 FROM members m WHERE m.book = b.id AND m.user = ?1 AND ${NOW_IN})) ORDER BY b.updated DESC`,
			user.id,
			user.admin
		);
	book = (id: string) => this.one<BookRow>('SELECT * FROM books WHERE id = ? AND deleted IS NULL', id);
	bookIds = () => this.all<{ id: string }>('SELECT id FROM books WHERE deleted IS NULL').map((b) => b.id);
	/** Предишните книги със същия номер: заменени от архив или изтрити. Файловете им са в същата папка. */
	retired = (id: string) => this.all<{ id: string }>("SELECT id FROM books WHERE id GLOB ? || '~*'", id).map((b) => b.id);
	taken = (id: string) => !!this.one('SELECT 1 FROM books WHERE id = ?', id);
	/** after: само записите след този номер. */
	entries = (book: string, after = 0): Entry[] =>
		this.all<{ n: number; at: string; by: string | null; text: string; op: string; who: string | null }>('SELECT e.n, e.at, e.by, e.text, e.op, u.name who FROM entries e LEFT JOIN users u ON u.id = e.user WHERE book = ? AND n > ? ORDER BY n', book, after).map((e) => ({
			n: e.n,
			at: e.at,
			text: e.text,
			...(e.by === 'admin' ? { by: 'admin' as const } : {}),
			...(e.who ? { who: e.who } : {}),
			op: JSON.parse(e.op)
		}));
	addBook(id: string, name: string, people: People): void {
		this.run('INSERT INTO books (id, name, people, updated) VALUES (?, ?, ?, ?)', id, name, JSON.stringify(people), now());
	}
	/** Освобождава номера: старата книга остава под друг номер, изтрита. */
	retire(id: string): void {
		const old = `${id}~${Date.now()}`;
		this.run('INSERT INTO books SELECT ?, name, people, rev, updated, ? FROM books WHERE id = ?', old, now(), id);
		for (const t of ['entries', 'members', 'residents', 'unit_codes']) this.run(`UPDATE ${t} SET book = ? WHERE book = ?`, old, id);
		this.run('DELETE FROM books WHERE id = ?', id);
	}
	addEntries(book: string, list: Entry[], user: string | null): void {
		const st = this.db.prepare('INSERT INTO entries (book, n, at, by, user, text, op) VALUES (?, ?, ?, ?, ?, ?, ?)');
		for (const e of list) st.run(book, e.n, e.at, e.by ?? null, user, e.text, JSON.stringify(e.op));
	}
	touch = (id: string, name: string, people: People, at: string) => this.run('UPDATE books SET name = ?, people = ?, updated = ?, rev = rev + 1 WHERE id = ?', name, JSON.stringify(people), at, id);
	remove = (id: string) => this.run('UPDATE books SET deleted = ? WHERE id = ?', now(), id);

	// ── Достъп ──
	role = (book: string, user: string) => this.one<{ role: Role }>(`SELECT role FROM members m WHERE book = ? AND user = ? AND ${NOW_IN} ORDER BY role DESC`, book, user)?.role;
	/** Кой може да обновява сървъра: казва се на управителите без тези права. */
	adminNames = () => (this.db.prepare('SELECT name FROM users WHERE admin = 1 AND pass IS NOT NULL ORDER BY created LIMIT 3').all() as Array<{ name: string }>).map((x) => x.name);
	managesAny = (user: string) => !!this.one(`SELECT 1 FROM members m WHERE user = ? AND role = 'manager' AND ${NOW_IN}`, user);
	/** Каквато и да е роля: и контрольорът вижда имената и телефоните на всички. */
	seesAny = (user: string) => !!this.one(`SELECT 1 FROM members m WHERE user = ? AND ${NOW_IN}`, user);
	members = (book: string) =>
		this.all<Member>('SELECT m.id, m.user, u.name, u.email, m.role, m.since, m.until, m.expires, u.pass IS NULL pending, u.otp IS NOT NULL second FROM members m JOIN users u ON u.id = m.user WHERE m.book = ? ORDER BY m.until IS NOT NULL, m.id', book);
	/** expires: последният ден на заместник (RG-88). */
	addMember = (book: string, user: string, role: Role, expires: string | null = null) => this.run('INSERT INTO members (book, user, role, since, expires) VALUES (?, ?, ?, ?, ?)', book, user, role, now(), expires);
	/** null — без срок: заместникът става домоуправител. */
	setExpires = (id: number, expires: string | null) => this.run('UPDATE members SET expires = ? WHERE id = ? AND until IS NULL', expires, id);
	endMember = (id: number) => this.run('UPDATE members SET until = ? WHERE id = ? AND until IS NULL', now(), id);

	// ── Съседи ──
	residentOf = (user: string) => this.all<Resident & { name: string }>('SELECT r.*, b.name FROM residents r JOIN books b ON b.id = r.book WHERE r.user = ? AND r.until IS NULL AND b.deleted IS NULL ORDER BY r.id', user);
	residents = (book: string) =>
		this.all<ResidentRow>(
			`SELECT r.id, r.book, r.unit, r.user, r.since, r.kind, u.name, u.email, u.phone, (u.noticed IS NOT NULL) active, (SELECT count(*) FROM push p WHERE p.user = u.id) push,
			 (SELECT count(DISTINCT coalesce(s.dev, s.hash)) FROM sessions s WHERE s.user = u.id AND s.expires > ?2) devices
			 FROM residents r JOIN users u ON u.id = r.user WHERE r.book = ?1 AND r.until IS NULL ORDER BY r.id`,
			book,
			Date.now()
		);
	/**
	 * Профилът, направен от бележка за същите имоти (RG-125): без телефон, имейл и парола и без нищо извън тях.
	 * Така второто устройство влиза в него, а чужд или личен профил не се отваря с бележка.
	 */
	noteUser(book: string, units: string[], kind: ResidentKind): User | undefined {
		return this.all<User>('SELECT DISTINCT u.* FROM residents r JOIN users u ON u.id = r.user WHERE r.book = ? AND r.kind = ? AND r.until IS NULL AND u.email IS NULL AND u.phone IS NULL AND u.pass IS NULL ORDER BY u.created, u.id', book, kind).find((u) =>
			this.all<Resident>('SELECT * FROM residents WHERE user = ? AND until IS NULL', u.id).every((r) => r.book === book && r.kind === kind && units.includes(r.unit))
		);
	}
	setKind = (book: string, id: number, kind: ResidentKind) => this.run('UPDATE residents SET kind = ? WHERE id = ? AND book = ? AND until IS NULL', kind, id, book).changes === 1;
	addResident(book: string, unit: string, user: string, kind: ResidentKind = 'owner'): void {
		if (!this.one('SELECT 1 FROM residents WHERE book = ? AND unit = ? AND user = ? AND until IS NULL', book, unit, user)) this.run('INSERT INTO residents (book, unit, user, since, kind) VALUES (?, ?, ?, ?, ?)', book, unit, user, now(), kind);
	}
	endResident = (book: string, id: number) => this.run('UPDATE residents SET until = ? WHERE id = ? AND book = ? AND until IS NULL', now(), id, book).changes === 1;
	/** Нов код за имотите на една бележка. Старите им кодове спират; кодът за малко (temp) спира само предишния такъв. */
	addUnitCode(book: string, units: string[], code: string, minutes: number, temp = false): void {
		const list = JSON.stringify(units);
		this.run(`DELETE FROM unit_codes WHERE book = ? AND units = ?${temp ? ' AND temp = 1' : ''}`, book, list);
		this.run('INSERT INTO unit_codes (hash, book, units, created, expires, temp) VALUES (?, ?, ?, ?, ?, ?)', hash(code), book, list, now(), Date.now() + minutes * 60_000, temp ? 1 : 0);
	}
	/** Изгубен телефон (RG-126): всички кодове за тези имоти, влезлите устройства и известията им спират. Връща колко устройства са били. */
	stopDevices(book: string, units: string[], keep: (u: User) => boolean): number {
		for (const u of units) this.run('DELETE FROM unit_codes WHERE book = ? AND units LIKE ?', book, `%${JSON.stringify(u)}%`);
		let n = 0;
		for (const r of new Map(this.residents(book).filter((r) => units.includes(r.unit)).map((r) => [r.user, r])).values()) {
			if (keep(this.user(r.user)!)) continue;
			n += r.devices;
			for (const t of ['sessions', 'tokens', 'push']) this.run(`DELETE FROM ${t} WHERE user = ?`, r.user);
		}
		return n;
	}
	unitCode = (code: string, uses: number) => this.one<{ book: string; units: string }>('SELECT c.book, c.units FROM unit_codes c JOIN books b ON b.id = c.book WHERE c.hash = ? AND c.expires > ? AND c.uses < ? AND b.deleted IS NULL', hash(code), Date.now(), uses);
	uploaded = (book: string, key: string, user: string) => this.run('INSERT OR REPLACE INTO uploads VALUES (?, ?, ?, ?)', book, key, user, now());
	hasUploaded = (book: string, key: string, user: string) => !!this.one('SELECT 1 FROM uploads WHERE book = ? AND key = ? AND user = ?', book, key, user);
	// ── Искания за промяна на данните (RG-135) ──
	/** Новото искане за имота измества чакащото от същия човек. */
	addAsk(book: string, unit: string, user: string, data: string): void {
		this.run("DELETE FROM asks WHERE book = ? AND unit = ? AND user = ? AND state = 'wait'", book, unit, user);
		this.run('INSERT INTO asks (book, unit, user, at, data) VALUES (?, ?, ?, ?, ?)', book, unit, user, now(), data);
	}
	asksToday = (user: string) => this.one<{ n: number }>('SELECT count(*) n FROM asks WHERE user = ? AND at > ?', user, new Date(Date.now() - 864e5).toISOString())!.n;
	waiting = (book: string) => this.all<AskRow & { name: string }>("SELECT a.*, u.name FROM asks a JOIN users u ON u.id = a.user WHERE a.book = ? AND a.state = 'wait' AND EXISTS (SELECT 1 FROM residents r WHERE r.book = a.book AND r.unit = a.unit AND r.user = a.user AND r.until IS NULL) ORDER BY a.id", book);
	/** Последното искане на човека за всеки негов имот. */
	asksBy = (book: string, user: string) => this.all<AskRow>('SELECT * FROM asks WHERE id IN (SELECT max(id) FROM asks WHERE book = ? AND user = ? GROUP BY unit) ORDER BY id', book, user);
	ask = (book: string, id: number) => this.one<AskRow>("SELECT * FROM asks WHERE book = ? AND id = ? AND state = 'wait'", book, id);
	/** Щом е решено, телефонът и имейлът в искането вече не трябват. */
	decideAsk(id: number, ok: boolean, data: string, reason: string | null): void {
		this.run('UPDATE asks SET state = ?, data = ?, reason = ?, done = ? WHERE id = ?', ok ? 'yes' : 'no', data, reason, now(), id);
	}
	// ── Сметки от пощата (RG-139) ──
	senders = (book: string) => this.all<SenderRow>('SELECT * FROM senders WHERE book = ? ORDER BY id', book);
	/** Нов доставчик или промяна. При промяна пощата се чете пак отначало: вече решените писма не се връщат. */
	saveSender(book: string, id: number | null, s: { email: string; has: string; category: string; scope: string }): void {
		if (id === null) this.run('INSERT INTO senders (book, email, has, category, scope) VALUES (?, ?, ?, ?, ?)', book, s.email, s.has, s.category, s.scope);
		else this.run('UPDATE senders SET email = ?, has = ?, category = ?, scope = ?, box = 0, seen = 0, skipped = 0, iban = CASE WHEN email = ?1 THEN iban END WHERE id = ? AND book = ?', s.email, s.has, s.category, s.scope, id, book);
	}
	dropSender(book: string, id: number): void {
		this.run("DELETE FROM bills WHERE book = ? AND sender = ? AND state = 'wait'", book, id);
		this.run('DELETE FROM senders WHERE book = ? AND id = ?', book, id);
	}
	readTo = (id: number, box: number, seen: number, last: string | null, skipped: number) => this.run('UPDATE senders SET box = ?, seen = ?, last = coalesce(?, last), skipped = skipped + ? WHERE id = ?', box, seen, last, skipped, id);
	/** false — писмото вече е било тук. */
	addBill = (book: string, key: string, sender: number, at: string, data: string) => this.run('INSERT OR IGNORE INTO bills (book, key, sender, at, data) VALUES (?, ?, ?, ?, ?)', book, key, sender, at, data).changes === 1;
	hasBill = (book: string, key: string) => !!this.one('SELECT 1 FROM bills WHERE book = ? AND key = ?', book, key);
	bills = (book: string) => this.all<BillRow>("SELECT * FROM bills WHERE book = ? AND state = 'wait' ORDER BY at, id", book);
	bill = (book: string, id: number) => this.one<BillRow>("SELECT * FROM bills WHERE book = ? AND id = ? AND state = 'wait'", book, id);
	/** Решено: от писмото остава само отпечатъкът, за да не се предложи пак. */
	decideBill(b: BillRow, ok: boolean, iban?: string): void {
		this.run("UPDATE bills SET state = ?, data = '{}', done = ? WHERE id = ?", ok ? 'yes' : 'no', now(), b.id);
		if (ok && iban) this.run('UPDATE senders SET iban = ? WHERE id = ?', iban, b.sender);
	}

	/** Имотът е на друг: достъпът на досегашните съседи, кодовете и чакащите връзки за него спират. Връща колко души са били. */
	freeUnit(book: string, unit: string): number {
		const like = `%${JSON.stringify(unit)}%`;
		this.run('DELETE FROM unit_codes WHERE book = ? AND units LIKE ?', book, like);
		this.run('DELETE FROM tokens WHERE data LIKE ?', like);
		this.run('DELETE FROM asks WHERE book = ? AND unit = ?', book, unit);
		return Number(this.run('UPDATE residents SET until = ? WHERE book = ? AND unit = ? AND until IS NULL', now(), book, unit).changes);
	}
	/** false — междувременно кодът е изчерпан, спрян или е изтекъл. */
	useUnitCode = (code: string, uses: number) => this.run('UPDATE unit_codes SET uses = uses + 1 WHERE hash = ? AND uses < ? AND expires > ?', hash(code), uses, Date.now()).changes === 1;

	// ── Настройки, поща и известия ──
	setting = <T>(k: string): T | undefined => {
		const v = this.one<{ v: string }>('SELECT v FROM settings WHERE k = ?', k)?.v;
		return v === undefined ? undefined : (JSON.parse(v) as T);
	};
	set = (k: string, v: unknown) => this.run('INSERT INTO settings VALUES (?1, ?2) ON CONFLICT (k) DO UPDATE SET v = ?2', k, JSON.stringify(v));
	queue = (m: { to: string; subject: string; text: string; html?: string }) => this.run('INSERT INTO outbox (target, subject, text, html, created) VALUES (?, ?, ?, ?, ?)', m.to, m.subject, m.text, m.html ?? null, now());
	due = () => this.one<Outgoing>('SELECT * FROM outbox WHERE next <= ? AND tries < 6 ORDER BY id LIMIT 1', Date.now());
	mailed = (id: number) => this.run('DELETE FROM outbox WHERE id = ?', id);
	mailFailed = (id: number, tries: number, error: string) => this.run('UPDATE outbox SET tries = ?, next = ?, error = ? WHERE id = ?', tries, Date.now() + 5 * 60_000 * 3 ** (tries - 1), error.slice(0, 500), id);
	stuck = () => this.one<{ n: number; error: string | null }>('SELECT count(*) n, max(error) error FROM outbox WHERE tries > 0')!;
	/** true — първият път. Така напомняне и известие не тръгват два пъти. */
	once = (k: string) => this.run('INSERT OR IGNORE INTO sent VALUES (?, ?)', k, now()).changes === 1;
	subscriptions = (user: string) => this.all<{ endpoint: string; p256dh: string; auth: string }>('SELECT endpoint, p256dh, auth FROM push WHERE user = ?', user);
	subscribe = (user: string, s: { endpoint: string; p256dh: string; auth: string }) =>
		this.run('INSERT INTO push VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT (endpoint) DO UPDATE SET user = ?2, p256dh = ?3, auth = ?4', s.endpoint, user, s.p256dh, s.auth, now());
	unsubscribe = (endpoint: string, user?: string) => (user ? this.run('DELETE FROM push WHERE endpoint = ? AND user = ?', endpoint, user) : this.run('DELETE FROM push WHERE endpoint = ?', endpoint));

	// ── Лог ──
	log(kind: string, text: string, x: { user?: string; book?: string; ip?: string; admin?: boolean } = {}): void {
		this.run('INSERT INTO log (at, kind, user, book, text, ip, admin) VALUES (?, ?, ?, ?, ?, ?, ?)', now(), kind, x.user ?? null, x.book ?? null, text.slice(0, 2000), x.ip ?? null, x.admin ? 1 : 0);
	}
	readLog = (book: string, limit = 20_000) =>
		this.all<LogRow>('SELECT * FROM (SELECT l.id, l.at, l.kind, l.text, l.book, l.admin, u.name who FROM log l LEFT JOIN users u ON u.id = l.user WHERE l.book IS NULL OR l.book = ? ORDER BY l.id DESC LIMIT ?) ORDER BY id', book, limit);
	/**
	 * Грешни опити за вход с имейла на човека, от адреси, от които той никога не е влизал, след последната смяна на паролата.
	 * code — колко пъти вторият код е бил грешен, тоест паролата е била вярна.
	 */
	strangers(user: string, wrong: string[], code: string, changed: string[], from: string): { tries: number; code: number; last: string | null } {
		const marks = (l: unknown[]) => l.map(() => '?').join(',');
		const since = this.one<{ at: string | null }>(`SELECT max(at) at FROM log WHERE user = ? AND kind = 'role' AND text IN (${marks(changed)})`, user, ...changed)?.at;
		const r = this.one<{ tries: number; code: number | null; last: string | null }>(
			`SELECT count(*) tries, sum(text = ?) code, max(at) last FROM log WHERE kind = 'refused' AND at > ? AND text IN (${marks([...wrong, code])})
			AND ip IS NOT NULL AND ip NOT IN (SELECT ip FROM log WHERE user = ? AND kind IN ('role', 'app') AND ip IS NOT NULL)`,
			code, since && since > from ? since : from, ...wrong, code, user)!;
		return { tries: r.tries, code: r.code ?? 0, last: r.last };
	}
	clearLog = () => this.run('DELETE FROM log');

	/** Цяло копие на базата, докато тя работи. */
	copyTo(path: string): void {
		this.db.exec(`VACUUM INTO '${path.replace(/'/g, "''")}'`);
	}
	close = () => this.db.close();
}
