import { describe, expect, it } from 'vitest';
import { apply, type Op } from './ops.ts';
import { newUnit } from './setup.ts';
import { ending, todos, total } from './todos.ts';
import type { Book } from './types.ts';

const TODAY = '2026-12-27';
const book = (...more: Op[]) =>
	(
		[
			{ t: 'init', settings: { name: 'Измислен', startMonth: '2026-01', openingCash: 0, fund: { method: 'off', amount: 0 }, minWage: {} } },
			{ t: 'put', c: 'buildings', r: { id: 'b', name: 'Б' } },
			{ t: 'put', c: 'entrances', r: { id: 'e', buildingId: 'b', name: 'А' } },
			{ t: 'put', c: 'units', r: { ...newUnit('e', '1', 1), id: 'u1' } },
			...more
		] as Op[]
	).reduce<Book | null>(apply, null)!;
const issue = (id: string, state: string): Op => ({ t: 'put', c: 'issues', r: { id, state, title: 'Лампа', text: '', date: TODAY, steps: [] } }) as unknown as Op;
const doc = (id: string, until?: string): Op => ({ t: 'put', c: 'docs', r: { id, title: 'Договор', kind: 'contract', date: '2026-01-01', until, files: [] } }) as unknown as Op;

describe('какво чака домоуправителя (RG-162)', () => {
	it('празна книга: нищо', () => expect(total(todos(book(), TODAY))).toBe(0));
	it('брои само това, което може да се свърши', () => {
		const b = book(issue('i1', 'new'), issue('i2', 'done'), doc('d1', '2027-01-20'), doc('d2', '2027-06-01'), doc('d3', '2026-12-01'), doc('d4'));
		expect(todos(b, TODAY, { asks: 2, bills: 3 })).toEqual({ expenses: 3, bank: 0, assembly: 0, documents: 1, issues: 1, neighbors: 2, settings: 0 });
		expect(ending(b, TODAY).map((d) => d.id)).toEqual(['d1']);
		expect(total(todos(b, TODAY, { asks: 0, bills: 0, handover: true }))).toBe(3);
	});
	it('липсва минималната заплата за годината, а фондът се смята по нея', () => {
		const fund = (method: string, floor?: true) => book({ t: 'settings', settings: { fund: { method, amount: 1000, floor } } } as unknown as Op);
		const at = (b: Book, d: string) => todos(b, d).settings;
		expect(at(fund('legalMin'), TODAY)).toBe(0);
		expect([at(fund('legalMin'), '2035-02-01'), at(fund('idealParts', true), '2035-02-01'), at(fund('idealParts'), '2035-02-01')]).toEqual([1, 1, 0]);
	});
});
