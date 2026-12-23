/** Думите за историята при записване от банката. Име и основание не влизат в нея (RG-41). */
import { decide, type Decision, type Planned } from '../core/bank.ts';
import { formatEur } from '../core/money.ts';
import { holdersOf, type Op } from '../core/ops.ts';
import { billName, INCOME } from '../core/report.ts';
import type { Book, Expense, Income, Movement, Payment, Transfer } from '../core/types.ts';
import { t } from '../texts/index.ts';
import { dateBg, low, unitLabel } from './labels.ts';

export type Item = { op: Op; text: string };

export function describe(book: Book, op: Op, m: Movement): Item {
	const sum = formatEur(m.amount, { sign: true });
	if (op.t !== 'put') return { op, text: t.pay.logMove(dateBg(m.date), sum) };
	const who = (id?: string) => holdersOf(book.settings).find((h) => h.id === id)?.name ?? '';
	const unit = (id: string) => {
		const u = book.units.find((x) => x.id === id);
		return u ? unitLabel(book, u) : id;
	};
	switch (op.c) {
		case 'payments': {
			const p = op.r as Payment;
			return { op, text: t.pay.logPay(p.receipt, low(unit(p.unitId)), formatEur(p.amount), !!p.forFund) };
		}
		case 'expenses':
			return { op, text: t.pay.logBill(billName(book, op.r as Expense), formatEur((op.r as Expense).amount)) };
		case 'incomes':
			return { op, text: t.pay.logIncome(INCOME[(op.r as Income).kind].toLowerCase(), formatEur((op.r as Income).amount)) };
		case 'transfers': {
			const x = op.r as Transfer;
			return { op, text: t.pay.logTransfer(who(x.from), who(x.to), formatEur(x.amount)) };
		}
		default:
			return { op, text: (op.r as Movement).ignored ? t.pay.logIgnore(dateBg(m.date), sum) : t.pay.logMove(dateBg(m.date), sum) };
	}
}
export const describeAll = (book: Book, items: Planned[]): Item[] => items.map((i) => describe(book, i.op, i.m));

export function decisionItems(book: Book, m: Movement, d: Decision): Item[] | string {
	const ops = decide(book, m, d);
	return typeof ops === 'string' ? ops : ops.map((op) => describe(book, op, m));
}
