/**
 * Чете таблици от чужди файлове: .xlsx, .ods, .csv/.txt и „.xls“, който всъщност е HTML.
 * Всичко става в браузъра. Дава същите Sheet[] като четеца на .xlsx.
 */
import { readOds } from './ods.ts';
import { readXlsx, type Cell, type Sheet } from './xlsx.ts';

const MAX_ROWS = 20_000;

/** UTF-8, UTF-16 или Windows-1251 (така записва CSV българският Excel). */
export function decode(data: Uint8Array): string {
	if (data[0] === 0xff && data[1] === 0xfe) return new TextDecoder('utf-16le').decode(data);
	if (data[0] === 0xfe && data[1] === 0xff) return new TextDecoder('utf-16be').decode(data);
	try {
		return new TextDecoder('utf-8', { fatal: true }).decode(data);
	} catch {
		return new TextDecoder('windows-1251').decode(data);
	}
}

/** Кой знак дели колоните: този, който се среща най-равномерно в първите редове. */
function delimiter(text: string): string {
	const lines = text.split(/\r?\n/).filter((l) => l.trim()).slice(0, 15);
	let best = ';';
	let score = 0;
	for (const d of ['\t', ';', '|', ',']) {
		const counts = lines.map((l) => l.replace(/"[^"]*"/g, '').split(d).length - 1);
		const used = counts.filter((c) => c > 0);
		if (!used.length) continue;
		const common = Math.max(...used.map((c) => used.filter((x) => x === c).length));
		// Запетаята е и десетичен знак, затова печели само ако няма друг.
		const v = (common / lines.length) * (d === ',' ? 0.5 : 1);
		if (v > score) [best, score] = [d, v];
	}
	return best;
}

export function parseCsv(text: string): Cell[][] {
	let s = text.replace(/^\uFEFF/, '');
	const sep = s.match(/^sep=(.)\r?\n/i);
	if (sep) s = s.slice(sep[0].length);
	const d = sep?.[1] ?? delimiter(s);
	const rows: Cell[][] = [];
	let row: Cell[] = [];
	let cell = '';
	let quoted = false;
	const push = () => {
		row.push(cell.trim() || null);
		cell = '';
	};
	for (let i = 0; i < s.length && rows.length < MAX_ROWS; i++) {
		const c = s[i];
		if (quoted) {
			if (c !== '"') cell += c;
			else if (s[i + 1] === '"') cell += s[++i];
			else quoted = false;
		} else if (c === '"' && !cell.trim()) quoted = true;
		else if (c === d) push();
		else if (c === '\n') {
			push();
			rows.push(row);
			row = [];
		} else if (c !== '\r') cell += c;
	}
	if (cell || row.length) {
		push();
		rows.push(row);
	}
	return rows;
}

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', laquo: '«', raquo: '»', euro: '€', ndash: '–', mdash: '—' };
const plain = (html: string) =>
	html
		.replace(/<br\s*\/?>/gi, ' ')
		.replace(/<[^>]*>/g, '')
		.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (all, e: string) => {
			if (e[0] !== '#') return ENT[e.toLowerCase()] ?? all;
			const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
			return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
		})
		.replace(/\s+/g, ' ')
		.trim();

/** Таблиците в HTML. Много системи дават „Excel“, който е точно това. */
export function parseHtml(html: string): Cell[][][] {
	const out: Cell[][][] = [];
	for (const t of html.replace(/<!--[\s\S]*?-->|<(style|script)[\s\S]*?<\/\1>/gi, '').matchAll(/<table[\s>][\s\S]*?<\/table>/gi)) {
		const rows: Cell[][] = [];
		for (const r of t[0].matchAll(/<tr[\s>][\s\S]*?(?=<tr[\s>]|<\/table>)/gi)) {
			const row: Cell[] = [];
			for (const c of r[0].matchAll(/<t[dh](\s[^>]*)?>([\s\S]*?)(?=<t[dh][\s>]|<\/t[dhr]>|$)/gi)) {
				row.push(plain(c[2]) || null);
				const span = Math.min(100, Number(c[1]?.match(/colspan\s*=\s*["']?(\d+)/i)?.[1] ?? 1));
				for (let i = 1; i < span; i++) row.push(null);
			}
			if (rows.length < MAX_ROWS) rows.push(row);
		}
		if (rows.length) out.push(rows);
	}
	return out;
}

const filled = (rows: Cell[][]) => rows.some((r) => r.some((c) => c !== null && c !== undefined));

/** Поставен текст: копирана таблица от Excel, Google Sheets, сайт или CSV. */
export function readText(text: string, name = 'Поставена таблица'): Sheet[] {
	const rows = parseCsv(text);
	return filled(rows) ? [{ name, rows }] : [];
}

export function readFile(name: string, data: Uint8Array): Sheet[] {
	if (data[0] === 0x50 && data[1] === 0x4b) {
		// .ods започва с вида си: „mimetypeapplication/vnd.oasis.opendocument.spreadsheet“.
		if (/\.ods$/i.test(name) || new TextDecoder().decode(data.subarray(0, 120)).includes('opendocument.spreadsheet')) return readOds(data).filter((s) => filled(s.rows));
		if (/\.(docx|odt|zip)$/i.test(name)) throw new Error(`„${name}“ не е Excel файл. Отворете го и го запишете като .xlsx или .csv.`);
		return readXlsx(data).filter((s) => filled(s.rows));
	}
	if (data[0] === 0xd0 && data[1] === 0xcf) throw new Error(`„${name}“ е стар Excel (.xls). Отворете го и го запишете като .xlsx.`);
	if (data[0] === 0x25 && data[1] === 0x50 && data[2] === 0x44) throw new Error(`„${name}“ е PDF. Изтеглете справката като Excel или CSV, или копирайте таблицата и я поставете. Ако няма друг начин, вижте „С помощта на AI“.`);
	const text = decode(data);
	if (/<table[\s>]/i.test(text)) {
		const tables = parseHtml(text).filter(filled);
		return tables.map((rows, i) => ({ name: tables.length > 1 ? `таблица ${i + 1}` : '', rows }));
	}
	// Снимка или друг двоичен файл
	if (text.slice(0, 2000).includes('\0')) throw new Error(`„${name}“ не е таблица. Чета .xlsx, .ods и .csv.`);
	const sheets = readText(text, '');
	if (!sheets.length) throw new Error(`„${name}“ е празен.`);
	return sheets;
}
