/** „Проверете това“ (RG-118): редове, които се четат без грешка, но приличат на излишни или сбъркани. */
import { cashOnHand } from '../core/ledger.ts';
import { formatEur } from '../core/money.ts';
import { addMonths, monthLabel, monthOf } from '../core/months.ts';
import type { Level } from './importer.ts';
import { rowKey, type Row, type View } from './draft.ts';

export interface Flag {
	level: Level;
	/** Редът, към който води. Без него бележката е за целия раздел. */
	row?: Row;
	sheet: string;
	text: string;
	/** За „Вярно е“. */
	id: string;
}

const TOTAL = /^(общо|всичко|всички|сума|сбор|итого|total|sum)(?=$|[^\p{L}])/iu;
function median(list: number[]): number {
	const s = [...list].sort((a, b) => a - b);
	return s.length ? s[Math.floor((s.length - 1) / 2)] : 0;
}
/** Толкова пъти над обичайното вече прилича на сбъркана запетая. */
const MUCH = 5;

export function doubts(v: View, today: string): Flag[] {
	const out: Flag[] = [];
	const add = (row: Row | undefined, text: string) => void (row && !row.gone && out.push({ level: 'warn', row, sheet: row.sheet, text, id: `${rowKey(row)}|${text}` }));
	const book = v.result.book;
	for (const r of v.rows.Обекти) {
		if (r.gone) continue;
		const no = r.get('Имот №');
		if (TOTAL.test(no)) add(r, `„${no}“ прилича на ред със сбор, а не на имот.`);
		if (no && !r.get('Етаж')) add(r, 'Няма етаж. Приема се 1.');
		const floor = Number(r.get('Етаж'));
		if (r.get('Етаж') && floor < 0 && ['', 'Апартамент', 'Магазин', 'Офис', 'Ателие'].includes(r.get('Вид'))) add(r, `Етаж ${floor}: под земята обикновено са мазета и гаражи.`);
		const people = Number(r.get('Живущи'));
		if (people > 8) add(r, `${people} живущи. Толкова ли са наистина?`);
	}
	for (const r of v.rows.Хора) {
		if (r.gone) continue;
		const unit = v.unitOf(r);
		const [phone, mail] = [r.get('Телефон'), r.get('Имейл')];
		const digits = phone.replace(/\D/g, '').length;
		if (phone && (digits < 6 || /\p{L}{3}/u.test(phone))) add(unit, `Телефонът „${phone}“ изглежда непълен.`);
		if (mail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) add(unit, `Имейлът „${mail}“ изглежда грешен.`);
		if (TOTAL.test(r.get('Име'))) add(unit, `Името „${r.get('Име')}“ не прилича на човек.`);
	}
	if (!book) return out;
	const now = monthOf(today);
	const cash = cashOnHand(book);
	if (cash < 0) out.push({ level: 'warn', sheet: '', text: `Касата излиза с минус: ${formatEur(cash)}. Проверете парите в началото, големите сметки и дали всички плащания са във файла.`, id: 'каса с минус' });
	const open = book.units.filter((u) => u.opening);
	const usual = median(open.map((u) => Math.abs(u.opening)));
	if (open.length >= 5) for (const u of open) if (Math.abs(u.opening) > usual * MUCH && Math.abs(u.opening) > 10000) add(v.byId.get(u.id), `${u.opening < 0 ? 'Дължи' : 'Платил е напред'} ${formatEur(Math.abs(u.opening))} отпреди, много повече от другите.`);
	for (const c of book.categories) {
		const mine = book.expenses.filter((e) => e.categoryId === c.id);
		const mid = median(mine.map((e) => Math.abs(e.amount)));
		for (const e of mine) {
			const r = v.byId.get(e.id);
			if (e.amount <= 0) add(r, e.amount ? 'Сумата е с минус.' : 'Сумата е 0,00 €.');
			else if (mine.length >= 3 && e.amount > mid * MUCH) add(r, `${formatEur(e.amount)} е много повече от обичайното за „${c.name}“ (около ${formatEur(mid)}).`);
			if (e.month > addMonths(now, 1)) add(r, `${monthLabel(e.month)} още не е дошъл.`);
		}
	}
	const mid = median(book.payments.map((p) => Math.abs(p.amount)));
	for (const p of book.payments) {
		const r = v.byId.get(p.id);
		if (p.amount <= 0) add(r, p.amount ? 'Сумата е с минус.' : 'Сумата е 0,00 €.');
		else if (book.payments.length >= 6 && p.amount > mid * MUCH) add(r, `${formatEur(p.amount)} е много повече от обичайното плащане (около ${formatEur(mid)}).`);
	}
	return out;
}

/** Всичко за гледане на едно място: бележките от проверката водят до реда си, а потвърдените „Вярно е“ ги няма. */
export function flags(v: View, today: string, issues = v.result.issues): Flag[] {
	const own = issues.map((i): Flag => {
		let row = v.at(i.sheet, i.row);
		if (row && ['Хора', 'Начални салда', 'Освобождавания'].includes(row.sheet)) row = v.unitOf(row) ?? row;
		return { level: i.level, row, sheet: i.sheet, text: i.text, id: `${row ? rowKey(row) : i.sheet}|${i.text}` };
	});
	// „Без етаж: 1, 2, 3“ вече е казано на самите редове.
	return [...own.filter((f) => !/^Без етаж:/.test(f.text)), ...doubts(v, today)].filter((f) => f.level === 'error' || !v.draft.right[f.id]);
}
