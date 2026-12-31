/** Всички записи в книгата като таблици (RG-54). */
import { movementState } from '../core/bank.ts';
import type { FixColl } from '../core/fix.ts';
import { hasFund } from '../core/ledger.ts';
import { monthOf } from '../core/months.ts';
import { holderOrFirst, holdersOf, isClosed, isLocked } from '../core/ops.ts';
import { billName, GROUP_LABEL, groupOf, INCOME } from '../core/report.ts';
import { t } from '../texts/index.ts';
import { CASH_SHARE, type Book, type Charge } from '../core/types.ts';
import type { Grid } from './grid.ts';
import { floorsText, KIND, low, METHOD, OCCUPANCY, unitLabel } from './labels.ts';

export type RecordKind = FixColl | 'charges' | 'units' | 'categories' | 'closures' | 'movements';
export const RECORDS: Record<RecordKind, string> = {
	expenses: 'Сметки',
	payments: 'Плащания',
	incomes: 'Други приходи',
	transfers: 'Предаване на пари',
	charges: 'Дялове',
	units: 'Имоти',
	categories: 'Категории',
	closures: 'Приключени месеци',
	movements: t.pay.record
};
/** Тези се поправят в самата таблица (RG-55). */
export const isFix = (k: RecordKind): k is FixColl => k === 'expenses' || k === 'payments' || k === 'incomes' || k === 'transfers';

export function recordCount(book: Book, charges: Charge[], kind: RecordKind): number {
	return kind === 'charges' ? charges.length : book[kind].length;
}

/** unitHref: връзка към страницата на имота. */
export function recordGrid(book: Book, charges: Charge[], kind: RecordKind, unitHref: (id: string) => string): Grid {
	const units = new Map(book.units.map((u) => [u.id, u]));
	const no = (id?: string) => (id === undefined ? '' : units.has(id) ? unitLabel(book, units.get(id)!) : id);
	const cats = new Map(book.categories.map((c) => [c.id, c]));
	const holders = holdersOf(book.settings);
	const who = (id?: string) => holders.find((h) => h.id === holderOrFirst(book.settings, id))?.name ?? '';
	const yes = (v: unknown) => (v ? 'да' : '');
	const closedOn = (date: string) => isLocked(book, monthOf(date));

	switch (kind) {
		case 'expenses':
			return {
				cols: [{ label: 'Месец', kind: 'month' }, { label: 'Сметка' }, { label: 'Сума', kind: 'eur', sum: true }, { label: 'Платена от' }, { label: 'Платена на', kind: 'date' }, { label: 'Бележка №' }, { label: 'Забележка' }],
				rows: book.expenses.map((e) => ({
					id: e.id,
					closed: isClosed(book, e.month) || (!!e.paidOn && closedOn(e.paidOn)),
					cells: [e.month, billName(book, e), e.amount, e.unpaid ? 'още не е платена' : e.paid.from === 'fund' ? 'фонд „Ремонт“' : e.paid.from === 'unit' ? low(no(e.paid.unitId)) : `${who(e.paid.holder)}${e.paid.refundTo ? `, върнати на ${low(no(e.paid.refundTo))}` : ''}`, e.paidOn, e.doc, e.note]
				}))
			};
		case 'payments':
			return {
				cols: [{ label: 'Разписка', kind: 'num' }, { label: 'Дата', kind: 'date' }, { label: 'Имот' }, { label: 'Сума', kind: 'eur', sum: true }, { label: 'Начин' }, { label: 'Прибрал' }, { label: 'За' }, { label: 'Забележка' }],
				rows: book.payments.map((p) => ({
					id: p.id,
					off: !!p.reversed,
					closed: closedOn(p.date),
					cells: [p.receipt, p.date, no(p.unitId), p.amount, p.method === 'bank' ? 'по банка' : 'в брой', who(p.holder), [p.forFund && 'фонда', p.forYear && `${p.forYear} г.`].filter(Boolean).join(', '), [p.note, p.reversed && `сторно: ${p.reversed.reason}`].filter(Boolean).join('; ')]
				}))
			};
		case 'incomes':
			return {
				cols: [{ label: 'Дата', kind: 'date' }, { label: 'Какво' }, { label: 'Сума', kind: 'eur', sum: true }, { label: 'Къде' }, { label: 'При кого' }, { label: 'Забележка' }],
				rows: book.incomes.map((i) => ({ id: i.id, closed: closedOn(i.date), cells: [i.date, INCOME[i.kind], i.amount, i.toFund ? 'фонд „Ремонт“' : 'каса', who(i.holder), i.note] }))
			};
		case 'transfers':
			return {
				cols: [{ label: 'Дата', kind: 'date' }, { label: 'От' }, { label: 'На' }, { label: 'Сума', kind: 'eur' }, { label: 'Забележка' }],
				rows: book.transfers.map((t) => ({ id: t.id, closed: closedOn(t.date), cells: [t.date, who(t.from), who(t.to), t.amount, t.note] }))
			};
		case 'charges': {
			const bills = new Map(book.expenses.map((e) => [e.id, e]));
			return {
				cols: [{ label: 'Месец', kind: 'month' }, { label: 'Имот' }, { label: 'За какво' }, { label: 'Цялата сума', kind: 'eur' }, { label: 'Тежест', kind: 'num' }, { label: 'От общо', kind: 'num' }, { label: 'Дял', kind: 'eur', sum: true }],
				rows: charges.map((c) => ({
					id: `${c.expenseId ?? 'fund'}|${c.unitId}|${c.month}`,
					href: c.unitId === CASH_SHARE ? undefined : unitHref(c.unitId),
					closed: isClosed(book, c.month),
					cells: [c.month, c.unitId === CASH_SHARE ? 'от касата' : no(c.unitId), c.source === 'fund' ? 'Фонд „Ремонт“' : bills.has(c.expenseId!) ? billName(book, bills.get(c.expenseId!)!) : '', c.base, c.weight, Math.round(c.totalWeight * 1e4) / 1e4, c.amount]
				}))
			};
		}
		case 'units':
			return {
				cols: [{ label: 'Имот' }, { label: 'Име' }, { label: 'Етаж', kind: 'num' }, { label: 'Вид' }, { label: 'Площ м²', kind: 'num' }, { label: 'Ид. части %', kind: 'num' }, { label: 'Живущи', kind: 'num' }, { label: 'Деца под 6', kind: 'num' }, { label: 'Животни', kind: 'num' }, { label: 'Статус' }, { label: 'Не участва' }, { label: 'Освободен' }, { label: 'Без категории' }, { label: 'Пренесено', kind: 'eur', sum: true }],
				rows: book.units.map((u) => ({
					id: u.id,
					href: unitHref(u.id),
					cells: [no(u.id), u.contact?.name, u.floor, KIND[u.kind], u.areaM2, u.idealPart, u.residents, u.kidsUnder6, u.pets, OCCUPANCY[u.occupancy], yes(!u.participates), u.exempt?.reason, u.excludedFrom?.map((id) => cats.get(id)?.name).filter(Boolean).join(', '), u.opening]
				}))
			};
		case 'categories':
			return {
				cols: [{ label: 'Категория' }, { label: 'Как се дели' }, { label: 'Само за' }, { label: 'Без етажи' }, { label: 'Решение' }, { label: 'Ред в месечния отчет' }],
				rows: book.categories.map((c) => ({ id: c.id, cells: [c.name, METHOD[c.method], [...(c.onlyKinds ?? []).map((k) => KIND[k]), ...(c.onlyUnits ?? []).map((id) => low(no(id)))].join(', '), floorsText(c.exceptFloors), c.decision, GROUP_LABEL[groupOf(c)]] }))
			};
		case 'movements': {
			const l = t.pay.recordCols;
			return {
				cols: [{ label: l.date, kind: 'date' }, { label: l.account }, { label: l.amount, kind: 'eur', sum: true }, { label: l.name }, { label: l.text }, { label: l.state }],
				rows: book.movements.map((m) => ({ id: m.id, off: !!m.ignored, cells: [m.date, who(m.holder), m.amount, m.name, m.text, [t.pay.state[movementState(book, m)], m.ignored].filter(Boolean).join(': ')] }))
			};
		}
		case 'closures':
			return {
				cols: [{ label: 'Месец', kind: 'month' }, { label: 'Приключен на', kind: 'time' }, { label: 'Брой дялове', kind: 'num' }, { label: 'Разделени сметки', kind: 'eur', sum: true }, ...(hasFund(book) ? [{ label: 'Фонд „Ремонт“', kind: 'eur' as const, sum: true }] : [])],
				rows: book.closures.map((c) => {
					const of = (s: Charge['source']) => c.charges.filter((x) => x.source === s).reduce((t, x) => t + x.amount, 0);
					return { id: c.month, cells: [c.month, c.at, c.charges.length, of('expense'), ...(hasFund(book) ? [of('fund')] : [])] };
				})
			};
	}
}
