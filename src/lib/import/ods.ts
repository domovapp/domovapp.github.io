/** Малък четец на .ods (LibreOffice, Google Sheets): само стойностите, като xlsx.ts. */
import { strFromU8, unzipSync } from 'fflate';
import type { Cell, Sheet } from './xlsx.ts';

const MAX_BYTES = 80_000_000;
const MAX_ROWS = 20_000;
const MAX_COLS = 100;

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescapeXml = (s: string) =>
	s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (all, e: string) => {
		if (e[0] !== '#') return ENT[e] ?? all;
		const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
		return code <= 0x10ffff ? String.fromCodePoint(code) : all;
	});

/** Атрибутите без представката: „office:value-type“ → „value-type“. */
function attrs(tag: string): Record<string, string> {
	const out: Record<string, string> = {};
	for (const m of tag.matchAll(/(?:[\w.]+:)?([\w.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) out[m[1]] ??= unescapeXml(m[2] ?? m[3] ?? '');
	return out;
}

const ATTR = String.raw`((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*`;
const TABLE = new RegExp(`<table:table${ATTR}>([\\s\\S]*?)</table:table>`, 'g');
const ROW = new RegExp(`<table:table-row${ATTR}(?:/>|>([\\s\\S]*?)</table:table-row>)`, 'g');
const CELL = new RegExp(`<table:(?:covered-)?table-cell${ATTR}(?:/>|>([\\s\\S]*?)</table:(?:covered-)?table-cell>)`, 'g');

const textOf = (xml: string) =>
	[...xml.matchAll(/<text:p(?:\s[^>]*)?(?:\/>|>([\s\S]*?)<\/text:p>)/g)]
		.map((p) => unescapeXml((p[1] ?? '').replace(/<text:(?:s|tab|line-break)(?:\s[^>]*)?\/>/g, ' ').replace(/<[^>]*>/g, '')))
		.join(' ')
		.trim();

function cell(a: Record<string, string>, body: string): Cell {
	const text = () => textOf(body.replace(/<office:annotation[\s>][\s\S]*?<\/office:annotation>/g, '')) || null;
	const n = Number(a.value);
	switch (a['value-type']) {
		case 'float':
		case 'currency':
			return Number.isFinite(n) ? n : text();
		case 'percentage':
			return Number.isFinite(n) ? { percent: Math.round(n * 1e10) / 1e8 } : text();
		case 'date':
			return /^\d{4}-\d\d-\d\d/.test(a['date-value'] ?? '') ? { date: a['date-value'].slice(0, 10) } : text();
		case 'boolean':
			return a['boolean-value'] === 'true';
		default:
			return text();
	}
}

/** Празните редове и колони се записват веднъж с брой — често до края на листа. Пълним само до последната стойност. */
function repeat<T>(list: T[], items: Iterable<{ value: T; times: number; empty: boolean }>, blank: () => T, max: number): T[] {
	let gap = 0;
	for (const { value, times, empty } of items) {
		if (empty) {
			gap += times;
			continue;
		}
		while (gap > 0 && list.length < max) {
			list.push(blank());
			gap--;
		}
		gap = 0;
		for (let i = 0; i < times && list.length < max; i++) list.push(value);
		if (list.length >= max) break;
	}
	return list;
}

export function readOds(data: Uint8Array): Sheet[] {
	let xml = '';
	try {
		const files = unzipSync(data, {
			filter: (f) => {
				if (f.name !== 'content.xml') return false;
				if (f.originalSize > MAX_BYTES) throw new Error('big');
				return true;
			}
		});
		xml = files['content.xml'] ? strFromU8(files['content.xml']) : '';
	} catch (e) {
		throw new Error((e as Error).message === 'big' ? 'Файлът е твърде голям.' : 'Файлът .ods не се отваря. Запишете го като .xlsx.');
	}
	if (!/<office:spreadsheet[\s>/]/.test(xml)) throw new Error('Файлът .ods не се отваря. Ако е с парола, запишете го без нея или като .xlsx.');
	return [...xml.matchAll(TABLE)].map((t) => ({
		name: attrs(t[1]).name ?? '',
		rows: repeat<Cell[]>(
			[],
			(function* () {
				for (const r of t[2].matchAll(ROW)) {
					const row = repeat<Cell>(
						[],
						(function* () {
							for (const c of (r[2] ?? '').matchAll(CELL)) {
								const a = attrs(c[1]);
								const value = cell(a, c[2] ?? '');
								yield { value, times: Number(a['number-columns-repeated'] ?? 1), empty: value === null };
							}
						})(),
						() => null,
						MAX_COLS
					);
					yield { value: row, times: Number(attrs(r[1])['number-rows-repeated'] ?? 1), empty: !row.length };
				}
			})(),
			() => [],
			MAX_ROWS
		)
	}));
}
