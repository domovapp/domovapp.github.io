import { describe, expect, it } from 'vitest';
import { chargesForMonth } from '../core/ledger.ts';
import { apply, FORMAT_VERSION, type Op } from '../core/ops.ts';
import { newUnit, toEntries } from '../core/setup.ts';
import type { Book, Charge } from '../core/types.ts';
import { readBackup } from './backup.ts';

const ops: Op[] = [
	{ t: 'init', settings: { name: 'Измислен вход', startMonth: '2027-01', openingCash: 0, fund: { method: 'off', amount: 0 }, minWage: {} } },
	{ t: 'put', c: 'buildings', r: { id: 'b', name: 'Б' } },
	{ t: 'put', c: 'entrances', r: { id: 'e', buildingId: 'b', name: 'А' } },
	{ t: 'put', c: 'categories', r: { id: 'eq', name: 'Ток', method: 'equal' } },
	...[1, 2].map((n): Op => ({ t: 'put', c: 'units', r: { ...newUnit('e', String(n), 1), id: `u${n}` } })),
	{ t: 'put', c: 'expenses', r: { id: 'x', month: '2027-01', categoryId: 'eq', amount: 2000, scope: { level: 'all' }, paid: { from: 'cash' } } }
];
const book = ops.reduce<Book | null>(apply, null)!;
const archive = (change: (c: Charge) => Charge, version = FORMAT_VERSION) => {
	const close: Op = { t: 'close', month: '2027-01', at: '2027-02-01T10:00:00.000Z', charges: chargesForMonth(book, '2027-01').map(change) };
	const entries = toEntries([...ops, close].map((op) => ({ op, text: '' })));
	return new File([JSON.stringify({ format: 'domovapp', version, exportedAt: '2027-02-02T10:00:00.000Z', book: { id: 'k', name: 'Измислен вход', entries, people: {} } })], 'arhiv.json');
};

describe('отваряне на архив', () => {
	it('истинският се отваря без забележки', async () => {
		expect(await readBackup(archive((c) => c))).toMatchObject({ units: 2, expenses: 1, odd: [] });
	});
	it('архив с преместени дялове се отваря, но казва къде (RG-148)', async () => {
		const { odd } = await readBackup(archive((c) => ({ ...c, amount: c.unitId === 'u1' ? 0 : 2000 })));
		expect(odd).toEqual(['януари 2027 г.: Ап. 1: 0,00\u00a0€ вместо 10,00\u00a0€; Ап. 2: 20,00\u00a0€ вместо 10,00\u00a0€']);
	});
	it('дробни центове и непознат имот не се отварят', async () => {
		await expect(readBackup(archive((c) => ({ ...c, amount: c.amount + 0.5 })))).rejects.toThrow('повреден');
		await expect(readBackup(archive((c) => ({ ...c, unitId: 'няма' })))).rejects.toThrow('повреден');
	});
	it('архив от по-нова версия се отказва', async () => {
		await expect(readBackup(archive((c) => c, FORMAT_VERSION + 1))).rejects.toThrow('по-нова версия');
	});
});
