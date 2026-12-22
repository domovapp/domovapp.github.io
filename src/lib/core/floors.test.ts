import { describe, expect, it } from 'vitest';
import { evenFloors, floorCounts, moveFloors, resizeFloors } from './floors.ts';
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
