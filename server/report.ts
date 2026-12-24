/**
 * „Файл за проверка“: какво е станало на този сървър, за да може друг да намери грешката. Прикачва се в разговор или
 * в GitHub, затова в него няма имена, имейли, телефони, суми, кодове и адреси (RG-103).
 */
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Store } from './db.ts';

const LOCAL = /^(127\.|0\.0\.0\.0$)/;
const KNOWN = /^(localhost|127\.0\.0\.1|domovapp\.github\.io|github\.com|([\w-]+\.)*cloudflare\.com)$/;

/** Маха всичко, което сочи към човек, вход или място. Рядко маха и невинно число: така е по-сигурно. */
export function clean(text: string): string {
	return text
		.replace(/[^\s@<>"'„“(),;:]+@[^\s@<>"'„“(),;:]+\.[^\s@<>"'„“(),;:]+/g, '<имейл>')
		.replace(/„[^“]*“/g, '„…“')
		.replace(/#(kod=|v-|k-)?[\w-]{8,}/g, '#<код>')
		.replace(/\b(?:[A-HJ-NP-Z2-9]{4}-){1,2}[A-HJ-NP-Z2-9]{4}\b/g, '<код>')
		.replace(/(https?:\/\/)([^\s/:"'<>]+)/g, (all, p: string, host: string) => (KNOWN.test(host) ? all : `${p}${host.endsWith('.trycloudflare.com') ? '<временен>.trycloudflare.com' : '<адрес>'}`))
		.replace(/\b[a-z0-9-]+\.trycloudflare\.com/g, '<временен>.trycloudflare.com')
		.replace(/(?<![\w/.])\d{1,3}(?:\.\d{1,3}){3}(?![\w.])/g, (ip) => (LOCAL.test(ip) ? ip : '<ip>'))
		.replace(/(?<![\w.:-])(?:\+|00)?\d(?:[ ()/-]{0,2}\d){8,13}(?![\w.:-])/g, '<телефон>')
		.replace(/((?:[A-Z]:)?[\\/](?:Users|home)[\\/])[^\\/\s:"']+/g, '$1<човек>');
}

/** Само от тези се вижда текстът; от другите — колко са. В тях има имоти, хора и суми. */
const SHOWN = new Set(['app', 'page', 'error', 'file', 'archive']);
const LINES = 1500;

export function report(store: Store, data: string, version: string): string {
	const one = (sql: string) => Object.values((store.db.prepare(sql).get() ?? {}) as Record<string, unknown>)[0];
	const out: string[] = [`Domovapp Server ${version}`, ''];
	out.push('── Базата ──', `Проверка: ${one('PRAGMA quick_check')}`, `Стъпка: ${store.version()}`);
	for (const t of ['users', 'books', 'entries', 'members', 'residents', 'sessions', 'push', 'outbox', 'log']) out.push(`${t}: ${one(`SELECT count(*) FROM ${t}`)}`);
	const stuck = store.stuck();
	if (stuck.n) out.push(`Имейли, които не тръгват: ${stuck.n}. ${clean(stuck.error ?? '')}`);
	const size = (f: string) => (existsSync(f) ? `${Math.ceil(statSync(f).size / 1024)} KB` : 'няма');
	out.push(`domovapp.db: ${size(join(data, 'domovapp.db'))}, wal: ${size(join(data, 'domovapp.db-wal'))}`);
	const copies = existsSync(join(data, 'backups')) ? readdirSync(join(data, 'backups')).sort() : [];
	out.push(`Архиви: ${copies.length}${copies.length ? `, последен ${copies.at(-1)}` : ''}`);

	out.push('', '── Лог на действията ──');
	const people = new Map<string, number>();
	const hidden = new Map<string, number>();
	const rows = store.db.prepare('SELECT * FROM (SELECT id, at, kind, user, text FROM log ORDER BY id DESC LIMIT ?) ORDER BY id').all(LINES) as Array<{ at: string; kind: string; user: string | null; text: string }>;
	for (const r of rows) {
		if (r.user && !people.has(r.user)) people.set(r.user, people.size + 1);
		const who = r.user ? `човек ${people.get(r.user)}` : 'сървърът';
		// От отказаното се вижда само защо: преди това пише за кой имот и каква сума.
		const why = r.kind === 'refused' ? /— отказано: (.*)$/s.exec(r.text)?.[1] : undefined;
		if (SHOWN.has(r.kind) || why) out.push(`${r.at} ${r.kind} ${who}: ${clean(why ?? r.text)}`);
		else hidden.set(r.kind, (hidden.get(r.kind) ?? 0) + 1);
	}
	for (const [k, n] of hidden) out.push(`${k}: ${n}, без текста`);
	return `${out.join('\n')}\n`;
}
