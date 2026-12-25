/**
 * Четене на пощата на сградата (RG-139): малък IMAP клиент без зависимости. Кутията се отваря само за четене:
 * нищо не се трие, не се мести и не се отбелязва като прочетено.
 */
import { connect as tcp, type Socket } from 'node:net';
import { connect as tls } from 'node:tls';
import { say } from './texts.ts';

export interface Box {
	host: string;
	port: number;
	user: string;
	pass: string;
}
/** Един ред отговор; {n} байтовете след него са отделно, както са дошли. */
interface Line {
	text: string;
	parts: Buffer[];
}
const LOCAL = /^(localhost|127\.0\.0\.1|::1)$/;
const quote = (s: string) => `"${s.replace(/[\\"]/g, '\\$&')}"`;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** Адресът на IMAP по този на SMTP: smtp.gmail.com → imap.gmail.com. */
export const imapHost = (smtp: string) => smtp.replace(/^smtps?\./i, 'imap.').replace(/^mailout\./i, 'imap.');

export class Imap {
	private socket: Socket;
	private data = Buffer.alloc(0);
	private wake: (() => void) | null = null;
	private failed: Error | null = null;
	private n = 0;

	private constructor(box: Box, timeout: number) {
		const local = LOCAL.test(box.host) && box.port !== 993;
		this.socket = local ? tcp({ host: box.host, port: box.port }) : tls({ host: box.host, port: box.port, servername: box.host });
		this.socket.setTimeout(timeout, () => this.socket.destroy(new Error(say.mail.timeout)));
		this.socket.on('data', (d) => {
			this.data = this.data.length ? Buffer.concat([this.data, d]) : d;
			this.wake?.();
		});
		const stop = (e?: Error) => {
			this.failed ??= e ?? new Error(say.mail.closed);
			this.wake?.();
		};
		this.socket.on('error', stop);
		this.socket.on('close', () => stop());
	}
	static async open(box: Box, timeout = 30_000): Promise<Imap> {
		const c = new Imap(box, timeout);
		try {
			await c.line();
			// Паролата минава само през защитена връзка: при IMAP това е порт 993.
			await c.ask(`LOGIN ${/^[\x20-\x7e]*$/.test(box.user + box.pass) ? `${quote(box.user)} ${quote(box.pass)}` : `${c.literal(box.user)} ${c.literal(box.pass)}`}`, say.mail.login);
			return c;
		} catch (e) {
			c.socket.destroy();
			throw e;
		}
	}
	/** Кирилица в парола: байтовете се пращат наведнъж (LITERAL+). */
	private literal = (s: string) => `{${Buffer.byteLength(s)}+}\r\n${s}`;
	private async need(have: () => boolean): Promise<void> {
		while (!have()) {
			if (this.failed) throw this.failed;
			await new Promise<void>((ok) => (this.wake = ok));
			this.wake = null;
		}
	}
	private async line(): Promise<Line> {
		const parts: Buffer[] = [];
		let text = '';
		for (;;) {
			await this.need(() => this.data.includes('\r\n'));
			const end = this.data.indexOf('\r\n');
			const one = this.data.subarray(0, end).toString('utf8');
			this.data = this.data.subarray(end + 2);
			const m = /\{(\d+)\}$/.exec(one);
			if (!m) return { text: text + one, parts };
			const size = Number(m[1]);
			await this.need(() => this.data.length >= size);
			parts.push(Buffer.from(this.data.subarray(0, size)));
			this.data = this.data.subarray(size);
			text += `${one.slice(0, m.index)}{${parts.length - 1}}`;
		}
	}
	private async ask(command: string, refused?: string): Promise<Line[]> {
		const tag = `d${++this.n}`;
		this.socket.write(`${tag} ${command}\r\n`);
		const out: Line[] = [];
		for (;;) {
			const l = await this.line();
			if (l.text.startsWith(`${tag} `)) {
				if (!l.text.startsWith(`${tag} OK`)) throw new Error(refused ?? say.mail.refused(l.text.slice(tag.length + 1, 200)));
				return out;
			}
			out.push(l);
		}
	}
	/** Отваря „Входящи“ само за четене. Числото се сменя, ако сървърът е преномерирал писмата. */
	async inbox(): Promise<number> {
		const all = await this.ask('EXAMINE INBOX');
		return Number(/UIDVALIDITY (\d+)/i.exec(all.map((l) => l.text).join('\n'))?.[1] ?? 0);
	}
	/** Писмата от един подател след дадена дата и номер. */
	async from(sender: string, since: Date, after: number): Promise<number[]> {
		const day = `${since.getUTCDate()}-${MONTHS[since.getUTCMonth()]}-${since.getUTCFullYear()}`;
		const all = await this.ask(`UID SEARCH UID ${after + 1}:* SINCE ${day} FROM ${quote(sender)}`);
		// „101:*“ връща и последното писмо, дори да е по-старо от 101.
		return all.flatMap((l) => (/^\* SEARCH(.*)$/i.exec(l.text)?.[1] ?? '').trim().split(/\s+/).filter(Boolean).map(Number)).filter((n) => n > after).sort((a, b) => a - b);
	}
	async size(uid: number): Promise<number> {
		const all = await this.ask(`UID FETCH ${uid} (RFC822.SIZE)`);
		return Number(/RFC822\.SIZE (\d+)/i.exec(all.map((l) => l.text).join('\n'))?.[1] ?? 0);
	}
	/** PEEK: писмото остава непрочетено. head — само заглавията, за прекалено голямо писмо. */
	async read(uid: number, head = false): Promise<Buffer | null> {
		const all = await this.ask(`UID FETCH ${uid} (BODY.PEEK[${head ? 'HEADER' : ''}])`);
		return all.find((l) => l.parts.length)?.parts[0] ?? null;
	}
	async close(): Promise<void> {
		await this.ask('LOGOUT').catch(() => undefined);
		this.socket.destroy();
	}
}
