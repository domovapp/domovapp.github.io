/** Писмо, прочетено от пощата: заглавия, текст и файлове. Чужд текст: нищо от него не се изпълнява, а грешното се прескача. */
export interface Attached {
	name: string;
	type: string;
	bytes: Buffer;
	/** Картинка вътре в текста (лого, подпис), а не приложен файл. */
	inline: boolean;
}
export interface Letter {
	from: string;
	fromName: string;
	subject: string;
	id: string;
	date: string;
	/** Пощенският сървър е потвърдил, че писмото наистина е от този адрес. null — не казва. */
	proven: boolean | null;
	text: string;
	files: Attached[];
}
const DEPTH = 8;
/** Писмото може да е нарочно направено: четат се само толкова знаци текст, редове заглавия и части. */
const TEXT = 200_000;
const HEADER = 4_000;
const LINES = 1_000;
const PARTS = 100;

function decode(bytes: Buffer, charset = 'utf-8'): string {
	try {
		return new TextDecoder(charset.toLowerCase().replace(/^(cp|windows)?-?1251$/, 'windows-1251')).decode(bytes);
	} catch {
		return new TextDecoder('utf-8').decode(bytes);
	}
}
const qp = (s: string) => Buffer.from(s.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16))), 'latin1');

/** „=?windows-1251?B?…?=“ (RFC 2047). Съседните парчета се слепват преди четене, за да не се разкъса буква. */
export function words(s: string): string {
	const joined = s.replace(/(\?=)\s+(=\?)/g, '$1$2');
	return joined.replace(/(?:=\?[^?\s]+\?[bq]\?[^?]*\?=)+/gi, (run) => {
		let out = '';
		let set = '';
		let part: Buffer[] = [];
		const flush = () => {
			if (part.length) out += decode(Buffer.concat(part), set);
			part = [];
		};
		for (const [, charset, how, body] of run.matchAll(/=\?([^?\s]+)\?([bq])\?([^?]*)\?=/gi)) {
			if (charset.toLowerCase() !== set) flush();
			set = charset.toLowerCase();
			part.push(how.toLowerCase() === 'b' ? Buffer.from(body, 'base64') : qp(body.replace(/_/g, ' ')));
		}
		flush();
		return out;
	});
}

function headers(raw: string): Map<string, string[]> {
	const out = new Map<string, string[]>();
	for (const line of raw.slice(0, 1_000_000).replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/, LINES)) {
		const i = line.indexOf(':');
		if (i < 1) continue;
		const k = line.slice(0, i).trim().toLowerCase();
		out.set(k, [...(out.get(k) ?? []), line.slice(i + 1, i + 1 + HEADER).trim()]);
	}
	return out;
}
/** Заглавията се четат като байтове; понякога кирилицата в тях е направо в UTF-8. */
const plain = (s: string) => words(/[\x80-\xff]/.test(s) ? decode(Buffer.from(s, 'latin1')) : s);

/** „attachment; filename*=UTF-8''%D0…“ и „name="…"“. */
function param(h: string, name: string): string {
	const star = [...h.matchAll(new RegExp(`;\\s*${name}\\*(\\d+)?\\*?\\s*=\\s*("([^"]*)"|[^;\\s]+)`, 'gi'))].sort((a, b) => Number(a[1] ?? 0) - Number(b[1] ?? 0));
	if (star.length) {
		const all = star.map((m) => m[3] ?? m[2]).join('');
		const m = /^([\w-]*)'[^']*'(.*)$/s.exec(all);
		const raw = m ? m[2] : all;
		return decode(Buffer.from(raw.replace(/%([0-9A-F]{2})/gi, (_, x: string) => String.fromCharCode(parseInt(x, 16))), 'latin1'), m?.[1] || 'utf-8');
	}
	const one = new RegExp(`;\\s*${name}\\s*=\\s*("((?:[^"\\\\]|\\\\.)*)"|[^;\\s]+)`, 'i').exec(h);
	return one ? plain((one[2] ?? one[1]).replace(/\\(.)/g, '$1')) : '';
}

const ENTITY: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ', euro: '€', apos: "'" };
/** Маха <style>…</style> и подобните с едно минаване: незатворен етикет не бива да се търси до края всеки път. */
function noCode(html: string): string {
	let out = '';
	let from = 0;
	let open = '';
	for (const m of html.matchAll(/<(\/?)(style|script|head)\b[^<>]*>/gi)) {
		const tag = m[2].toLowerCase();
		if (!open && !m[1]) {
			out += html.slice(from, m.index);
			from = m.index;
			open = tag;
		} else if (open === tag && m[1]) {
			from = m.index + m[0].length;
			open = '';
			out += ' ';
		}
	}
	return out + html.slice(from);
}
export function fromHtml(html: string): string {
	return noCode(html.slice(0, TEXT))
		.replace(/<(br|\/p|\/div|\/tr|\/li|\/h\d)\b[^<>]*>/gi, '\n')
		.replace(/<\/t[dh]>/gi, ' ')
		.replace(/<[^<>]*>/g, '')
		.replace(/&(#x?[0-9a-f]+|\w+);/gi, (all, e: string) => {
			if (e[0] !== '#') return ENTITY[e.toLowerCase()] ?? all;
			const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
			return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ' ';
		})
		.replace(/[ \t\u00a0]+/g, ' ')
		.replace(/ ?\n\s*/g, '\n')
		.trim();
}

export function readLetter(raw: Buffer): Letter {
	const files: Attached[] = [];
	const texts: string[] = [];
	const htmls: string[] = [];
	const walk = (part: Buffer, depth: number): Map<string, string[]> => {
		const s = part.toString('latin1');
		const gap = /\r?\n\r?\n/.exec(s);
		const top = headers(gap ? s.slice(0, gap.index) : s);
		const body = gap ? part.subarray(gap.index + gap[0].length) : Buffer.alloc(0);
		const type = top.get('content-type')?.[0] ?? 'text/plain';
		const kind = type.split(';')[0].trim().toLowerCase();
		const place = top.get('content-disposition')?.[0] ?? '';
		if (kind.startsWith('multipart/') && depth < DEPTH) {
			const mark = param(type, 'boundary');
			if (!mark) return top;
			const text = body.toString('latin1');
			const cut = text.split(new RegExp(`(?:^|\\r?\\n)--${mark.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:--)?[ \\t]*(?=\\r?\\n|$)`), PARTS);
			for (const p of cut.slice(1)) if (p.trim()) walk(Buffer.from(p.replace(/^\r?\n/, ''), 'latin1'), depth + 1);
			return top;
		}
		const how = (top.get('content-transfer-encoding')?.[0] ?? '').trim().toLowerCase();
		const bytes = how === 'base64' ? Buffer.from(body.toString('latin1'), 'base64') : how === 'quoted-printable' ? qp(body.toString('latin1')) : body;
		const name = param(place, 'filename') || param(type, 'name');
		if (kind === 'message/rfc822' && depth < DEPTH) walk(bytes, depth + 1);
		else if (name || /^attachment/i.test(place) || !kind.startsWith('text/')) files.push({ name, type: kind, bytes, inline: /^inline/i.test(place) || (top.has('content-id') && !/^attachment/i.test(place)) });
		else (kind === 'text/html' ? htmls : texts).push(decode(bytes, param(type, 'charset') || 'utf-8'));
		return top;
	};
	const top = walk(raw, 0);
	const one = (k: string) => plain(top.get(k)?.[0] ?? '');
	const from = one('from');
	const address = (/<([^<>\s]+@[^<>\s]+)>\s*$/.exec(from)?.[1] ?? /[^\s<>"]+@[^\s<>"]+/.exec(from)?.[0] ?? '').toLowerCase();
	// Само най-горното е от нашия пощенски сървър; по-долните може да ги е сложил подателят.
	const auth = top.get('authentication-results')?.[0];
	const domain = address.split('@')[1] ?? '-';
	const by = [...(auth ?? '').matchAll(/dkim=pass[^;]*?header\.(?:i|d)=@?([\w.-]+)/gi)].some((m) => m[1].toLowerCase() === domain || domain.endsWith(`.${m[1].toLowerCase()}`));
	return {
		from: address,
		fromName: from.replace(/<[^<>]*>\s*$/, '').replace(/^["\s]+|["\s]+$/g, ''),
		subject: one('subject'),
		id: top.get('message-id')?.[0] ?? '',
		date: one('date'),
		proven: auth ? /dmarc=pass/i.test(auth) || by : null,
		text: texts.length ? texts.join('\n').slice(0, TEXT) : fromHtml(htmls.join('\n')),
		files
	};
}
