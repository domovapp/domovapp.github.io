import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { see, unseen } from './unseen.ts';

const box = new Map<string, string>();
beforeEach(() => vi.stubGlobal('localStorage', { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => void box.set(k, v) }));
afterEach(() => (box.clear(), vi.unstubAllGlobals()));

it('първия път нищо не е ново, после се броят само непознатите (RG-164)', () => {
	expect(unseen('es', 'news', ['a', 'b'])).toBe(0);
	expect(unseen('es', 'news', ['a', 'b', 'c'])).toBe(1);
	expect(unseen('es', 'docs', ['x'])).toBe(0);
	see('es', 'news', ['a', 'b', 'c']);
	expect(unseen('es', 'news', ['a', 'c'])).toBe(0);
	expect(unseen('drug', 'news', ['a'])).toBe(0);
});
it('без хранилище няма значка и няма грешка', () => {
	vi.stubGlobal('localStorage', { getItem: () => { throw new Error('забранено'); }, setItem: () => { throw new Error('забранено'); } });
	expect(unseen('es', 'news', ['a'])).toBe(0);
});
