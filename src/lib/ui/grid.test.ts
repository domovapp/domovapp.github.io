import { describe, expect, it } from 'vitest';
import { cellText, compareCells, plainEur, toCsv } from './grid.ts';

describe('таблица', () => {
	it('подрежда номерата като числа, а празните са последни', () => {
		const list = ['10', '', '9', '7А', undefined, '7'];
		expect([...list].sort((a, b) => compareCells(a, b, 1))).toEqual(['7', '7А', '9', '10', '', undefined]);
		expect([...list].sort((a, b) => compareCells(a, b, -1)).slice(0, 2)).toEqual(['10', '9']);
	});
	it('файлът за Excel: запетая в сумите, кавички, без формули', () => {
		const csv = toCsv([{ label: 'Имот' }, { label: 'Сума', kind: 'eur' }, { label: 'Дата', kind: 'date' }], [['=1+1', -123456, '2027-01-05'], ['а; "б"', 5, null], ['-3', 0, null]]);
		expect(csv).toBe('\uFEFFИмот;Сума;Дата\r\n\'=1+1;-1234,56;' + cellText('2027-01-05', 'date') + '\r\n"а; ""б""";0,05;\r\n-3;0,00;\r\n');
	});
	it('сума без знак', () => expect([plainEur(0), plainEur(1234), plainEur(-50)]).toEqual(['–', '12,34', '−0,50']));
});
