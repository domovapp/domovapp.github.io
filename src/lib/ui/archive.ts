/** Документите при съседа (RG-133): отчети, събрания, решения, допитвания, качени документи и неговите разписки в един списък за търсене. */
import { formatEur } from '../core/money.ts';
import { addMonths, monthLabel, monthOf } from '../core/months.ts';
import type { ResidentView } from '../core/resident.ts';
import type { DocKind, Payment } from '../core/types.ts';
import { t } from '../texts/index.ts';
import { dateBg } from './labels.ts';

const a = t.docs.archive;
export type Group = keyof typeof a.groups;
export type ItemKind = keyof typeof a.kinds | DocKind;
export interface Item {
	/** Вид и номер: един и същ при всяко отваряне. */
	key: string;
	id: string;
	kind: ItemKind;
	group: Exclude<Group, 'all'>;
	date: string;
	title: string;
	/** Думите, по които се намира, освен заглавието и вида. */
	words: string;
	/** Редовете на разписката. */
	lines?: Payment[];
}
const GROUP: Record<DocKind, Item['group']> = { protocol: 'meetings', contract: 'bills', invoice: 'bills', rules: 'other', passport: 'other', insurance: 'other', letter: 'other', other: 'other' };
export const kindName = (k: ItemKind) => (k in a.kinds ? a.kinds[k as keyof typeof a.kinds] : t.docs.kinds[k as DocKind]);

export function archive(v: ResidentView, today: string): Item[] {
	const now = monthOf(today);
	const start = v.book.settings.startMonth;
	const out: Item[] = [];
	const add = (kind: ItemKind, group: Item['group'], id: string, date: string, title: string, words = '', lines?: Payment[]) => out.push({ key: `${kind}-${id}`, id, kind, group, date, title, words, ...(lines ? { lines } : {}) });
	if (start <= now) for (let y = Number(start.slice(0, 4)); y <= Number(now.slice(0, 4)); y++) add('year', 'reports', String(y), y === Number(now.slice(0, 4)) ? today : `${y}-12-31`, a.yearTitle(y, y === Number(now.slice(0, 4))), 'приходи разходи каса');
	// Текущият месец още се пълни: той е във „Входът“.
	for (let m = start; m < now; m = addMonths(m, 1)) add('month', 'reports', m, `${m}-28`, a.monthTitle(monthLabel(m)), 'приходи разходи каса');
	for (const x of v.assemblies) if (x.held) add('assembly', 'meetings', x.a.id, x.held.on, a.meeting(dateBg(x.held.on)), x.items.map((i) => `${i.title} ${i.decision ?? ''}`).join(' '));
	for (const r of v.rulings) add('ruling', 'meetings', r.id, r.date, `№ ${r.no}. ${r.title}`, r.text);
	for (const p of v.polls) if (p.state === 'ended') add('poll', 'meetings', p.poll.id, p.poll.until, p.poll.title, p.poll.text);
	for (const d of v.docs) add(d.kind, GROUP[d.kind], d.id, d.date, d.title);
	const receipts = new Map<number, Payment[]>();
	for (const p of v.book.payments) receipts.set(p.receipt, [...(receipts.get(p.receipt) ?? []), p]);
	for (const [no, lines] of receipts) add('receipt', 'mine', String(no), lines[0].date, a.receipt(no, formatEur(lines.reduce((s, p) => s + p.amount, 0))) + (lines[0].reversed ? ` (${a.reversed})` : ''), 'плащане платено', lines);
	return out.sort((x, y) => y.date.localeCompare(x.date) || x.key.localeCompare(y.key));
}

const plain = (s: string) => s.toLowerCase().replace(/[„“"'№.,()]/g, ' ').replace(/\s+/g, ' ');
/** Всички думи трябва да се срещнат: „асансьор 2026“ намира и по месеца, и по вида. */
export function search(list: Item[], q: string, group: Group, year: string): Item[] {
	const words = plain(q).split(' ').filter(Boolean);
	return list.filter((x) => (group === 'all' || x.group === group) && (!year || x.date.startsWith(year)) && (!words.length || ((s) => words.every((w) => s.includes(w)))(plain(`${x.title} ${kindName(x.kind)} ${x.words} ${dateBg(x.date)} ${monthLabel(monthOf(x.date))}`))));
}
