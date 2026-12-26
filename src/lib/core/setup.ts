/** Създаване на нова етажна собственост от отговорите в съветника (EF-02). */
import { evenFloors } from './floors.ts';
import { newId, type Entry, type Op } from './ops.ts';
import type { Category, Settings, Unit, UnitKind } from './types.ts';
import { cap, entranceName, unitName } from './names.ts';

export { MIN_WAGE } from './wage.ts';

export interface EntranceInput {
	name: string;
	/** Номер на първия имот. */
	from: number;
	/** Номер на последния имот. */
	to: number;
	/** Брой етажи с имоти. */
	floors: number;
	/** Етажът на първия имот (обикновено 1). */
	firstFloor: number;
	/** Имоти на всеки етаж, отдолу нагоре (RG-65). Без него — поравно. */
	perFloor?: number[];
	/** Други имоти във входа: гаражи, паркоместа, мазета, магазини — по брой. */
	extra?: Partial<Record<UnitKind, number>>;
}

/** Как се номерират и на кой етаж са имотите, създадени наведнъж. */
const EXTRA: Array<[UnitKind, string, number]> = [
	['shop', 'М', 0],
	['garage', 'Г', 0],
	['parking', 'П', 0],
	['storage', 'С', -1]
];

export interface BuildingInput {
	name: string;
	entrances: EntranceInput[];
}

export interface SetupInput {
	settings: Settings;
	buildings: BuildingInput[];
	/** Категориите с правилата. Без тях — DEFAULT_CATEGORIES. */
	categories?: Array<Omit<Category, 'id'>>;
}

export const DEFAULT_CATEGORIES: Array<Omit<Category, 'id'>> = [
	{ name: 'Ток общи части', method: 'equal' },
	{ name: 'Ток асансьор', method: 'equal' },
	{ name: 'Поддръжка на асансьора', method: 'equal' },
	{ name: 'Почистване', method: 'perResident' },
	{ name: 'Ремонти', method: 'idealParts' },
	{ name: 'Други', method: 'equal' }
];

/** Видове, които обичайно участват в поддръжката. Другите се избират при настройката. */
export const LIVING_KINDS: UnitKind[] = ['apartment', 'shop', 'office', 'studio'];

/** Правилото по закона (ЗУЕС): поддръжката на човек (чл. 51), ремонтите по идеални части (чл. 48). */
export function lawful(c: Omit<Category, 'id'>): Omit<Category, 'id'> {
	const method = c.method === 'idealParts' ? 'idealParts' : 'perResident';
	return { ...c, method, exceptFloors: undefined, decision: undefined, noPets: method === 'perResident' && !petsPay(c.name) ? true : undefined };
}
/** За какво се плаща и за животните: ток, вода, отопление, чистене и абонамент за асансьора (чл. 51, ал. 7). */
export const petsPay = (name: string): boolean => /ток|електр|осветл|вод[аоен]|отопл|парно|чист|хигиен|асансь/i.test(name);

export function newUnit(entranceId: string, number: string, floor: number, kind: UnitKind = 'apartment'): Unit {
	return {
		id: newId('u'),
		entranceId,
		number,
		kind,
		floor,
		residents: 1,
		kidsUnder6: 0,
		pets: 0,
		occupancy: 'occupied',
		participates: true,
		opening: 0
	};
}

export function setupOps(input: SetupInput): Array<{ op: Op; text: string }> {
	const out: Array<{ op: Op; text: string }> = [];
	out.push({ op: { t: 'init', settings: input.settings }, text: `Създадена е етажната собственост „${input.settings.name}“` });
	for (const b of input.buildings) {
		const buildingId = newId('b');
		out.push({ op: { t: 'put', c: 'buildings', r: { id: buildingId, name: b.name } }, text: `Сграда „${b.name}“` });
		for (const e of b.entrances) {
			const entranceId = newId('e');
			out.push({ op: { t: 'put', c: 'entrances', r: { id: entranceId, buildingId, name: e.name } }, text: cap(entranceName(e)) });
			const count = Math.max(0, e.to - e.from + 1);
			const floors = (e.perFloor ?? evenFloors(count, e.floors)).flatMap((n, i) => Array<number>(Math.max(0, n)).fill(e.firstFloor + i));
			for (let i = 0; i < count; i++) {
				const unit = newUnit(entranceId, String(e.from + i), floors[i] ?? floors.at(-1) ?? e.firstFloor);
				out.push({ op: { t: 'put', c: 'units', r: unit }, text: unitName(unit) });
			}
			for (const [kind, letter, floor] of EXTRA) {
				for (let i = 1; i <= (e.extra?.[kind] ?? 0); i++) {
					const unit: Unit = { ...newUnit(entranceId, `${letter}${i}`, floor, kind), ...(kind === 'shop' ? {} : { residents: 0, occupancy: 'empty' as const }) };
					out.push({ op: { t: 'put', c: 'units', r: unit }, text: unitName(unit) });
				}
			}
		}
	}
	for (const c of input.categories ?? DEFAULT_CATEGORIES) {
		out.push({ op: { t: 'put', c: 'categories', r: { id: newId('c'), ...c } }, text: `Категория „${c.name}“` });
	}
	return out;
}

/** Превръща операции в записи в историята с номер и време. */
export function toEntries(items: Array<{ op: Op; text: string }>, start = 1, at = new Date().toISOString()): Entry[] {
	return items.map((x, i) => ({ n: start + i, at, text: x.text, op: x.op }));
}
