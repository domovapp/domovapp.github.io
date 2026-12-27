/**
 * Демото (RG-168): истинската програма върху измислен вход, който живее само в паметта на страницата. Затворена или
 * презаредена страница започва отначало. На устройството остава единствено бележка за раздела, че е отворено демо.
 */
import type { Ask } from '../core/resident.ts';
import type { StoredBook } from './db.ts';
import type { People } from './people.ts';

/** Мястото на книгата от демото. Истинска книга не може да е с този номер. */
export const DEMO = 'demo';
const KEY = 'domovapp-demo';

let here = false;
export function inDemo(): boolean {
	if (__SERVER__) return false;
	try {
		return here || sessionStorage.getItem(KEY) === '1';
	} catch {
		return here;
	}
}
export function markDemo(on: boolean): void {
	here = on;
	try {
		if (on) sessionStorage.setItem(KEY, '1');
		else sessionStorage.removeItem(KEY);
	} catch {
		// Без хранилище демото работи до презареждане.
	}
}

export interface Demo {
	rec: StoredBook;
	/** Снимките, които човекът добави, докато пробва. */
	files: Map<string, Blob>;
	asks: Ask[];
}
type Host = Window & { domovappDemo?: Promise<Demo> };

/** Екранът на съседа е в рамка на същата страница: двамата гледат една и съща книга. */
function host(): Host {
	try {
		const up = window.parent as Host;
		return up !== window && up.domovappDemo ? up : window;
	} catch {
		return window;
	}
}
async function make(): Promise<Demo> {
	const [{ demoHouse, HOUSE }, { todayIso }, { extract }] = await Promise.all([import('../sample/house.ts'), import('../core/months.ts'), import('./people.ts')]);
	const made: { entries: StoredBook['entries']; people: People } = extract(demoHouse(todayIso()));
	return { rec: { id: DEMO, name: HOUSE, ...made, updatedAt: new Date().toISOString(), rev: 1 }, files: new Map(), asks: [] };
}
export const demo = (): Promise<Demo> => (host().domovappDemo ??= make());
/** „Започни отначало“. */
export const restartDemo = (): Promise<Demo> => (host().domovappDemo = make());
