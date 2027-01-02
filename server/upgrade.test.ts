import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BadFile, download, getRelease, installerName, newer, readRelease, type Release } from './release.ts';
import { apply, prepare, unfinished, type Machine, type State } from './upgrade.ts';

const OLD = '0.14.0';
const NEW = '0.15.0';
const release = (version: string): Release => ({ version, at: '2026-12-24T00:00:00Z', files: {}, notes: [] });

class PowerCut extends Error {}

/** Измислен компютър: програма на диска, база, хора, които пишат, и ток, който може да спре преди всяка стъпка. */
class Computer {
	disk: string | null = OLD;
	/** Старата версия не отваря база, която новата вече е променила. */
	db = { schema: 1, rows: 0 };
	copies: Array<{ schema: number; rows: number }> = [];
	running: string | null = OLD;
	state: State | null = null;
	/** Записите, за които човек е видял „записано“. */
	promised = 0;
	open = true;
	/** Токът е спрял: до следващото включване не става нищо. */
	off = false;
	steps = 0;
	log: string[] = [];

	/** good; dead: не тръгва; fades: тръгва и пада; refused: инсталаторът отказва; same: казва, че е готов, а нищо не е сменил; grumbles: сменя файловете, версията не тръгва и инсталаторът дава грешка; locked: зает файл на Windows, всеки инсталатор изтрива старото и отказва. */
	kind: 'good' | 'dead' | 'fades' | 'refused' | 'same' | 'grumbles' | 'locked';
	/** Инсталаторът е прекъснат и системата още го чака. */
	half = false;
	/** Преди кои стъпки спира токът. */
	cuts: number[];
	constructor(kind: Computer['kind'], cuts: number[] = []) {
		this.kind = kind;
		this.cuts = cuts;
	}

	tick(what: string) {
		if (this.off) throw new PowerCut();
		this.log.push(what);
		if (!this.cuts.includes(this.steps++)) return;
		this.off = true;
		this.running = null;
		this.log.push('СПИРА ТОКЪТ');
		throw new PowerCut();
	}
	use() {
		if (this.off || !this.running) return;
		this.db.rows++;
		this.promised++;
	}
	launch() {
		if (this.off) return;
		this.running = null;
		if (this.disk === NEW) this.db.schema = 2;
		if (this.disk === OLD && this.db.schema === 1) this.running = OLD;
		if (this.disk === NEW && this.kind !== 'dead' && this.kind !== 'grumbles') this.running = NEW;
		if (this.kind !== 'fades' || this.running === OLD) this.use();
	}
	machine(): Machine {
		return {
			read: () => (this.state ? { ...this.state } : null),
			write: (s) => {
				this.tick(`запис ${s.step}`);
				this.state = { ...s };
			},
			release: async (v) => release(v ?? NEW),
			load: async (r, progress) => {
				progress(50);
				this.use();
				return `файл ${r.version}`;
			},
			room: () => {},
			stop: () => {
				this.tick('спира');
				this.running = null;
			},
			start: () => {
				this.tick('пуска');
				this.launch();
			},
			archive: () => {
				expect(this.running, 'копие се прави само при спрян сървър').toBeNull();
				this.tick('копие');
				return String(this.copies.push({ ...this.db }) - 1);
			},
			restore: (f) => {
				expect(this.running, 'базата се връща само при спрян сървър').toBeNull();
				this.tick('връща базата');
				this.db = { ...this.copies[Number(f)] };
			},
			install: (f) => {
				const v = f.slice(5);
				this.tick(`инсталира ${v}`);
				if (v === NEW && this.kind === 'refused') throw new Error('отказ');
				if (v === NEW && this.kind === 'same') return this.launch();
				this.running = null;
				this.disk = null;
				if (this.kind === 'locked') throw new Error('node.exe е зает');
				this.half = true;
				this.tick('по средата на файловете');
				this.disk = v;
				this.tick('файловете са сложени');
				this.launch();
				this.tick('инсталаторът свърши');
				this.half = false;
				if (v === NEW && this.kind === 'grumbles') throw new Error('сървърът не тръгна');
			},
			...(this.kind === 'locked' && {
				files: () => {
					this.tick('връща файловете от копието');
					this.disk = OLD;
					this.launch();
				}
			}),
			onDisk: () => this.disk,
			settle: () => {
				this.tick('довършва');
				this.half = false;
			},
			alive: async () => this.running,
			pause: async () => {
				if (this.kind === 'fades' && this.running === NEW) this.running = null;
				this.use();
			},
			tidy: () => {},
			log: () => {}
		};
	}
	/** Както в host.ts: след всяко спиране на тока компютърът тръгва и продължава, докато има недовършено. */
	async run() {
		for (let boot = 0; this.open; boot++) {
			expect(boot).toBeLessThan(20);
			this.off = false;
			try {
				if (boot) this.launch();
				const m = this.machine();
				// Копието, от което се обновява, помни версията отпреди.
				await prepare(m, this.state?.from ?? OLD);
				await apply(m);
				this.open = this.off;
			} catch (e) {
				if (!(e instanceof PowerCut)) throw e;
			}
		}
	}
}

const steps = async (kind: Computer['kind']) => {
	const c = new Computer(kind);
	await c.run();
	return { c, n: c.steps };
};

describe('обновяване (RG-113, RG-114)', () => {
	it('добра версия: слага се, а записите остават', async () => {
		const { c } = await steps('good');
		expect(c.state).toMatchObject({ step: 'done', from: OLD, to: NEW });
		expect([c.running, c.disk, c.db.schema]).toEqual([NEW, NEW, 2]);
		expect(c.db.rows).toBe(c.promised);
		expect(c.log.indexOf('копие')).toBeGreaterThan(c.log.indexOf('спира'));
	});

	it.each(['dead', 'refused', 'same', 'grumbles', 'locked'] as const)('лоша версия (%s): връща се старата с всички записи', async (kind) => {
		const { c } = await steps(kind);
		expect(c.state).toMatchObject({ step: 'failed', from: OLD, to: NEW });
		expect(c.state?.down).toBeUndefined();
		expect(c.state?.error).toContain(kind === 'refused' ? 'отказа' : 'не тръгна');
		expect([c.running, c.disk, c.db.schema]).toEqual([OLD, OLD, 1]);
		expect(c.db.rows).toBe(c.promised);
	});

	it('версия, която тръгва и пада, също се връща', async () => {
		const { c } = await steps('fades');
		expect([c.state?.step, c.running, c.db.schema]).toEqual(['failed', OLD, 1]);
	});

	it('отказал инсталатор не води до второ инсталиране', async () => {
		const { c } = await steps('refused');
		expect(c.log.filter((x) => x.startsWith('инсталира'))).toEqual([`инсталира ${NEW}`]);
	});

	it('откаже ли и старият инсталатор, файловете се връщат от копието, вместо да се опитва пак същото', async () => {
		const { c } = await steps('locked');
		expect(c.log.filter((x) => /инсталира|копието/.test(x))).toEqual([`инсталира ${NEW}`, `инсталира ${OLD}`, 'връща файловете от копието']);
	});

	it('спрян ток преди всяка стъпка, веднъж и два пъти: накрая винаги работи и нищо записано не липсва', async () => {
		let n = 0;
		for (const kind of ['good', 'dead', 'refused', 'same', 'grumbles', 'locked'] as const) {
			const total = (await steps(kind)).n;
			for (let a = 0; a < total; a++)
				for (let b = a; b < total + 14; b++) {
					const c = new Computer(kind, a === b ? [a] : [a, b]);
					await c.run();
					const where = `${kind} ${a} ${b}: ${c.log.join(', ')}`;
					expect(c.running, where).toBe(c.state?.step === 'done' ? NEW : OLD);
					expect(c.db.rows, where).toBe(c.promised);
					expect(c.half, where).toBe(false);
					expect(c.state?.down, where).toBeUndefined();
					if (kind === 'good' && a === b) expect(c.state?.step, where).toBe('done');
					if (kind !== 'good') expect(c.state?.step, where).toBe('failed');
					n++;
				}
		}
		expect(n).toBeGreaterThan(500);
	});

	it('грешка преди смяната не спира сървъра', async () => {
		const bad: Array<Partial<Machine>> = [
			{ release: () => Promise.reject(new Error('няма интернет')) },
			{ release: async (v) => (v ? Promise.reject(new Error('няма я старата')) : release(NEW)) },
			{ load: async () => null },
			{ load: () => Promise.reject(new Error('друг файл')) },
			{ room: () => { throw new Error('няма място'); } }
		];
		for (const x of bad) {
			const c = new Computer('good');
			const m = { ...c.machine(), ...x };
			const s = await prepare(m, OLD);
			expect(s.step).toBe('failed');
			expect(s.error).toBeTruthy();
			await apply(m);
			expect(c.log).not.toContain('спира');
			expect(c.running).toBe(OLD);
		}
	});

	it('копие, което не става, не променя нищо и пуска сървъра пак', async () => {
		const c = new Computer('good');
		const m = { ...c.machine(), archive: () => { throw new Error('пълен диск'); } };
		await prepare(m, OLD);
		await apply(m);
		expect([c.state?.step, c.running, c.disk, c.state?.down]).toEqual(['failed', OLD, OLD, undefined]);
	});

	it('същата или по-стара версия не се слага', async () => {
		for (const v of [OLD, '0.13.9']) {
			const c = new Computer('good');
			const s = await prepare({ ...c.machine(), release: async () => release(v) }, OLD);
			expect(s).toMatchObject({ step: 'done', to: OLD });
			expect(unfinished(s)).toBe(false);
		}
	});
});

describe('изданията', () => {
	it('сравнява версиите като числа', () => {
		expect(newer('0.14.0', '0.9.9')).toBe(true);
		expect(newer('0.14.0', '0.14.0')).toBe(false);
		expect(newer('0.9.0', '0.14.0')).toBe(false);
		expect(newer('1.0.0', '0.99.99')).toBe(true);
		for (const bad of ['', 'v1.0.0', '1.0', '1.0.0-beta', '../../x']) expect(newer(bad, '0.1.0')).toBe(false);
	});
	it('знае инсталатора за всяка система', () => {
		expect(installerName('win32', 'x64')).toBe('Domovapp-Server-Setup.exe');
		expect(installerName('darwin', 'arm64')).toBe('Domovapp-Server-Mac.pkg');
		expect(installerName('linux', 'arm64')).toBe('Domovapp-Server-Linux-arm64.deb');
		expect(installerName('linux', 'ia32')).toBeNull();
	});
	it('не приема странен release.json', () => {
		const good = { version: NEW, at: '2026-12-24T00:00:00Z', files: { 'a.exe': { sha256: 'a'.repeat(64), size: 5 } }, notes: [{ version: NEW, date: '24.12.2026', items: ['**Ново**'] }] };
		expect(readRelease(good).notes[0].items).toEqual(['**Ново**']);
		for (const bad of [null, 'x', [], { ...good, version: '1' }, { ...good, version: '../x' }, { ...good, files: { '../a': good.files['a.exe'] } }, { ...good, files: { 'a.exe': { sha256: 'x', size: 5 } } }, { ...good, files: { 'a.exe': { sha256: 'a'.repeat(64), size: 0 } } }])
			expect(() => readRelease(bad)).toThrow();
		expect(readRelease({ ...good, notes: 'x', at: 5 }).notes).toEqual([]);
	});

	const body = Buffer.alloc(200_000, 'домовапп');
	const want = { sha256: createHash('sha256').update(body).digest('hex'), size: body.length };
	let web: Server;
	let base = '';
	const asked: Record<string, number> = {};
	beforeAll(async () => {
		web = createServer((q, r) => {
			const n = (asked[q.url!] = (asked[q.url!] ?? 0) + 1);
			if (q.url === '/good') return void r.end(body);
			if (q.url === '/other') return void r.end(Buffer.alloc(body.length, 'x'));
			if (q.url === '/endless') return void (r.write(body), r.write(body), r.write(body));
			if (q.url === '/hangs') return void r.write(body.subarray(0, 100));
			// Прекъсва по средата два пъти, третия път стига докрай.
			if (q.url === '/drops') return void (n < 3 ? (r.writeHead(200, { 'content-length': body.length }), r.write(body.subarray(0, 5000)), setTimeout(() => r.destroy(), 20)) : r.end(body));
			if (q.url === '/latest/download/release.json') return void r.end(JSON.stringify({ version: NEW, files: {} }));
			if (q.url === '/download/v0.14.0/release.json') return void r.end(JSON.stringify({ version: '0.13.0', files: {} }));
			// Така отговаря мрежата на хотел или спрян интернет.
			if (q.url === '/portal/latest/download/release.json') return void r.end('<html>Влезте в мрежата</html>');
			r.writeHead(404).end();
		}).listen(0);
		await new Promise((r) => web.once('listening', r));
		base = `http://127.0.0.1:${(web.address() as AddressInfo).port}`;
	});
	afterAll(() => {
		web.closeAllConnections();
		web.close();
	});
	const to = () => join(mkdtempSync(join(tmpdir(), 'dv-')), 'файл.exe');

	it('сваля и проверява', async () => {
		const f = to();
		let last = 0;
		await download(`${base}/good`, f, want, (p) => (last = p));
		expect(readFileSync(f).equals(body)).toBe(true);
		expect(last).toBe(1);
	});
	it('прекъснато сваляне опитва пак', async () => {
		const f = to();
		await download(`${base}/drops`, f, want);
		expect(readFileSync(f).equals(body)).toBe(true);
	});
	it('подменен, безкраен, спрял и липсващ файл не остават на диска', async () => {
		const f = to();
		writeFileSync(f, 'предишен');
		await expect(download(`${base}/other`, f, want)).rejects.toBeInstanceOf(BadFile);
		for (const x of ['endless', 'missing']) await expect(download(`${base}/${x}`, f, want)).rejects.toThrow();
		await expect(download(`${base}/hangs`, f, want, undefined, 100)).rejects.toThrow();
		expect(existsSync(`${f}.part`)).toBe(false);
		expect(readFileSync(f, 'utf8')).toBe('предишен');
	});
	it('последното издание се чете, а чуждо или повредено не минава', async () => {
		expect((await getRelease(base)).version).toBe(NEW);
		await expect(getRelease(base, '0.14.0')).rejects.toThrow();
		await expect(getRelease(`${base}/portal`)).rejects.toThrow();
		await expect(getRelease(`${base}/nothing`)).rejects.toThrow();
	});
});
