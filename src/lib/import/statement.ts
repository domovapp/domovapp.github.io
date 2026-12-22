/**
 * Извлечение от банка (RG-69). Всяка банка дава друг вид, затова колоните се познават по
 * заглавията, човекът ги поправя веднъж, а програмата ги помни за следващия път.
 */
import { cents } from '../core/money.ts';
import { cleanIban } from '../core/paycode.ts';
import type { Movement } from '../core/types.ts';
import { readDate } from './importer.ts';
import { parseAmount } from './tables.ts';
import type { Cell, Sheet } from './xlsx.ts';

export type BankCol = 'skip' | 'date' | 'amount' | 'in' | 'out' | 'dir' | 'text' | 'name' | 'iban' | 'ref' | 'currency';
export const BANK_COLS: BankCol[] = ['skip', 'date', 'amount', 'in', 'out', 'dir', 'text', 'name', 'iban', 'ref', 'currency'];

/** По реда на проверка: по-точните думи са първи. */
const WORDS: Array<[BankCol, RegExp]> = [
	['skip', /салдо|наличност|баланс|balance|час\b|^time|bic|swift|код на банка|^банка$|^bank$|статус|status/],
	['dir', /^(дт|д)\s*\/\s*(кт|к)$|^dr\s*\/\s*cr$|^(d|dt)\s*\/\s*(c|kt)$|дебит\s*\/\s*кредит|debit\s*\/\s*credit|посока|знак/],
	['in', /кредит|постъпил|получен[аи]? сума|приход|вход|\bcredit|\bin\b|deposit/],
	['out', /дебит|изходящ|разход|\bdebit|\bout\b|withdraw|paid out/],
	['currency', /валута(?!.*дата)|currency|^вал\.?$|^ccy$/],
	['date', /дата|вальор|\bdate|booking/],
	['iban', /iban|сметка/],
	['ref', /референ|\bref|трансакция|№|номер|\bid\b|документ/],
	['amount', /сума|amount|стойност/],
	['name', /контрагент|кореспондент|наредител|получател|име\b|counterpart|payer|payee|beneficiary|\bname\b/],
	['text', /основание|описание|пояснени|детайл|details|description|reason|narrative|вид|type|операция/]
];
const DIR = /^(дт|кт|д|к|dt|kt|ct|cr|dr|d|c|\+|-|−|дебит|кредит|debit|credit)$/i;

const text = (c: Cell | undefined): string => (c === null || c === undefined ? '' : typeof c === 'object' ? ('date' in c ? c.date : '') : String(c).trim());
const word = (c: Cell | undefined) => text(c).toLowerCase().replace(/\s+/g, ' ');

export function guessCols(row: Cell[]): BankCol[] {
	const cols = row.map((c): BankCol => {
		const w = word(c);
		return w ? (WORDS.find(([, re]) => re.test(w))?.[0] ?? 'skip') : 'skip';
	});
	// Една дата и една сума: „Дата“ е преди „Вальор“, а втората сума обикновено е в друга валута.
	for (const one of ['date', 'amount', 'in', 'out', 'dir', 'iban', 'ref', 'currency'] as const) cols.forEach((c, i) => c === one && cols.indexOf(one) !== i && (cols[i] = 'skip'));
	return cols;
}
const enough = (cols: BankCol[]) => cols.includes('date') && (cols.includes('amount') || cols.includes('in') || cols.includes('out'));

export interface Found {
	rows: Cell[][];
	head: number;
	cols: BankCol[];
	/** Ключ, по който се помнят посочените колони. */
	key: string;
	/** Дали колоните са запомнени от предишен път. */
	known: boolean;
}

export const headKey = (row: Cell[]) => row.map(word).join('|').slice(0, 300);

/** Намира таблицата с движенията във файла. */
export function findTable(sheets: Sheet[], saved: Record<string, string[]> = {}): Found | null {
	let best: (Found & { score: number }) | null = null;
	for (const { rows } of sheets) {
		for (let head = 0; head < Math.min(rows.length - 1, 60); head++) {
			const filled = rows[head].filter((c) => typeof c === 'string' && c).length;
			if (filled < 3) continue;
			const key = headKey(rows[head]);
			const mine = saved[key] as BankCol[] | undefined;
			const cols = mine ?? guessCols(rows[head]);
			const score = (mine ? 100 : 0) + (enough(cols) ? 10 : 0) + cols.filter((c) => c !== 'skip').length;
			if (!best || score > best.score) best = { rows, head, cols: rows[head].map((_, i) => cols[i] ?? 'skip'), key, known: !!mine, score };
		}
	}
	return best;
}

/** 53-битов отпечатък (cyrb53): стига, за да се различат движенията, и не издава съдържанието. */
function hash(s: string): string {
	let a = 0xdeadbeef;
	let b = 0x41c6ce57;
	for (let i = 0; i < s.length; i++) {
		const c = s.charCodeAt(i);
		a = Math.imul(a ^ c, 2654435761);
		b = Math.imul(b ^ c, 1597334677);
	}
	a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
	b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
	return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}
/** Само 32 бита: много сметки дават същия отпечатък, затова номерът не може да се извади от него. */
const payerOf = (salt: string, iban: string) => `p${(parseInt(hash(`${salt}|${iban}`), 36) % 4294967296).toString(36)}`;

const dateOf = (c: Cell | undefined): string | null => {
	const whole = readDate(c ?? null);
	if (whole || typeof c !== 'string') return whole;
	// „22.12.2026 14:05“, „22/12/26“
	const s = c.trim().split(/[\sT]+/)[0];
	return readDate(s) ?? readDate(s.replace(/^(\d{1,2})([./-])(\d{1,2})\2(\d{2})$/, '$1.$3.20$4'));
};

export interface ReadStatement {
	list: Movement[];
	/** Редове, които не са движения или не се разбират: номер на реда и защо. */
	bad: Array<{ row: number; why: 'date' | 'amount' | 'currency' }>;
}

/** salt: началото на кодовете за плащане — така отпечатъците на една сграда не съвпадат с друга. */
export function readMovements(f: Pick<Found, 'rows' | 'head' | 'cols'>, holder: string, salt: string): ReadStatement {
	const at = (k: BankCol) => f.cols.indexOf(k);
	const list: Movement[] = [];
	const bad: ReadStatement['bad'] = [];
	const times = new Map<string, number>();
	for (let i = f.head + 1; i < f.rows.length; i++) {
		const row = f.rows[i];
		const cell = (k: BankCol) => (at(k) < 0 ? undefined : row[at(k)]);
		const num = (k: BankCol) => parseAmount(cell(k) ?? undefined);
		let amount = num('amount');
		const [plus, minus] = [num('in'), num('out')];
		if (amount === null && (plus || minus)) amount = Math.abs(plus ?? 0) - Math.abs(minus ?? 0);
		const date = dateOf(cell('date'));
		// Празен ред, „Общо“, салда: няма дата.
		if (!date) {
			if (amount !== null && text(cell('date'))) bad.push({ row: i + 1, why: 'date' });
			continue;
		}
		if (amount === null || !Math.round(amount * 100)) {
			bad.push({ row: i + 1, why: 'amount' });
			continue;
		}
		const cur = text(cell('currency')).toUpperCase();
		if (cur && !/^(EUR|EURO|ЕВРО|€)$/.test(cur)) {
			bad.push({ row: i + 1, why: 'currency' });
			continue;
		}
		const dir = text(cell('dir'));
		if (DIR.test(dir)) amount = Math.abs(amount) * (/^(кт|к|kt|ct|cr|c|\+|кредит|credit)$/i.test(dir) ? 1 : -1);
		const join = (k: BankCol) => f.cols.flatMap((c, j) => (c === k && text(row[j]) ? [text(row[j])] : [])).join(' ').replace(/\s+/g, ' ').slice(0, 300);
		const [why, name] = [join('text'), join('name')];
		const iban = cleanIban(text(cell('iban')));
		const base = [holder, date, cents(amount), why, name, iban, text(cell('ref'))].join('|');
		// Две еднакви плащания в един ден са две движения.
		const n = (times.get(base) ?? 0) + 1;
		times.set(base, n);
		list.push({ id: `m${hash(`${base}|${n}`)}`, holder, date, amount: cents(amount), payer: iban ? payerOf(salt, iban) : undefined, text: why || undefined, name: name || undefined });
	}
	return { list, bad };
}
