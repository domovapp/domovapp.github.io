/** Общо събрание: думите за екраните и документите. */
import { heldOn, majority } from '../core/assembly.ts';
import { nextWorkday, weekday } from '../core/days.ts';
import { unitDoc, unitLabel } from '../core/names.ts';
import type { AgendaItem, Assembly, Book, ItemKind } from '../core/types.ts';
import { t } from '../texts/index.ts';
import { dateBg } from './labels.ts';

const m = t.meet;
export const pc = (n: number): string => n.toLocaleString('bg-BG', { maximumFractionDigits: 2 });
/** Два знака след запетаята — за колона в таблица. */
export const pc2 = (n: number): string => n.toLocaleString('bg-BG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** „19.01.2027“ — за изречение на екрана, без „г.“, което да се срещне с точката. */
export const day = (d: string): string => dateBg(d).replace(/\s*г\.$/, '');
/** „19.01.2027 г., вторник, 19:00 ч.“ */
export const when = (a: Pick<Assembly, 'on' | 'at'>, on = a.on): string => m.when(dateBg(on), m.days[weekday(on)], a.at);
export const dayText = (d: string): string => `${dateBg(d)}, ${m.days[weekday(d)]}`;
export const secondDay = (a: Assembly): string => dayText(nextWorkday(a.on));
export const heldWhen = (a: Assembly): string => dayText(heldOn(a));

/** Колко гласа трябват, с думи за екрана. */
export function needText(kind: ItemKind, on: string): string {
	const r = majority(kind, on);
	if (!r) return m.need.talk;
	if (r.of === 'units') return m.need.units;
	if (r.of === 'present') return m.need.present;
	if (r.over) return m.need.half;
	return r.part[0] === 100 ? m.need.whole : m.need.min(r.part[0]);
}
/** Същото за протокола, с члена от закона. */
export function neededDoc(kind: ItemKind, on: string): string {
	const r = majority(kind, on);
	if (!r) return '';
	const n = m.paper;
	return `${r.of === 'units' ? n.neededOf.units : r.of === 'present' ? n.neededOf.present : r.over ? n.neededOf.half : n.neededMin(r.part[0])} (${r.law})`;
}
export const itemsText = (l: Array<Pick<AgendaItem, 'title'>>): string => l.map((i, n) => `${n + 1}. ${i.title}`).join('\n');
export const unitById = (book: Book, id: string) => book.units.find((u) => u.id === id);
export const labelOf = (book: Book, id: string): string => ((u) => (u ? unitLabel(book, u) : ''))(unitById(book, id));
export const docOf = (book: Book, id: string): string => ((u) => (u ? unitDoc(book, u) : ''))(unitById(book, id));
