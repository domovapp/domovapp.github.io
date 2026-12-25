import { describe, expect, it } from 'vitest';
import { refused, takeRefused, toOpen } from './launch.ts';

describe('пускане направо в сградата (RG-122)', () => {
	const [a, b] = [{ id: 'es-1' }, { id: 'es-2' }];
	it('една сграда се отваря сама, а от повече — последно отворената', () => {
		expect(toOpen([a], null)).toBe('es-1');
		expect(toOpen([a], 'es-1')).toBe('es-1');
		expect(toOpen([a, b], 'es-2')).toBe('es-2');
	});
	it('без сграда, без последна или с изтрита последна се вижда списъкът', () => {
		expect(toOpen([], null)).toBeNull();
		expect(toOpen([], 'es-1')).toBeNull();
		expect(toOpen([a, b], null)).toBeNull();
		expect(toOpen([a, b], 'es-3')).toBeNull();
		// Останала е една, но не е тази, която човекът е ползвал: не се отваря друга под носа му.
		expect(toOpen([a], 'es-3')).toBeNull();
	});
	it('причината се казва веднъж', () => {
		refused('няма я');
		expect([takeRefused(), takeRefused()]).toEqual(['няма я', '']);
	});
});
