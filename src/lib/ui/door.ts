/**
 * Вратата към сградата (RG-107): съседът идва от общото приложение и посочва своята сграда.
 * Тук се пази само адресът ѝ, на това устройство. Входът и данните са на нейния сървър.
 */
const KEY = 'domovapp.house';

/** Домашна мрежа: само там адресът може да е без https. */
const HOME = /^(localhost|127(\.\d+){3}|10(\.\d+){3}|192\.168(\.\d+){2}|172\.(1[6-9]|2\d|3[01])(\.\d+){2}|[a-z0-9-]+\.local)$/;

/** Адрес, връзка от имейл или от бележката. null, ако не е адрес на сграда. */
export function houseLink(raw: string, here = ''): { origin: string; href: string } | null {
	const s = raw.trim();
	if (!s || /\s/.test(s)) return null;
	const typed = /^[a-z][a-z0-9+.-]*:\/\//i.test(s);
	let u: URL;
	try {
		u = new URL(typed ? s : `https://${s}`);
	} catch {
		return null;
	}
	const home = HOME.test(u.hostname);
	if (!typed && home) u = new URL(`http://${s}`);
	if (u.username || u.password || (u.protocol !== 'https:' && !(home && u.protocol === 'http:'))) return null;
	if (!home && !/^[^.]+(\.[^.]+)+$/.test(u.hostname)) return null;
	// Самото общо приложение не е сграда.
	if (u.origin === here || u.hostname === 'domovapp.github.io') return null;
	// Личният код стои след #; друго от връзката не се носи.
	const enters = u.pathname.replace(/\/$/, '') === '/login' && u.hash.length > 1;
	return { origin: u.origin, href: enters ? `${u.origin}/login${u.hash}` : `${u.origin}/` };
}

/** Отговаря ли там Domovapp Server. Грешен адрес не бива да води човека на чужда страница за вход. */
export async function isHouse(origin: string): Promise<boolean> {
	try {
		const r = await fetch(`${origin}/api/health`, { credentials: 'omit', signal: AbortSignal.timeout(8000) });
		const v = (await r.json()) as { ok?: boolean; version?: string };
		return r.ok && v.ok === true && typeof v.version === 'string';
	} catch {
		return false;
	}
}

export function savedHouse(): string | null {
	try {
		return houseLink(localStorage.getItem(KEY) ?? '')?.origin ?? null;
	} catch {
		return null;
	}
}
export function saveHouse(origin: string | null): void {
	try {
		if (origin) localStorage.setItem(KEY, origin);
		else localStorage.removeItem(KEY);
	} catch {
		// Частен режим: просто не се помни.
	}
}
