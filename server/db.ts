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
	CREATE TABLE codes (hash TEXT PRIMARY KEY, user TEXT NOT NULL REFERENCES users(id)) STRICT;`
];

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
	addUser(email: string, name: string, pass: string | null, admin = false): User {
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
	rename = (id: string, name: string) => this.run('UPDATE users SET name = ? WHERE id = ?', name, id);

	// ── Сесии и връзки. В базата е само отпечатъкът, а не самият ключ. ──
	addSession(user: string, days: number, agent: string): string {
		const key = secret();
		this.run('INSERT INTO sessions VALUES (?, ?, ?, ?, ?)', hash(key), user, now(), Date.now() + days * 864e5, agent.slice(0, 200));
		return key;
	}
	session = (key: string) => this.one<User & { expires: number }>('SELECT u.*, s.expires FROM sessions s JOIN users u ON u.id = s.user WHERE s.hash = ? AND s.expires > ?', hash(key), Date.now());
	extend = (key: string, days: number) => this.run('UPDATE sessions SET expires = ? WHERE hash = ?', Date.now() + days * 864e5, hash(key));
	endSession = (key: string) => this.run('DELETE FROM sessions WHERE hash = ?', hash(key));
	endSessions = (user: string) => this.run('DELETE FROM sessions WHERE user = ?', user);
	/** Връзка за покана или нова парола. Предишните за човека спират да важат. */
	addToken(user: string, days: number): string {
		const key = secret();
		this.run('DELETE FROM tokens WHERE user = ?', user);
		this.run('INSERT INTO tokens VALUES (?, ?, ?, ?)', hash(key), user, now(), Date.now() + days * 864e5);
		return key;
	}
	token = (key: string) => this.one<User>('SELECT u.* FROM tokens t JOIN users u ON u.id = t.user WHERE t.hash = ? AND t.expires > ?', hash(key), Date.now());
	useToken = (key: string) => this.run('DELETE FROM tokens WHERE hash = ?', hash(key));
	sweep() {
		this.run('DELETE FROM sessions WHERE expires < ?', Date.now());
		this.run('DELETE FROM tokens WHERE expires < ?', Date.now());
		this.run('DELETE FROM log WHERE id <= (SELECT max(id) FROM log) - ?', LOG_KEEP);
	}

	// ── Книги ──
	books = (user: User) =>
		this.all<{ id: string; name: string; updated: string; role: Role | null }>(
			`SELECT b.id, b.name, b.updated, (SELECT role FROM members m WHERE m.book = b.id AND m.user = ?1 AND m.until IS NULL ORDER BY role DESC LIMIT 1) role
			 FROM books b WHERE b.deleted IS NULL AND (?2 = 1 OR EXISTS (SELECT 1 FROM members m WHERE m.book = b.id AND m.user = ?1 AND m.until IS NULL)) ORDER BY b.updated DESC`,
			user.id,
			user.admin
		);
	book = (id: string) => this.one<BookRow>('SELECT * FROM books WHERE id = ? AND deleted IS NULL', id);
	taken = (id: string) => !!this.one('SELECT 1 FROM books WHERE id = ?', id);
	entries = (book: string): Entry[] =>
		this.all<{ n: number; at: string; by: string | null; text: string; op: string; who: string | null }>('SELECT e.n, e.at, e.by, e.text, e.op, u.name who FROM entries e LEFT JOIN users u ON u.id = e.user WHERE book = ? ORDER BY n', book).map((e) => ({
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
		for (const t of ['entries', 'members']) this.run(`UPDATE ${t} SET book = ? WHERE book = ?`, old, id);
		this.run('DELETE FROM books WHERE id = ?', id);
	}
	addEntries(book: string, list: Entry[], user: string | null): void {
		const st = this.db.prepare('INSERT INTO entries (book, n, at, by, user, text, op) VALUES (?, ?, ?, ?, ?, ?, ?)');
		for (const e of list) st.run(book, e.n, e.at, e.by ?? null, user, e.text, JSON.stringify(e.op));
	}
	touch = (id: string, name: string, people: People, at: string) => this.run('UPDATE books SET name = ?, people = ?, updated = ?, rev = rev + 1 WHERE id = ?', name, JSON.stringify(people), at, id);
	remove = (id: string) => this.run('UPDATE books SET deleted = ? WHERE id = ?', now(), id);

	// ── Достъп ──
	role = (book: string, user: string) => this.one<{ role: Role }>('SELECT role FROM members WHERE book = ? AND user = ? AND until IS NULL ORDER BY role DESC', book, user)?.role;
	managesAny = (user: string) => !!this.one("SELECT 1 FROM members WHERE user = ? AND role = 'manager' AND until IS NULL", user);
	members = (book: string) =>
		this.all<Member>('SELECT m.id, m.user, u.name, u.email, m.role, m.since, m.until, u.pass IS NULL pending, u.otp IS NOT NULL second FROM members m JOIN users u ON u.id = m.user WHERE m.book = ? ORDER BY m.until IS NOT NULL, m.id', book);
	addMember = (book: string, user: string, role: Role) => this.run('INSERT INTO members (book, user, role, since) VALUES (?, ?, ?, ?)', book, user, role, now());
	endMember = (id: number) => this.run('UPDATE members SET until = ? WHERE id = ? AND until IS NULL', now(), id);

	// ── Лог ──
	log(kind: string, text: string, x: { user?: string; book?: string; ip?: string; admin?: boolean } = {}): void {
		this.run('INSERT INTO log (at, kind, user, book, text, ip, admin) VALUES (?, ?, ?, ?, ?, ?, ?)', now(), kind, x.user ?? null, x.book ?? null, text.slice(0, 2000), x.ip ?? null, x.admin ? 1 : 0);
	}
	readLog = (book: string, limit = 20_000) =>
		this.all<LogRow>('SELECT * FROM (SELECT l.id, l.at, l.kind, l.text, l.book, l.admin, u.name who FROM log l LEFT JOIN users u ON u.id = l.user WHERE l.book IS NULL OR l.book = ? ORDER BY l.id DESC LIMIT ?) ORDER BY id', book, limit);
	clearLog = () => this.run('DELETE FROM log');

	/** Цяло копие на базата, докато тя работи. */
	copyTo(path: string): void {
		this.db.exec(`VACUUM INTO '${path.replace(/'/g, "''")}'`);
	}
	close = () => this.db.close();
}
