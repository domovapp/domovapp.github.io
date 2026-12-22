/** Предпочитан изглед на таблото. Ако браузърът не помни, остава фасадата. */
const KEY = 'domovapp.view';
export function remembered(): 'facade' | 'table' {
	try {
		return localStorage.getItem(KEY) === 'table' ? 'table' : 'facade';
	} catch {
		return 'facade';
	}
}
export function remember(v: 'facade' | 'table'): void {
	try {
		localStorage.setItem(KEY, v);
	} catch {
		// Не е важно.
	}
}
