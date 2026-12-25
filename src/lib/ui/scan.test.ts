/** Декодерът срещу същите кодове, които рисува Qr.svelte (RG-123): размер, наклон, перспектива, светлина, шум. */
import encodeQR from 'qr';
import { describe, expect, it } from 'vitest';
import { kindOf, readPixels, troubleOf, type Pixels } from './scan.ts';

const NOTE = 'https://vhod.example.com/login#k-ABCDEFGH';
const LONG = 'https://proba-edno-dve-tri.trycloudflare.com/login#upravitel';

interface Look {
	/** Пиксели на едно квадратче. */
	cell?: number;
	/** Завъртане в градуси. */
	turn?: number;
	/** Колко се стеснява далечният край: 0 — направо отгоре. */
	tilt?: number;
	light?: (x: number, y: number) => number;
	noise?: number;
	/** Размазване в пиксели. */
	blur?: number;
	invert?: boolean;
}
/** Снимка 640×480 на лист с кода, направена с обратна проекция. */
function photo(text: string, { cell = 6, turn = 0, tilt = 0, light = () => 1, noise = 0, blur = 0, invert = false }: Look = {}): Pixels {
	const cells = encodeQR(text, 'raw', { ecc: 'medium', border: 4 });
	const [width, height, side] = [640, 480, cells.length];
	const a = (turn * Math.PI) / 180;
	let seed = 7;
	const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
	const at = (x: number, y: number) => {
		const [dx, dy] = [x - width / 2, y - height / 2];
		const z = 1 + (tilt * dy) / (height / 2);
		const [px, py] = [dx / z, dy / z];
		const u = (px * Math.cos(a) + py * Math.sin(a)) / cell + side / 2;
		const v = (-px * Math.sin(a) + py * Math.cos(a)) / cell + side / 2;
		// Извън листа: масата е сива.
		if (u < 0 || v < 0 || u >= side || v >= side) return 120;
		return cells[Math.floor(v)][Math.floor(u)] !== invert ? 25 : 235;
	};
	const data = new Uint8ClampedArray(width * height * 4);
	for (let y = 0; y < height; y++)
		for (let x = 0; x < width; x++) {
			let s = 0;
			let n = 0;
			for (let j = -blur; j <= blur; j++) for (let i = -blur; i <= blur; i++, n++) s += at(x + i + 0.5, y + j + 0.5);
			const g = (s / n) * light(x / width, y / height) + random() * noise;
			data.set([g, g, g, 255], (y * width + x) * 4);
		}
	return { width, height, data };
}

describe('сканиране (RG-123)', () => {
	const cases: Array<[string, Look]> = [
		['право отгоре', {}],
		['едър', { cell: 9 }],
		['отдалеч: 3 пиксела на квадратче', { cell: 3 }],
		['завъртян на 30°', { turn: 30 }],
		['наопаки', { turn: 180 }],
		['легнал на 90°, леко накриво', { turn: 97 }],
		['наклонен телефон', { tilt: 0.25 }],
		['наклонен и завъртян', { tilt: 0.2, turn: 20 }],
		['сянка през листа', { light: (x) => 0.35 + 0.65 * x }],
		['тъмен вход', { light: () => 0.3, noise: 8 }],
		['силна светлина', { light: (x, y) => 0.9 + 0.5 * (1 - x) * (1 - y) }],
		['шум от евтина камера', { noise: 45 }],
		['леко размазан', { blur: 2, cell: 7 }]
	];
	for (const [name, look] of cases) it(name, async () => expect(await readPixels(photo(NOTE, look), 1500)).toBe(NOTE));
	it('чете и адреса от „На телефона“', async () => expect(await readPixels(photo(LONG, { turn: 12 }), 1500)).toBe(LONG));
	it('кадър без код не е грешка', async () => {
		expect(await readPixels(photo('x', { cell: 0.2 }), 300)).toBeNull();
		expect(await readPixels({ width: 4, height: 4, data: new Uint8ClampedArray(64) }, 300)).toBeNull();
	});
	it('чуждият код се познава по вида му', () => {
		expect(kindOf('BCD\n002\n1\nSCT\n\nВход А\nBG00XXXX')).toBe('bank');
		expect(kindOf('WIFI:T:WPA;S:proba;P:x;;')).toBe('wifi');
		expect(kindOf('https://domovapp.github.io/start')).toBe('app');
		expect(kindOf('https://vhod.example.com/start', 'https://vhod.example.com')).toBe('app');
		expect(kindOf('https://example.com/menu')).toBe('link');
		expect([kindOf('3800123456789'), kindOf('tel:+359888000111')]).toEqual(['other', 'other']);
	});
	it('защо камерата не тръгва', () => {
		const e = (name: string) => troubleOf(Object.assign(new Error('x'), { name }));
		expect([e('NotAllowedError'), e('NotFoundError'), e('OverconstrainedError'), e('NotReadableError'), troubleOf(null)]).toEqual(['denied', 'none', 'none', 'busy', 'busy']);
	});
});
