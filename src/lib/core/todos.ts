/**
 * Какво чака домоуправителя, по раздели (RG-162): за значките в менюто, в „Всички сгради“ и на иконата.
 * Влиза само това, което може да се свърши и после изчезва. Новина или нещо за сведение не е работа и няма значка.
 */
import { pressing } from './assembly.ts';
import { payOn, waiting } from './bank.ts';
import { addDays } from './days.ts';
import { wageMissing } from './ledger.ts';
import type { Book, Doc } from './types.ts';

export type Section = 'expenses' | 'bank' | 'assembly' | 'documents' | 'issues' | 'neighbors' | 'settings';
/** Какво знае само сървърът: искания от съседи, сметки от пощата и чака ли се този човек да приеме управлението. */
export interface Outside {
	asks: number;
	bills: number;
	handover?: boolean;
}

/** Договор или застраховка, които изтичат до месец. */
export const ending = (book: Book, today: string): Doc[] => book.docs.filter((d) => d.until && d.until >= today && d.until <= addDays(today, 30));

export function todos(book: Book, today: string, out: Outside = { asks: 0, bills: 0 }): Record<Section, number> {
	return {
		expenses: out.bills,
		bank: payOn(book) ? waiting(book).length : 0,
		assembly: pressing(book, today).length,
		documents: ending(book, today).length,
		issues: book.issues.filter((i) => i.state === 'new').length,
		neighbors: out.asks,
		settings: (wageMissing(book, today) ? 1 : 0) + (out.handover ? 1 : 0)
	};
}
export const total = (t: Record<Section, number>) => Object.values(t).reduce((s, n) => s + n, 0);
