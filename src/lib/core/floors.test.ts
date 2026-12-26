import { describe, expect, it } from 'vitest';
import { evenFloors, flat, floorCounts, levels, moveFloors, onFloors, resizeFloors, usualFloor } from './floors.ts';
import { monthsText } from './months.ts';
import type { UnitKind } from './types.ts';
import { apply } from './ops.ts';
import { newUnit, setupOps } from './setup.ts';
import type { Book } from './types.ts';

const settings = { name: 'Тест', startMonth: '2027-01', openingCash: 0, fund: { method: 'off' as const, amount: 0 }, minWage: {} };
const build = (perFloor?: number[]) => {
	let b: Book | null = null;
	for (const { op } of setupOps({ settings, buildings: [{ name: 'Блок', entrances: [{ name: 'А', from: 1, to: 14, floors: 4, firstFloor: 1, perFloor }] }] })) b = apply(b, op);
	return b!;
};

describe('етажи с различен брой имоти (RG-65)', () => {
	it('поравно: последният етаж поема остатъка', () => {
		expect(evenFloors(20, 5)).toEqual([4, 4, 4, 4, 4]);
		expect(evenFloors(14, 4)).toEqual([4, 4, 4, 2]);
		expect(evenFloors(3, 5)).toEqual([1, 1, 1, 0, 0]);
		expect(evenFloors(0, 0)).toEqual([0]);
	});
	it('съветникът прави етажите, както са посочени', () => {
		expect(floorCounts(build().units)).toEqual([1, 2, 3].map((floor) => ({ floor, count: 4 })).concat({ floor: 4, count: 2 }));
		const b = build([3, 5, 4, 2]);
		expect(floorCounts(b.units).map((f) => f.count)).toEqual([3, 5, 4, 2]);
		expect(b.units.filter((u) => u.floor === 2).map((u) => u.number)).toEqual(['4', '5', '6', '7', '8']);
	});
	it('етаж без имоти се прескача', () => {
		const b = build([4, 0, 6, 4]);
		expect(floorCounts(b.units).map((f) => f.floor)).toEqual([1, 3, 4]);
	});
	it('друг брой етажи пази въведеното', () => {
		expect(resizeFloors([3, 5, 4], 5)).toEqual([3, 5, 4, 4, 4]);
		expect(resizeFloors([3, 5, 4], 2)).toEqual([3, 5]);
	});
	it('преподрежда вече въведени имоти, без да разбърква реда', () => {
		const units = [...build().units, newUnit('e', 'Г1', 0, 'garage')];
		const moved = moveFloors(units, [{ floor: 0, count: 1 }, { floor: 1, count: 3 }, { floor: 2, count: 5 }, { floor: 3, count: 4 }, { floor: 4, count: 2 }])!;
		expect(moved.map((u) => [u.number, u.floor])).toEqual([['4', 2]]);
		expect(moveFloors(units, [{ floor: 1, count: 3 }])).toBeNull();
	});
});

describe('входът като чертеж (RG-157)', () => {
	const u = (number: string, floor: number, kind: UnitKind = 'apartment') => ({ ...newUnit('e', number, floor, kind), id: number });
	const show = (l: ReturnType<typeof levels>) => ({ above: l.above.map((x) => `${x.floor}: ${x.units.map((y) => y.number).join(' ')}`), below: l.below.map((x) => `${x.floor} ${x.kind ?? '-'}: ${x.units.map((y) => y.number).join(' ')}`) });
	it('първият етаж е долу, а гаражи, паркоместа и мазета са под земята, всяко със своя ред', () => {
		const list = [u('1', 1), u('2', 1), u('3', 2), u('С1', -1, 'storage'), u('П1', 0, 'parking'), u('Г1', 0, 'garage'), u('Г2', -2, 'garage'), u('М1', 0, 'shop')];
		expect(show(levels(list))).toEqual({ above: ['2: 3', '1: 1 2', '0: М1'], below: ['0 garage: Г1', '0 parking: П1', '-1 storage: С1', '-2 garage: Г2'] });
	});
	it('и когато всичко е записано на етаж 1, както го връщат чужди файлове', () => {
		expect(show(levels([u('1', 1), u('Г1', 1, 'garage'), u('С1', 1, 'storage'), u('П1', 1, 'parking')]))).toEqual({ above: ['1: 1'], below: ['0 garage: Г1', '0 parking: П1', '0 storage: С1'] });
	});
	it('таванското остава горе; жилище под земята се казва с етажа си; сграда само с гаражи няма подземие', () => {
		expect(show(levels([u('1', 1), u('Т1', 6, 'storage'), u('9', -1)]))).toEqual({ above: ['6: Т1', '1: 1'], below: ['-1 -: 9'] });
		expect(show(levels([u('Г1', 0, 'garage'), u('Г2', 1, 'garage')]))).toEqual({ above: ['1: Г2', '0: Г1'], below: [] });
	});
	it('нито един имот не се губи от чертежа', () => {
		const kinds: UnitKind[] = ['apartment', 'garage', 'parking', 'storage', 'shop', 'office', 'studio', 'other'];
		const list = kinds.flatMap((k, i) => [-3, -1, 0, 1, 2, 7].map((f) => u(`${i}/${f}`, f, k)));
		const l = levels(list);
		expect([...l.above, ...l.below].flatMap((x) => x.units).length).toBe(list.length);
	});
	it('по етажи се подреждат само жилищата и магазините (RG-159)', () => {
		const list = [...Array.from({ length: 8 }, (_, i) => u(String(i + 1), 1)), u('Г1', 1, 'garage')];
		expect(flat(list)).toBe(true);
		expect(onFloors(list)).toHaveLength(8);
		const moved = moveFloors(onFloors(list), [{ floor: 1, count: 2 }, { floor: 2, count: 6 }])!;
		expect(moved.map((x) => x.number)).toEqual(['3', '4', '5', '6', '7', '8']);
		expect(flat(list.map((x) => moved.find((y) => y.id === x.id) ?? x))).toBe(false);
		expect(flat(list.slice(0, 4))).toBe(false);
	});
	it('обичайният етаж', () => expect((['apartment', 'garage', 'parking', 'storage', 'shop'] as UnitKind[]).map(usualFloor)).toEqual([1, 0, 0, -1, 1]));
});

describe('месеци с думи (RG-160)', () => {
	it('поредните стават период', () => {
		expect(monthsText(['2026-03', '2026-01', '2026-02', '2026-05'])).toBe('януари–март 2026 г., май 2026 г.');
		expect(monthsText(['2026-12', '2027-01'])).toBe('декември 2026 г. – януари 2027 г.');
	});
});
