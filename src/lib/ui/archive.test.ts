import { describe, expect, it } from 'vitest';
import { apply, emptyBook } from '../core/ops.ts';
import { residentView } from '../core/resident.ts';
import { setupOps } from '../core/setup.ts';
import type { Book, Doc, Payment, Ruling } from '../core/types.ts';
import { archive, search } from './archive.ts';

const TODAY = '2027-02-10';
function book(): Book {
	const ops = setupOps({ settings: { name: 'Проба', startMonth: '2026-11', openingCash: 0, fund: { method: 'off', amount: 0 }, minWage: {} }, buildings: [{ name: 'Блок 1', entrances: [{ name: 'А', from: 1, to: 3, floors: 3, firstFloor: 1 }] }], categories: [{ name: 'Ток', method: 'equal' }] });
	let b = ops.reduce<Book>((x, { op }) => apply(x, op), emptyBook({} as Book['settings']));
	const put = (c: string, r: object) => (b = apply(b, { t: 'put', c, r } as never));
	const doc = (id: string, kind: Doc['kind'], title: string, date: string, shared: boolean) => put('docs', { id, kind, title, date, files: [], ...(shared ? { shared } : {}), note: 'вътрешна бележка' });
	doc('d1', 'invoice', 'Ремонт на асансьора', '2027-01-15', true);
	doc('d2', 'contract', 'Договор за почистване', '2026-12-01', true);
	doc('d3', 'letter', 'Писмо от съсед', '2027-01-20', false);
	put('rulings', { id: 'r1', no: 4, date: '2027-01-09', kind: 'manager', title: 'Нова брава', text: 'Сменя се ключалката на мазето.' } satisfies Ruling);
	const pay = (id: string, unit: number, receipt: number) => put('payments', { id, unitId: b.units[unit].id, amount: 2000, date: '2027-01-05', method: 'cash', receipt, note: 'за вас' } as Payment);
	pay('p1', 0, 7);
	pay('p2', 1, 8);
	return b;
}
const b = book();
const list = archive(residentView(b, [b.units[0].id], TODAY), TODAY);
const names = (x: typeof list) => x.map((i) => i.title);

describe('документите при съседа (RG-133)', () => {
	it('отчетите, решенията, документите и неговите разписки са в един списък, новите отгоре', () => {
		expect(names(list)).toEqual(['Отчет за 2027 г. до момента', 'Отчет за януари 2027 г.', 'Ремонт на асансьора', '№ 4. Нова брава', expect.stringMatching(/^Разписка № 7, 20,00/), 'Отчет за 2026 г.', 'Отчет за декември 2026 г.', 'Договор за почистване', 'Отчет за ноември 2026 г.']);
	});
	it('скритото, чуждите разписки и бележките за домоуправителя ги няма', () => {
		const all = JSON.stringify(list);
		for (const x of ['Писмо от съсед', '№ 8', 'вътрешна', 'за вас']) expect(all).not.toContain(x);
	});
	it('търси се по дума от заглавието, текста, вида и месеца', () => {
		expect(names(search(list, 'асансьор', 'all', ''))).toEqual(['Ремонт на асансьора']);
		expect(names(search(list, 'КЛЮЧАЛКА', 'all', ''))).toEqual(['№ 4. Нова брава']);
		expect(names(search(list, 'договор', 'all', ''))).toEqual(['Договор за почистване']);
		expect(names(search(list, 'отчет декември', 'all', ''))).toEqual(['Отчет за 2026 г.', 'Отчет за декември 2026 г.']);
		expect(search(list, 'басейн', 'all', '')).toEqual([]);
	});
	it('година и вид стесняват списъка', () => {
		expect(names(search(list, '', 'bills', ''))).toEqual(['Ремонт на асансьора', 'Договор за почистване']);
		expect(names(search(list, '', 'reports', '2026'))).toEqual(['Отчет за 2026 г.', 'Отчет за декември 2026 г.', 'Отчет за ноември 2026 г.']);
		expect(search(list, '', 'mine', '')).toHaveLength(1);
	});
});
