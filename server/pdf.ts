/**
 * Текстът от PDF фактура, доколкото може да се прочете: за да се предложи сумата (RG-139). Без зависимости.
 * Сканирана или заключена фактура няма текст и връща празно; тогава сумата я пише домоуправителят.
 */
import { constants, inflateSync } from 'node:zlib';

class Ref {
	n: number;
	constructor(n: number) {
		this.n = n;
	}
}
class Name {
	s: string;
	constructor(s: string) {
		this.s = s;
	}
}
type Dict = Map<string, Value>;
type Value = number | string | boolean | null | Name | Ref | Dict | Value[];
const MOST = 12_000_000;
/**
 * Обикновена фактура се чете за няколко хилядни. Нарочно направена може да иска часове, а през това време никой
 * друг не би могъл да отвори книгата: след толкова четенето спира и сумата се пише на ръка.
 */
const TIME = 700;
let until = 0;
let turns = 0;
const late = () => {
	if (performance.now() > until) throw new Error('time');
};
const SPACE = /[\s\0]/;
const STOP = /[\s\0()<>[\]{}/%]/;

/** Чете една стойност от s, започвайки от i. Низовете са като байтове (latin1). */
class Reader {
	s: string;
	i: number;
	constructor(s: string, i = 0) {
		this.s = s;
		this.i = i;
	}
	skip() {
		for (;;) {
			while (this.i < this.s.length && SPACE.test(this.s[this.i])) this.i++;
			if (this.s[this.i] !== '%') return;
			while (this.i < this.s.length && this.s[this.i] !== '\n' && this.s[this.i] !== '\r') this.i++;
		}
	}
	word(): string {
		const from = this.i;
		while (this.i < this.s.length && !STOP.test(this.s[this.i])) this.i++;
		return this.s.slice(from, this.i);
	}
	private string(): string {
		let out = '';
		let deep = 1;
		for (this.i++; this.i < this.s.length; this.i++) {
			if ((this.i & 4095) === 0) late();
			const c = this.s[this.i];
			if (c === '\\') {
				const n = this.s[++this.i];
				const oct = /^[0-7]{1,3}/.exec(this.s.slice(this.i, this.i + 3))?.[0];
				if (oct) {
					out += String.fromCharCode(parseInt(oct, 8) & 255);
					this.i += oct.length - 1;
				} else if (n === '\r') this.s[this.i + 1] === '\n' && this.i++;
				else if (n !== '\n') out += { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' }[n] ?? n ?? '';
				continue;
			}
			if (c === '(') deep++;
			if (c === ')' && !--deep) break;
			out += c;
		}
		this.i++;
		return out;
	}
	/** undefined — оператор (в this.op) или край. */
	op = '';
	value(depth = 0): Value | undefined {
		if ((++turns & 15) === 0) late();
		this.skip();
		this.op = '';
		const c = this.s[this.i];
		if (c === undefined || depth > 40) return undefined;
		if (c === '/') {
			this.i++;
			return new Name(this.word().replace(/#([0-9a-f]{2})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16))));
		}
		if (c === '(') return this.string();
		if (c === '<' && this.s[this.i + 1] === '<') {
			this.i += 2;
			const d: Dict = new Map();
			for (;;) {
				this.skip();
				if (this.i >= this.s.length) return d;
				if (this.s.startsWith('>>', this.i)) {
					this.i += 2;
					return d;
				}
				const k = this.value(depth + 1);
				const v = this.value(depth + 1);
				if (!(k instanceof Name)) return d;
				if (v !== undefined) d.set(k.s, v);
			}
		}
		if (c === '<') {
			const end = this.s.indexOf('>', this.i);
			const hex = this.s.slice(this.i + 1, end < 0 ? undefined : end).replace(/[^0-9a-f]/gi, '');
			this.i = end < 0 ? this.s.length : end + 1;
			return Buffer.from(hex.length % 2 ? `${hex}0` : hex, 'hex').toString('latin1');
		}
		if (c === '[') {
			this.i++;
			const a: Value[] = [];
			for (;;) {
				this.skip();
				if (this.i >= this.s.length) return a;
				if (this.s[this.i] === ']') {
					this.i++;
					return a;
				}
				const v = this.value(depth + 1);
				if (v !== undefined) a.push(v);
				else if (!this.op) return a;
			}
		}
		const w = this.word();
		if (!w) {
			this.i++;
			this.op = c;
			return undefined;
		}
		if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(w)) {
			const m = /^\s+\d+\s+R(?![\w])/.exec(this.s.slice(this.i, this.i + 24));
			if (m && /^\d+$/.test(w)) {
				this.i += m[0].length;
				return new Ref(Number(w));
			}
			return Number(w);
		}
		if (w === 'true' || w === 'false') return w === 'true';
		if (w === 'null') return null;
		this.op = w;
		return undefined;
	}
}

/** Имената на кирилските букви в стари шрифтове: afii10017 е „А“, afii10065 е „а“. */
function glyph(name: string): string {
	const a = Number(/^afii(\d{5})$/.exec(name)?.[1]);
	if (a >= 10017 && a <= 10049) return a === 10023 ? 'Ё' : String.fromCharCode(0x410 + a - 10017 - (a > 10023 ? 1 : 0));
	if (a >= 10065 && a <= 10097) return a === 10071 ? 'ё' : String.fromCharCode(0x430 + a - 10065 - (a > 10071 ? 1 : 0));
	const u = /^(?:uni|u)([0-9A-F]{4,6})$/.exec(name);
	if (u) return String.fromCodePoint(parseInt(u[1], 16));
	return { space: ' ', comma: ',', period: '.', colon: ':', hyphen: '-', slash: '/', Euro: '€', euro: '€', zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', afii61352: '№', parenleft: '(', parenright: ')', percent: '%' }[name] ?? (name.length === 1 ? name : '');
}

function a85(s: string): Buffer {
	const out: number[] = [];
	let five: number[] = [];
	const push = (n: number) => {
		const v = [0, 1, 2, 3, 4].reduce((x, i) => x * 85 + (five[i] ?? 84), 0);
		for (let i = 0; i < n; i++) out.push(Math.floor(v / 256 ** (3 - i)) & 255);
		five = [];
	};
	for (const c of s.replace(/\s/g, '').replace(/^<~/, '').replace(/~>?.*$/s, '')) {
		if (c === 'z' && !five.length) out.push(0, 0, 0, 0);
		else if (c >= '!' && c <= 'u' && five.push(c.charCodeAt(0) - 33) === 5) push(4);
	}
	if (five.length > 1) push(five.length - 1);
	return Buffer.from(out);
}

interface Font {
	wide: boolean;
	map: Map<number, string>;
	/** Ширината на буквите в хилядни от размера: по нея се познава има ли разстояние между думите. */
	width: Map<number, number>;
	usual: number;
}
type Matrix = [number, number, number, number, number, number];
const ONE: Matrix = [1, 0, 0, 1, 0, 0];
const mul = (m: Matrix, n: Matrix): Matrix => [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3], m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]];

export function pdfText(bytes: Buffer, limit = 60_000): string {
	if (bytes.length > MOST) return '';
	until = performance.now() + TIME;
	try {
		return read(bytes, limit);
	} catch {
		return '';
	}
}
function read(bytes: Buffer, limit: number): string {
	const s = bytes.toString('latin1');
	if (!s.startsWith('%PDF') || /\/Encrypt\s+\d+\s+\d+\s+R/.test(s)) return '';
	const objects = new Map<number, { v: Value; stream?: [number, number] }>();
	let used = 0;
	const at = (v: Value | undefined): Value | undefined => {
		for (let i = 0; v instanceof Ref && i < 10; i++) v = objects.get(v.n)?.v;
		return v;
	};
	const dict = (v: Value | undefined): Dict | undefined => {
		const x = at(v);
		return x instanceof Map ? x : undefined;
	};
	const body = (n: number): string => {
		const o = objects.get(n);
		if (!o?.stream || !(o.v instanceof Map)) return '';
		const filter = at(o.v.get('Filter'));
		const names = (Array.isArray(filter) ? filter.map(at) : [filter]).filter((x) => x instanceof Name).map((x) => (x as Name).s);
		let raw = bytes.subarray(...o.stream);
		for (const f of names) {
			if (f === 'ASCII85Decode' || f === 'A85') {
				raw = a85(raw.toString('latin1'));
				continue;
			}
			if (f === 'ASCIIHexDecode' || f === 'AHx') {
				raw = Buffer.from(raw.toString('latin1').replace(/>.*$/s, '').replace(/[^0-9a-f]/gi, ''), 'hex');
				continue;
			}
			if (f !== 'FlateDecode' && f !== 'Fl') return '';
			raw = inflateSync(raw, { finishFlush: constants.Z_SYNC_FLUSH, maxOutputLength: MOST });
		}
		// Малък файл може да се разгъне в огромен или да повтаря едно и също хиляди пъти: общото е ограничено.
		if ((used += raw.length + 200) > MOST * 2) throw new Error('size');
		return raw.toString('latin1');
	};
	for (const m of s.matchAll(/(?:^|[\s\0])(\d{1,9})\s+\d{1,5}\s+obj\b/g)) {
		const r = new Reader(s, m.index + m[0].length);
		const v = r.value();
		if (v === undefined) continue;
		r.skip();
		let stream: [number, number] | undefined;
		if (v instanceof Map && s.startsWith('stream', r.i)) {
			const from = r.i + 6 + (s[r.i + 6] === '\r' ? 2 : 1);
			const len = v.get('Length');
			const end = typeof len === 'number' && /^\s*endstream/.test(s.slice(from + len, from + len + 14)) ? from + len : s.indexOf('endstream', from);
			if (end > from) stream = [from, end];
		}
		objects.set(Number(m[1]), { v, stream });
	}
	// Обекти, опаковани в поток (PDF 1.5 и нагоре).
	for (const [n, o] of [...objects]) {
		if (!(o.v instanceof Map) || !(o.v.get('Type') instanceof Name) || (o.v.get('Type') as Name).s !== 'ObjStm') continue;
		const t = body(n);
		const first = Number(at(o.v.get('First')));
		const head = t.slice(0, first).trim().split(/\s+/).map(Number);
		for (let i = 0; i + 1 < head.length; i += 2) {
			const v = new Reader(t, first + head[i + 1]).value();
			if (v !== undefined && !objects.has(head[i])) objects.set(head[i], { v });
		}
	}

	const fonts = new Map<Value, Font>();
	const fontOf = (v: Value | undefined): Font => {
		const d = dict(v);
		const out: Font = { wide: false, map: new Map(), width: new Map(), usual: 500 };
		if (!d) return out;
		const known = fonts.get(d);
		if (known) return known;
		fonts.set(d, out);
		out.wide = (at(d.get('Subtype')) as Name | undefined)?.s === 'Type0';
		const enc = dict(d.get('Encoding'))?.get('Differences');
		const list = at(enc);
		if (Array.isArray(list)) {
			let code = 0;
			for (const x of list) {
				if (typeof x === 'number') code = x;
				else if (x instanceof Name) {
					const g = glyph(x.s);
					if (g) out.map.set(code, g);
					code++;
				}
			}
		}
		if (out.wide) {
			const down = dict((at(d.get('DescendantFonts')) as Value[] | undefined)?.[0]);
			out.usual = Number(at(down?.get('DW')) ?? 1000);
			const w = at(down?.get('W'));
			if (Array.isArray(w))
				for (let i = 0; i + 1 < w.length && out.width.size < 70_000; ) {
					late();
					const next = at(w[i + 1]);
					if (Array.isArray(next)) {
						next.forEach((x, k) => out.width.set(Number(w[i]) + k, Number(at(x))));
						i += 2;
					} else {
						for (let c = Number(w[i]); c <= Number(next) && c - Number(w[i]) < 5000; c++) out.width.set(c, Number(at(w[i + 2])));
						i += 3;
					}
				}
		} else {
			const w = at(d.get('Widths'));
			if (Array.isArray(w)) w.forEach((x, k) => out.width.set(Number(at(d.get('FirstChar')) ?? 0) + k, Number(at(x))));
		}
		const uni = d.get('ToUnicode');
		if (uni instanceof Ref) {
			const cmap = body(uni.n).slice(0, 400_000);
			const blocks = function* (a: string, b: string) {
				for (let i = cmap.indexOf(a); i >= 0; ) {
					const end = cmap.indexOf(b, i);
					if (end < 0) return;
					late();
					yield cmap.slice(i + a.length, end);
					i = cmap.indexOf(a, end);
				}
			};
			const u16 = (h: string) => Buffer.from(h.length % 4 ? h.padStart(4, '0') : h, 'hex').swap16().toString('utf16le');
			for (const block of blocks('beginbfchar', 'endbfchar')) for (const [, a, b] of block.matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>/gi)) out.map.set(parseInt(a, 16), u16(b));
			for (const block of blocks('beginbfrange', 'endbfrange'))
				for (const [, a, b, one, many] of block.matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>\s*(?:<([0-9a-f]+)>|\[([^\]]{0,8000})\])/gi)) {
					late();
					if (out.map.size > 70_000) break;
					const [from, to] = [parseInt(a, 16), parseInt(b, 16)];
					const each = many ? [...many.matchAll(/<([0-9a-f]+)>/gi)].map((x) => u16(x[1])) : null;
					const start = one ? u16(one) : '';
					for (let c = from; c <= to && c - from < 5000; c++) out.map.set(c, each ? (each[c - from] ?? '') : start.slice(0, -1) + String.fromCharCode(start.charCodeAt(start.length - 1) + c - from));
				}
		}
		return out;
	};
	const cp1252 = new TextDecoder('windows-1252');
	/** Буквите и колко се мести писецът, в части от размера. */
	const letters = (raw: string, f: Font): [string, number][] => {
		const one = (code: number, other: string): [string, number] => [f.map.get(code) ?? other, (f.width.get(code) ?? f.usual) / 1000];
		if (!f.wide) return [...raw].map((c) => one(c.charCodeAt(0), cp1252.decode(Buffer.from(c, 'latin1'))));
		return Array.from({ length: raw.length >> 1 }, (_, i) => one((raw.charCodeAt(i * 2) << 8) | raw.charCodeAt(i * 2 + 1), ''));
	};

	let out = '';
	/** Къде е свършил последният текст на страницата. */
	let end: { x: number; y: number } | null = null;
	const run = (content: string, resources: Dict | undefined, depth: number, base: Matrix) => {
		const r = new Reader(content);
		const names = dict(resources?.get('Font'));
		const forms = dict(resources?.get('XObject'));
		let font: Font = { wide: false, map: new Map(), width: new Map(), usual: 500 };
		let size = 1;
		let [between, words, lead] = [0, 0, 0];
		let ctm = base;
		const saved: Matrix[] = [];
		let line = ONE;
		let tm = ONE;
		let args: Value[] = [];
		const show = (raw: string) => {
			for (const [t, w] of letters(raw, font)) {
				const at = mul(tm, ctm);
				// Посоката и големината на един размер по реда: така работи и при обърната страница.
				const [ux, uy] = [at[0] * size, at[1] * size];
				const len = Math.hypot(ux, uy) || 1;
				if (end && out && !/\s$/.test(out)) {
					const [dx, dy] = [at[4] - end.x, at[5] - end.y];
					const along = (dx * ux + dy * uy) / len / len;
					const across = Math.abs(dy * ux - dx * uy) / len / len;
					if (across > 0.45) out += '\n';
					else if (along > 0.14 || along < -1) out += ' ';
				}
				out += t;
				tm = mul([1, 0, 0, 1, w * size + between + (t === ' ' ? words : 0), 0], tm);
				const after = mul(mul([1, 0, 0, 1, -between, 0], tm), ctm);
				end = { x: after[4], y: after[5] };
			}
		};
		const move = (x: number, y: number) => (tm = line = mul([1, 0, 0, 1, x, y], line));
		while (out.length < limit) {
			const v = r.value();
			if (v !== undefined) {
				if (args.length < 64) args.push(v);
				continue;
			}
			const op = r.op;
			if (!op) return;
			const [a] = args;
			const n = args.map(Number);
			if (op === 'q') saved.length < 200 && saved.push(ctm);
			else if (op === 'Q') ctm = saved.pop() ?? ctm;
			else if (op === 'cm' && n.length === 6) ctm = mul(n as Matrix, ctm);
			else if (op === 'BT') tm = line = ONE;
			else if (op === 'Tf' && a instanceof Name) [font, size] = [fontOf(names?.get(a.s)), n[1] || 1];
			else if (op === 'Tc') between = n[0];
			else if (op === 'Tw') words = n[0];
			else if (op === 'TL') lead = n[0];
			else if (op === 'Td') move(n[0], n[1]);
			else if (op === 'TD') [lead] = [-n[1], move(n[0], n[1])];
			else if (op === 'T*') move(0, -lead);
			else if (op === 'Tm' && n.length === 6) tm = line = n as Matrix;
			else if (op === 'Tj' && typeof a === 'string') show(a);
			else if (op === "'" || op === '"') {
				move(0, -lead);
				const t = args.at(-1);
				if (typeof t === 'string') show(t);
			} else if (op === 'TJ' && Array.isArray(a)) for (const x of a) typeof x === 'string' ? show(x) : typeof x === 'number' && (tm = mul([1, 0, 0, 1, (-x / 1000) * size, 0], tm));
			else if (op === 'Do' && a instanceof Name && depth < 4) {
				const ref = forms?.get(a.s);
				const f = dict(ref);
				const m = at(f?.get('Matrix'));
				if (ref instanceof Ref && (at(f?.get('Subtype')) as Name | undefined)?.s === 'Form') run(body(ref.n), dict(f!.get('Resources')) ?? resources, depth + 1, Array.isArray(m) && m.length === 6 ? mul(m.map(Number) as Matrix, ctm) : ctm);
			} else if (op === 'BI') r.i = Math.max(r.i, content.indexOf('EI', r.i) + 2);
			args = [];
		}
	};
	for (const [, o] of [...objects].sort((a, b) => a[0] - b[0])) {
		if (!(o.v instanceof Map) || (at(o.v.get('Type')) as Name | undefined)?.s !== 'Page') continue;
		let resources: Dict | undefined;
		for (let p: Dict | undefined = o.v, i = 0; p && !resources && i < 12; p = dict(p.get('Parent')), i++) resources = dict(p.get('Resources'));
		const c = o.v.get('Contents');
		const list = c instanceof Ref && !Array.isArray(at(c)) ? [c] : ((at(c) as Value[]) ?? []);
		run(list.map((x) => (x instanceof Ref ? body(x.n) : '')).join('\n'), resources, 0, ONE);
		out += '\n';
		end = null;
	}
	return out.replace(/[ \t\u00a0]+/g, ' ').replace(/ ?\n\s*/g, '\n').trim().slice(0, limit);
}
