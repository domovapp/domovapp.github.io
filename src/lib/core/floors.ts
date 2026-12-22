/** Имотите по етажи (RG-65): всеки етаж може да е с различен брой. */
import type { Unit } from './types.ts';

/** По колко имота има на етаж, ако се разделят поравно: последният поема остатъка. */
export function evenFloors(count: number, floors: number): number[] {
	const n = Math.max(1, Math.floor(floors) || 1);
	const per = Math.max(1, Math.ceil(count / n));
	return Array.from({ length: n }, (_, i) => Math.min(per, Math.max(0, count - i * per)));
}

/** Друг брой етажи: горните се махат, а новите са като досегашния последен. */
export function resizeFloors(list: number[], floors: number): number[] {
	const n = Math.min(60, Math.max(1, Math.floor(floors) || 1));
	return Array.from({ length: n }, (_, i) => list[i] ?? list.at(-1) ?? 1);
}

export interface FloorCount {
	floor: number;
	count: number;
}

/** Етажите на един вход, от най-ниския нагоре. */
export function floorCounts(units: Unit[]): FloorCount[] {
	const by = new Map<number, number>();
	for (const u of units) by.set(u.floor, (by.get(u.floor) ?? 0) + 1);
	return [...by].map(([floor, count]) => ({ floor, count })).sort((a, b) => a.floor - b.floor);
}

/**
 * Подрежда имотите на вход по новия брой на етаж, без да разбърква реда им отдолу нагоре.
 * Връща само имотите, които си сменят етажа, или null, ако броят не излиза.
 */
export function moveFloors(units: Unit[], plan: FloorCount[]): Unit[] | null {
	const order = units.map((u, i) => ({ u, i })).sort((a, b) => a.u.floor - b.u.floor || a.i - b.i);
	const floors = [...plan].sort((a, b) => a.floor - b.floor).flatMap((p) => Array<number>(Math.max(0, p.count)).fill(p.floor));
	if (floors.length !== order.length) return null;
	return order.flatMap(({ u }, i) => (u.floor === floors[i] ? [] : [{ ...u, floor: floors[i] }]));
}
