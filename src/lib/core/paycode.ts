/**
 * Код за плащане на имота (RG-68): пише се в основанието на превода, напр. „K7M3-07-42“.
 *
 * Само цифри и буквите А, Е, К, М, Т: изглеждат еднакво на кирилица и латиница и банката ги предава
 * еднакво, каквото и да е напечатал човекът. Последните две цифри са контролни и хващат всяка една
 * сгрешена или разменена буква. Кодът се дава веднъж и не се сменя, дори имотът да бъде преномериран.
 */
import type { Book, Unit } from './types.ts';

const LETTERS = 'AEKMT';
const SAME: Record<string, string> = { А: 'A', Е: 'E', К: 'K', М: 'M', Т: 'T', О: '0', O: '0', I: '1', L: '1', І: '1' };

/** Само знаците, които може да има в код. Тирета и интервали се махат, а чуждите букви прекъсват. */
export const plainCode = (text: string): string =>
	text
		.toUpperCase()
		.replace(/[\s\-–—_./,:;]/g, '')
		.replace(/[^0-9AEKMT]/g, (c) => SAME[c] ?? '#');

/** Контролните цифри по ISO 7064 (MOD 97-10), както при IBAN. */
function digits(s: string): string {
	let r = 0;
	for (const c of [...s].map((x) => (x >= '0' && x <= '9' ? x : String(x.charCodeAt(0) - 55))).join('') + '00') r = (r * 10 + Number(c)) % 97;
	return String(98 - r).padStart(2, '0');
}

/** Начало на кодовете за една етажна собственост. rnd връща число от 0 до 1. */
export function newPrefix(rnd: () => number = Math.random): string {
	const abc = `23456789${LETTERS}`;
	const at = (s: string) => s[Math.floor(rnd() * s.length)];
	return at(LETTERS) + at('23456789') + at(LETTERS) + at(abc);
}
export const isPrefix = (s: string) => /^[AEKMT][2-9][AEKMT][2-9AEKMT]$/.test(s);

const KIND: Partial<Record<Unit['kind'], string>> = { garage: 'T', parking: 'T', storage: 'M', shop: 'K', office: 'K' };

/** Частта за имота: буква за входа (ако са повече), номерът и буква за гараж, мазе или „7А“. */
function body(book: Book, u: Unit): string {
	const [, no = '0', rest = ''] = /(\d+)(.*)$/.exec(u.number) ?? [];
	const i = book.entrances.findIndex((e) => e.id === u.entranceId);
	const entrance = book.entrances.length > 1 ? (i >= LETTERS.length ? LETTERS[Math.floor(i / LETTERS.length) - 1] ?? 'T' : '') + LETTERS[Math.max(0, i) % LETTERS.length] : '';
	const letter = KIND[u.kind] ?? (rest.trim() ? (LETTERS['АБВГД'.indexOf(rest.trim()[0].toUpperCase())] ?? 'T') : '');
	return entrance + no.padStart(2, '0') + letter;
}

/** Дава код на всеки имот, който още няма. Вика се от apply(), затова кодовете идват от самата история. */
export function withCodes(book: Book): Book {
	const prefix = book.settings.pay?.prefix;
	if (!prefix || book.units.every((u) => book.payCodes[u.id])) return book;
	const codes = { ...book.payCodes };
	const taken = new Set(Object.values(codes).map((c) => c.split('-')[1]));
	for (const u of book.units) {
		if (codes[u.id]) continue;
		const first = body(book, u);
		let b = first;
		for (let n = 0; taken.has(b); n++) b = first + (LETTERS[n] ?? String(n));
		taken.add(b);
		codes[u.id] = `${prefix}-${b}-${digits(prefix + b)}`;
	}
	return { ...book, payCodes: codes };
}

export interface FoundCode {
	unitId: string;
	/** Къде е в изчистения текст. */
	at: number;
	end: number;
}

/** Кодовете на имоти в основанието, в реда, в който са написани. */
export function findCodes(book: Book, text: string): FoundCode[] {
	const s = plainCode(text);
	const hits: FoundCode[] = [];
	for (const [unitId, code] of Object.entries(book.payCodes)) {
		const c = plainCode(code);
		for (let at = s.indexOf(c); at >= 0; at = s.indexOf(c, at + 1)) hits.push({ unitId, at, end: at + c.length });
	}
	hits.sort((a, b) => a.at - b.at || b.end - a.end);
	const out: FoundCode[] = [];
	for (const h of hits) if (!out.some((o) => h.at < o.end) && !out.some((o) => o.unitId === h.unitId)) out.push(h);
	return out;
}

/** Един сгрешен, липсващ, излишен или разменен с съседния знак. */
function nearly(a: string, b: string): boolean {
	if (Math.abs(a.length - b.length) > 1) return false;
	let i = 0;
	while (i < a.length && a[i] === b[i]) i++;
	const rest = (x: number, y: number) => a.slice(i + x) === b.slice(i + y);
	return rest(1, 1) || rest(1, 0) || rest(0, 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && rest(2, 2));
}

/** Имотът, чийто код е написан с една грешка — само ако е единствен. */
export function findTypo(book: Book, text: string): string | null {
	const s = plainCode(text);
	const near = new Set<string>();
	for (const [unitId, code] of Object.entries(book.payCodes)) {
		const c = plainCode(code);
		for (let i = 0; i < s.length; i++) for (const n of [c.length - 1, c.length, c.length + 1]) if (i + n <= s.length && nearly(s.slice(i, i + n), c)) near.add(unitId);
	}
	return near.size === 1 ? [...near][0] : null;
}

export const cleanIban = (s: string) => s.toUpperCase().replace(/[^0-9A-Z]/g, '');
export function isIban(s: string): boolean {
	const v = cleanIban(s);
	if (!/^[A-Z]{2}\d{2}[0-9A-Z]{11,30}$/.test(v) || (v.startsWith('BG') && v.length !== 22)) return false;
	let r = 0;
	for (const c of v.slice(4) + v.slice(0, 4)) for (const d of c >= '0' && c <= '9' ? c : String(c.charCodeAt(0) - 55)) r = (r * 10 + Number(d)) % 97;
	return r === 1;
}
export const showIban = (s: string) => cleanIban(s).replace(/(.{4})(?=.)/g, '$1 ');

/** Съдържанието на QR за превод (EPC069-12, „SCT“): банковото приложение попълва само. */
export function transferQr(x: { title: string; iban: string; amount?: number; text: string }): string {
	const amount = x.amount && x.amount > 0 ? `EUR${Math.floor(x.amount / 100)}.${String(x.amount % 100).padStart(2, '0')}` : '';
	return ['BCD', '002', '1', 'SCT', '', x.title.slice(0, 70), cleanIban(x.iban), amount, '', '', x.text.slice(0, 140)].join('\n');
}
