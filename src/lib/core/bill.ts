/** Какво пише във фактурата: сума, номер и банкова сметка (RG-139). Само предложение; човек го сверява. */
import { isIban } from './paycode.ts';
import type { Cents } from './money.ts';

export interface BillRead {
	amount?: Cents;
	/** Сумата стои до „за плащане“ и е само една. */
	sure?: boolean;
	doc?: string;
	iban?: string;
}

const STRONG = /(?<!срок(?:ът)? )(?:общо |обща сума |сума |всичко )?за плащане|дължим[аои] (?:сума|общо)|общо дължим[ао]|крайна сума|amount due|total due|balance due|total to pay/g;
const WEAK = /обща (?:стойност|сума)|(?:общо|всичко|стойност|сума) с ддс|общо|всичко|(?:grand )?total/g;
/** 1 234,56; 1.234,56; 1,234.56; 52.50. Дата като 20.12.2026 и процент не са сума. */
const NUMBER = /(?<![\d.,])(\d{1,3}(?:[ .,]\d{3})+|\d+)[.,](\d{2})(?![.,]?\d| ?%)/g;
const EURO = /€|eur|евро/;
const LEV = /лв|bgn|лева/;

function near(text: string, key: RegExp): Array<{ v: Cents; one: boolean }> {
	const out: Array<{ v: Cents; one: boolean }> = [];
	for (const m of text.matchAll(key)) {
		const from = m.index + m[0].length;
		const part = text.slice(from, from + 90);
		// „EUR 52,50“ или „52,50 EUR“: личи по първото число.
		const lead = /(?:€|eur|евро|bgn|лв\.?) ?$/.test(part.slice(0, part.search(NUMBER)));
		const all = [...part.matchAll(NUMBER)].map((n, i, l) => {
			const end = n.index + n[0].length;
			const before = part.slice(i ? l[i - 1].index + l[i - 1][0].length : 0, n.index);
			const after = /^ ?(?:€|eur|евро|лв|bgn|лева)/.exec(part.slice(end))?.[0] ?? '';
			const mark = lead ? before : after || (i ? '' : before);
			return { v: Number(n[1].replace(/[ .,]/g, '')) * 100 + Number(n[2]), at: n.index, euro: EURO.test(mark), lev: LEV.test(mark) && !EURO.test(mark) };
		});
		const euro = all.filter((x) => x.euro);
		const list = euro.length ? euro : all.filter((x) => !x.lev);
		if (!list.length || !list[0].v) continue;
		const line = part.slice(0, list[0].at);
		out.push({ v: list[0].v, one: !line.includes('\n') && (euro.length > 0 || list.length === 1 || part.slice(0, list[1].at).includes('\n')) });
	}
	return out;
}

const LENGTH: Record<string, number> = { BG: 22, LT: 20, DE: 22, RO: 24, GR: 27, AT: 20, BE: 16, IE: 22, NL: 18, FR: 27 };
function ibanIn(text: string): string | undefined {
	for (const m of text.matchAll(/(?<![A-Z0-9])([A-Z]{2}) ?\d{2}/g)) {
		const n = LENGTH[m[1]];
		const v = n && text.slice(m.index, m.index + n * 2).replace(/[\s\u00a0]/g, '').slice(0, n);
		if (v && isIban(v)) return v;
	}
	return undefined;
}

export function readBill(raw: string): BillRead {
	const clean = raw.slice(0, 100_000).replace(/[\u00a0\u2007\u202f\t]/g, ' ').replace(/ +/g, ' ');
	const text = clean.toLowerCase();
	const out: BillRead = {};
	const strong = near(text, STRONG);
	if (strong.length) {
		const times = new Map<Cents, number>();
		for (const x of strong) times.set(x.v, (times.get(x.v) ?? 0) + 1);
		// Най-често срещаната; при равенство първата: „с просрочените“ обикновено е след сумата по фактурата.
		out.amount = [...times].sort((a, b) => b[1] - a[1])[0][0];
		out.sure = times.size === 1 && strong.some((x) => x.one);
	} else {
		const weak = near(text, WEAK);
		if (weak.length) out.amount = weak.reduce((m, x) => Math.max(m, x.v), 0);
	}
	const doc = /(?:фактура|ф-ра|invoice|документ|бележка)[^\n\d]{0,30}(?:№|no\.?|nr\.?|номер:?|#) ?(\d{3,15})(?![.,]?\d)/.exec(text) ?? /(?:фактура|ф-ра|invoice)[^\n\d]{0,20}\n?(\d{8,15})(?![.,]?\d)/.exec(text);
	if (doc) out.doc = doc[1];
	const iban = ibanIn(clean);
	if (iban) out.iban = iban;
	return out;
}
