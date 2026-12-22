/** Пощата на сградата (RG-78): малък SMTP клиент без зависимости. Винаги през защитена връзка. */
import { randomUUID } from 'node:crypto';
import { connect as tcp, type Socket } from 'node:net';
import { connect as tls } from 'node:tls';
import { say } from './texts.ts';

export interface MailSettings {
	host: string;
	port: number;
	user: string;
	pass: string;
	/** Адресът, от който тръгва; обикновено е същият като user. */
	from: string;
	/** Името, което съседът вижда. */
	name: string;
}
export interface Message {
	to: string;
	subject: string;
	text: string;
	html?: string;
}

const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64');
/** Заглавие на кирилица: на парчета до 75 знака, без да се разкъсва буква (RFC 2047). */
export function header(s: string): string {
	const clean = s.replace(/[\r\n]+/g, ' ').trim();
	if (/^[\x20-\x7e]*$/.test(clean)) return clean;
	const out: string[] = [];
	let part = '';
	for (const c of clean) {
		if (Buffer.byteLength(part + c) > 42) {
			out.push(part);
			part = '';
		}
		part += c;
	}
	return [...out, part].map((p) => `=?UTF-8?B?${b64(p)}?=`).join('\r\n ');
}
const body = (s: string) => b64(s).replace(/(.{76})(?=.)/g, '$1\r\n');

export function compose(s: MailSettings, m: Message): string {
	const mark = `dv-${randomUUID()}`;
	const part = (type: string, content: string) => `--${mark}\r\nContent-Type: ${type}; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${body(content)}\r\n`;
	return [
		`From: ${header(s.name)} <${s.from}>`,
		`To: <${m.to}>`,
		`Subject: ${header(m.subject)}`,
		`Date: ${new Date().toUTCString().replace('GMT', '+0000')}`,
		`Message-ID: <${randomUUID()}@${s.from.split('@')[1]}>`,
		'MIME-Version: 1.0',
		'Auto-Submitted: auto-generated',
		`Content-Type: multipart/alternative; boundary="${mark}"`,
		'',
		`${part('text/plain', m.text)}${m.html ? part('text/html', m.html) : ''}--${mark}--`,
		''
	].join('\r\n');
}

const LOCAL = /^(localhost|127\.0\.0\.1|::1)$/;
const ADDRESS = /^[^\s<>@,;"\\]+@[^\s<>@,;"\\]+\.[^\s<>@,;"\\]+$/;

export async function sendMail(s: MailSettings, m: Message, timeout = 20_000): Promise<void> {
	if (!ADDRESS.test(m.to) || !ADDRESS.test(s.from)) throw new Error(say.badEmail);
	let socket: Socket = s.port === 465 ? tls({ host: s.host, port: s.port, servername: s.host }) : tcp({ host: s.host, port: s.port });
	let buffer = '';
	let wake: (() => void) | null = null;
	let failed: Error | null = null;
	const listen = () => {
		socket.setTimeout(timeout, () => socket.destroy(new Error(say.mail.timeout)));
		socket.on('data', (d) => {
			buffer += d.toString('utf8');
			wake?.();
		});
		const stop = (e?: Error) => {
			failed ??= e ?? new Error(say.mail.closed);
			wake?.();
		};
		socket.on('error', stop);
		socket.on('close', () => stop());
	};
	listen();
	/** Един отговор: редовете „250-…“ продължават, последният е „250 …“. */
	const answer = async (): Promise<{ code: number; text: string }> => {
		for (;;) {
			const end = /^(\d{3})(?: .*)?\r?\n/m.exec(buffer);
			if (end) {
				const all = buffer.slice(0, end.index + end[0].length);
				buffer = buffer.slice(all.length);
				return { code: Number(end[1]), text: all.trim() };
			}
			if (failed) throw failed;
			await new Promise<void>((ok) => (wake = ok));
			wake = null;
		}
	};
	const ask = async (line: string | null, ...ok: number[]) => {
		if (line !== null) socket.write(`${line}\r\n`);
		const a = await answer();
		if (!ok.includes(a.code)) throw new Error(a.code === 535 || a.code === 534 ? say.mail.login : say.mail.refused(a.text.slice(0, 200)));
		return a.text;
	};
	try {
		await ask(null, 220);
		let hello = await ask('EHLO domovapp', 250);
		if (s.port !== 465) {
			if (/STARTTLS/i.test(hello)) {
				await ask('STARTTLS', 220);
				const plain = socket;
				plain.removeAllListeners();
				buffer = '';
				socket = tls({ socket: plain, servername: s.host });
				listen();
				hello = await ask('EHLO domovapp', 250);
			} else if (!LOCAL.test(s.host)) throw new Error(say.mail.insecure);
		}
		if (s.user) {
			if (/AUTH[^\r\n]*PLAIN/i.test(hello)) await ask(`AUTH PLAIN ${b64(`\0${s.user}\0${s.pass}`)}`, 235);
			else {
				await ask('AUTH LOGIN', 334);
				await ask(b64(s.user), 334);
				await ask(b64(s.pass), 235);
			}
		}
		await ask(`MAIL FROM:<${s.from}>`, 250);
		await ask(`RCPT TO:<${m.to}>`, 250, 251);
		await ask('DATA', 354);
		// Тялото е base64, затова няма ред, който започва с точка; само заглавията минават така.
		await ask(`${compose(s, m).replace(/^\./gm, '..')}\r\n.`, 250);
		socket.write('QUIT\r\n');
	} finally {
		failed ??= new Error('');
		socket.end();
		socket.destroy();
	}
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Прост имейл: заглавие, текст, един бутон. Без картинки и следене. */
export function letter(x: { house: string; title: string; text: string; button?: string; url?: string; foot: string }): Pick<Message, 'text' | 'html'> {
	const para = x.text.split(/\n{2,}/);
	return {
		text: [x.title, '', x.text, ...(x.url ? ['', `${x.button}: ${x.url}`] : []), '', '—', x.house, x.foot].join('\n'),
		html: `<!doctype html><html lang="bg"><body style="margin:0;padding:24px 12px;background:#f3f6f6;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;color:#13212b"><div style="max-width:520px;margin:0 auto;padding:24px;background:#fff;border:1px solid #e3e9ea;border-radius:18px"><h1 style="margin:0 0 14px;font-size:21px;line-height:1.3">${esc(x.title)}</h1>${para.map((p) => `<p style="margin:0 0 14px;font-size:16px;line-height:1.5">${esc(p).replace(/\n/g, '<br>')}</p>`).join('')}${x.url ? `<p style="margin:20px 0"><a href="${esc(x.url)}" style="display:inline-block;padding:12px 22px;border-radius:999px;background:#0e6e73;color:#fff;font-size:16px;font-weight:600;text-decoration:none">${esc(x.button!)}</a></p>` : ''}<p style="margin:22px 0 0;padding-top:14px;border-top:1px solid #e3e9ea;font-size:13px;line-height:1.5;color:#5b6b75">${esc(x.house)}<br>${esc(x.foot)}</p></div></body></html>`
	};
}
