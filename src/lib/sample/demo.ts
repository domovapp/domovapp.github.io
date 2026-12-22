/**
 * Измислен вход за демонстрация и тестове.
 * Тук никога не се слагат реални имена, телефони или имейли.
 */
import { cents } from '../core/money.ts';
import { apply, type Op } from '../core/ops.ts';
import { MIN_WAGE, setupOps } from '../core/setup.ts';
import type { Book, Expense, Payment } from '../core/types.ts';

function build(): Book {
	// Постоянни номера: от тях зависи при кого пада излишният цент (RG-47).
	let n = 0;
	const newId = (prefix: string) => `${prefix}demo${++n}`;
	const ops: Op[] = setupOps({
		settings: {
			name: 'бл. 7, вх. А и Б (демо)',
			startMonth: '2026-10',
			openingCash: cents(214.6),
			fund: { method: 'fixed', amount: cents(3) },
			minWage: MIN_WAGE,
			holders: [
				{ id: 'main', name: 'Домоуправител' },
				{ id: 'k', name: 'Касиер' }
			],
			annual: { occupied: cents(70), empty: cents(35), dueMonth: 6 },
			onSale: 'keep'
		},
		buildings: [
			{
				name: 'Блок 7',
				entrances: [
					{ name: 'А', from: 1, to: 12, floors: 4, firstFloor: 1 },
					{ name: 'Б', from: 13, to: 21, floors: 3, firstFloor: 1 }
				]
			}
		]
	}).map((x) => x.op);

	let book: Book | null = null;
	for (const op of ops) book = apply(book, op);
	const b = book!;

	// Живущи, празни имоти, животни, освободен домоуправител, първи етаж без асансьор.
	const residents = [2, 3, 1, 4, 2, 0, 2, 3, 1, 2, 1, 2, 3, 2, 1, 0, 2, 4, 2, 1, 2];
	const areas = [68.4, 82.1, 55.7, 68.4, 82.1, 55.7, 68.4, 82.1, 55.7, 68.4, 82.1, 55.7, 61, 74, 49, 61, 74, 49, 61, 74, 49];
	const total = areas.reduce((s, a) => s + a, 0);
	const cat = (name: string) => b.categories.find((c) => c.name === name)!.id;
	b.units = b.units.map((u, i) => ({
		...u,
		residents: residents[i],
		kidsUnder6: i === 3 ? 1 : 0,
		pets: i === 4 ? 1 : 0,
		occupancy: residents[i] === 0 ? 'empty' : 'occupied',
		areaM2: areas[i],
		idealPart: Math.round((areas[i] / total) * 10000) / 100,
		excludedFrom: u.floor === 1 ? [cat('Ток асансьор'), cat('Поддръжка на асансьора')] : undefined,
		exempt: u.number === '12' ? { reason: 'Домоуправител — освободен вместо възнаграждение' } : undefined,
		opening: u.number === '5' ? cents(-12.5) : u.number === '9' ? cents(8) : u.number === '3' ? cents(-20) : 0
	}));

	const months = ['2026-10', '2026-11', '2026-12'];
	const monthly: Array<[string, number[]]> = [
		['Ток общи части', [6.85, 7.4, 7.91]],
		['Ток асансьор', [8.12, 8.3, 8.77]],
		['Поддръжка на асансьора', [35, 35, 35]],
		['Почистване', [40, 40, 40]]
	];
	const expenses: Expense[] = [];
	for (const [name, amounts] of monthly) {
		amounts.forEach((eur, i) =>
			expenses.push({ id: newId('x'), month: months[i], categoryId: cat(name), amount: cents(eur), scope: { level: 'all' }, paid: { from: 'cash' }, period: undefined })
		);
	}
	expenses.push({ id: newId('x'), month: '2026-11', categoryId: cat('Ремонти'), amount: cents(186), scope: { level: 'all' }, paid: { from: 'cash' }, note: 'Нова брава на входната врата на вход А' });
	expenses.push({ id: newId('x'), month: '2026-12', categoryId: cat('Други'), amount: cents(4.8), scope: { level: 'all' }, paid: { from: 'cash', refundTo: b.units[6].id }, doc: '0042', note: 'Крушки — купени от съсед, върнати от касата' });
	b.expenses = expenses;

	const paid: Record<string, number> = { '1': 40, '2': 60, '3': 30, '4': 70, '6': 35, '7': 60, '8': 25, '10': 60, '11': 50, '13': 45, '14': 50, '15': 30, '17': 55, '18': 70, '20': 40 };
	const payments: Payment[] = Object.entries(paid).map(([num, eur], i) => ({
		id: newId('p'),
		unitId: b.units.find((u) => u.number === num)!.id,
		date: `2026-12-${String(3 + (i % 20)).padStart(2, '0')}`,
		amount: cents(eur),
		method: i % 3 === 0 ? 'bank' : 'cash',
		receipt: i + 1,
		holder: i % 2 ? 'k' : 'main'
	}));
	b.payments = payments;
	b.transfers = [{ id: newId('t'), date: '2026-12-20', from: 'k', to: 'main', amount: cents(150), note: 'Предадено за ремонта' }];
	return b;
}

export const demoBook: Book = build();
