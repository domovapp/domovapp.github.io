/**
 * Кое е ново за съседа на това устройство (RG-164). Пазят се само номерата на вече видяното.
 * Първия път нищо не е ново: иначе новият съсед би видял двайсет стари обяви с червено.
 */
const key = (book: string, what: string) => `domovapp-vidyano-${what}-${book}`;

export function unseen(book: string, what: string, ids: string[]): number {
	try {
		const old = localStorage.getItem(key(book, what));
		if (old === null) {
			see(book, what, ids);
			return 0;
		}
		const known = new Set(JSON.parse(old) as string[]);
		return ids.filter((x) => !known.has(x)).length;
	} catch {
		return 0;
	}
}
export function see(book: string, what: string, ids: string[]): void {
	try {
		localStorage.setItem(key(book, what), JSON.stringify(ids));
	} catch {
		// Без хранилище просто няма значка.
	}
}
