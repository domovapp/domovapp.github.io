/** Нов случаен номер на запис. */
export function newId(prefix = ''): string {
	const rnd = globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36);
	return prefix + rnd.replace(/-/g, '').slice(0, 12);
}
