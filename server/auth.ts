import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

export const MIN_PASSWORD = 10;
const COST = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const derive = (password: string, salt: Buffer) =>
	new Promise<Buffer>((ok, no) => scrypt(password.normalize('NFKC'), salt, 32, COST, (e, key) => (e ? no(e) : ok(key))));

export async function hashPassword(password: string): Promise<string> {
	const salt = randomBytes(16);
	return `scrypt$${salt.toString('base64')}$${(await derive(password, salt)).toString('base64')}`;
}
/** Без записана парола смята напразно, за да не личи по времето дали имейлът съществува. */
export async function checkPassword(password: string, saved: string | null | undefined): Promise<boolean> {
	const [, salt, key] = (saved ?? '').split('$');
	const got = await derive(password, Buffer.from(salt || 'domovapp', 'base64'));
	const want = Buffer.from(key ?? '', 'base64');
	return !!saved && want.length === got.length && timingSafeEqual(want, got);
}

/** Спира налучкването: след max грешки за window минути. */
export class Limiter {
	private hits = new Map<string, { n: number; until: number }>();
	private max: number;
	private window: number;
	constructor(max: number, minutes: number) {
		this.max = max;
		this.window = minutes * 60_000;
	}
	/** Минути до следващия опит; 0 — може. */
	wait(key: string): number {
		const h = this.hits.get(key);
		if (!h || h.until < Date.now()) return 0;
		return h.n >= this.max ? Math.ceil((h.until - Date.now()) / 60_000) : 0;
	}
	fail(key: string): void {
		const h = this.hits.get(key);
		const n = h && h.until >= Date.now() ? h.n + 1 : 1;
		this.hits.set(key, { n, until: Date.now() + this.window });
		if (this.hits.size > 10_000) for (const [k, v] of this.hits) if (v.until < Date.now()) this.hits.delete(k);
	}
	clear = (key: string) => this.hits.delete(key);
}

/** Код за първото влизане: лесен за преписване, без О/0 и 1/I. */
export function setupCode(): string {
	const abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
	// 31 знака: остатъкът от 256 е пренебрежим за еднократен код с ограничен брой опити.
	return [...randomBytes(12)].map((b) => abc[b % abc.length]).join('').replace(/(.{4})(?=.)/g, '$1-');
}
