/** Имотите по етажи (RG-65): всеки етаж може да е с различен брой. */
import type { Unit, UnitKind } from './types.ts';

/** Гаражи, паркоместа и мазета, по реда, в който се чертаят под земята. */
const BELOW: UnitKind[] = ['garage', 'parking', 'storage'];
const isExtra = (u: Pick<Unit, 'kind'>) => BELOW.includes(u.kind);

/** Етажът, когато не е казан: мазето е под земята, гаражът и паркомястото — на нулата, другото — на първия. */
export const usualFloor = (kind: UnitKind) => (kind === 'storage' ? -1 : BELOW.includes(kind) ? 0 : 1);

export interface Level {
	floor: number;
	/** Само за нивата под земята с гаражи, паркоместа или мазета. */
	kind?: UnitKind;
	units: Unit[];
}

/**
 * Входът като чертеж (RG-157): етажите отгоре надолу, а под земята — гаражите, паркоместата и мазетата.
 * Таванско помещение или гараж, записани на етаж 2 и нагоре, остават на етажа си. Вход само с гаражи няма подземие.
 */
export function levels(units: Unit[]): { above: Level[]; below: Level[] } {
	const whole = units.some((u) => !isExtra(u));
	const above = new Map<number, Level>();
	const below = new Map<string, Level>();
	for (const u of units) {
		const kind = whole && isExtra(u) && u.floor < 2 ? u.kind : undefined;
		const floor = kind ? Math.min(u.floor, 0) : u.floor;
		if (kind || (whole && floor < 0)) {
			const k = `${floor}|${kind ?? ''}`;
			(below.get(k) ?? below.set(k, { floor, kind, units: [] }).get(k)!).units.push(u);
		} else (above.get(floor) ?? above.set(floor, { floor, units: [] }).get(floor)!).units.push(u);
	}
	const rank = (l: Level) => (l.kind ? BELOW.indexOf(l.kind) : -1);
	return { above: [...above.values()].sort((a, b) => b.floor - a.floor), below: [...below.values()].sort((a, b) => b.floor - a.floor || rank(a) - rank(b)) };
}

/** Имотите, които се подреждат по етажи: без гаражите, паркоместата и мазетата, ако има и други. */
export const onFloors = (units: Unit[]) => (units.some((u) => !isExtra(u)) ? units.filter((u) => !isExtra(u)) : units);

/** Много апартаменти на един-единствен етаж: етажите не са въведени. */
export function flat(units: Unit[]): boolean {
	const list = onFloors(units);
	return list.length > 6 && new Set(list.map((u) => u.floor)).size === 1;
}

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
