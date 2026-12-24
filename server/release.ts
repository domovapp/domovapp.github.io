/**
 * Изданията на Domovapp в GitHub. Във всяко има release.json (scripts/release-json.mjs): версията, какво е новото и
 * отпечатък на всеки инсталатор. Пита се само за файла; за сградата не се праща нищо.
 */
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, renameSync, rmSync, statSync } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export const RELEASES = 'https://github.com/domovapp/domovapp.github.io/releases';

export interface Note {
	version: string;
	date: string;
	items: string[];
}
export interface Release {
	version: string;
	/** Кога е излязло, ISO. */
	at: string;
	files: Record<string, { sha256: string; size: number }>;
	/** Какво е новото в последните версии, най-новата първа. */
	notes: Note[];
}

const VERSION = /^\d{1,5}\.\d{1,5}\.\d{1,5}$/;
/** 0.9.0 е преди 0.14.0. Непозната версия не е по-нова от нищо. */
export function newer(a: string, b: string): boolean {
	if (!VERSION.test(a) || !VERSION.test(b)) return false;
	const [x, y] = [a, b].map((v) => v.split('.').map(Number));
	for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
	return false;
}

/** Инсталаторът за този компютър. */
export function installerName(platform = process.platform as string, arch = process.arch as string): string | null {
	if (platform === 'win32') return 'Domovapp-Server-Setup.exe';
	if (platform === 'darwin') return 'Domovapp-Server-Mac.pkg';
	if (platform === 'linux' && (arch === 'x64' || arch === 'arm64')) return `Domovapp-Server-Linux-${arch}.deb`;
	return null;
}

/** Чете release.json и не вярва на нищо в него. */
export function readRelease(v: unknown): Release {
	const r = v as Partial<Release> | null;
	const bad = () => new Error('release.json');
	if (typeof r !== 'object' || !r || typeof r.version !== 'string' || !VERSION.test(r.version) || typeof r.files !== 'object' || !r.files) throw bad();
	const files: Release['files'] = {};
	for (const [name, f] of Object.entries(r.files)) {
		if (!/^[\w.-]{1,80}$/.test(name) || !/^[0-9a-f]{64}$/.test(f?.sha256) || !(f.size > 0)) throw bad();
		files[name] = { sha256: f.sha256, size: Number(f.size) };
	}
	const text = (x: unknown, max: number) => (typeof x === 'string' ? x.slice(0, max) : '');
	const notes = (Array.isArray(r.notes) ? r.notes : []).slice(0, 20).map((n) => ({ version: text(n?.version, 20), date: text(n?.date, 20), items: (Array.isArray(n?.items) ? n.items : []).slice(0, 30).map((x) => text(x, 600)) }));
	return { version: r.version, at: Number.isNaN(Date.parse(String(r.at))) ? '' : String(r.at), files, notes };
}

/** Последното издание или точно определено. */
export async function getRelease(base = RELEASES, version?: string): Promise<Release> {
	const r = await fetch(`${base}/${version ? `download/v${version}` : 'latest/download'}/release.json`, { headers: { 'user-agent': 'domovapp' }, signal: AbortSignal.timeout(30_000) });
	if (!r.ok) throw new Error(`release.json: ${r.status}`);
	const got = readRelease(await r.json());
	if (version && got.version !== version) throw new Error(`release.json: ${got.version}`);
	return got;
}

async function sha256(path: string): Promise<string> {
	const h = createHash('sha256');
	await pipeline(createReadStream(path), h);
	return h.digest('hex');
}

/** Файлът вече е тук и е същият. */
export const isSame = async (path: string, want: { sha256: string; size: number }) => existsSync(path) && statSync(path).size === want.size && (await sha256(path)) === want.sha256;

/** Сваля под временно име; истинското име получава само файл с верен отпечатък. Три опита. */
export async function download(url: string, to: string, want: { sha256: string; size: number }, progress: (part: number) => void = () => {}, idle = 60_000): Promise<void> {
	const part = `${to}.part`;
	for (let left = 3; ; left--) {
		const stop = new AbortController();
		let timer = setTimeout(() => stop.abort(), idle);
		try {
			const r = await fetch(url, { headers: { 'user-agent': 'domovapp' }, signal: stop.signal });
			if (!r.ok || !r.body) throw new Error(`${url}: ${r.status}`);
			let got = 0;
			const body = Readable.fromWeb(r.body as Parameters<typeof Readable.fromWeb>[0]);
			body.on('data', (d: Buffer) => {
				got += d.length;
				// Спряла връзка не чака безкрай, а файл без край не пълни диска.
				clearTimeout(timer);
				timer = setTimeout(() => stop.abort(), idle);
				if (got > want.size) stop.abort();
				progress(Math.min(1, got / want.size));
			});
			await pipeline(body, createWriteStream(part));
			if (!(await isSame(part, want))) throw new BadFile(url);
			rmSync(to, { force: true });
			renameSync(part, to);
			return;
		} catch (e) {
			rmSync(part, { force: true });
			if (left <= 1) throw e;
		} finally {
			clearTimeout(timer);
		}
	}
}
/** Сваленото не е това, което е обявено. */
export class BadFile extends Error {}
