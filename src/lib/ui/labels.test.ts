import { expect, it } from 'vitest';
import { statements } from '../core/report.ts';
import { demoBook } from '../sample/demo.ts';
import { statementText } from './labels.ts';

it('с „дължите“ сумата е без минус (RG-165)', () => {
	const book = demoBook;
	const month = book.expenses.map((e) => e.month).sort().at(-1)!;
	const all = statements(book, month);
	const last = (s: (typeof all)[number]) => statementText(book, month, s).split('\n').find((x) => x.startsWith('Сметка към'))!;
	const owes = all.find((s) => s.closing < 0)!;
	const ahead = all.find((s) => s.closing > 0)!;
	expect(last(owes)).toMatch(/: дължите \d[\d\s\u00a0]*,\d\d\s€$/);
	expect(last(ahead)).toMatch(/: платено напред \d[\d\s\u00a0]*,\d\d\s€$/);
	expect(last({ ...owes, closing: 0 })).toMatch(/: 0,00\s€$/);
});
