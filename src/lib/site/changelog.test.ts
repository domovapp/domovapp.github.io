import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { releases, size } from './changelog.ts';
import { ICONS } from './icons.ts';

describe('версиите на сайта', () => {
	it('чете CHANGELOG.md: последната версия е тази от package.json', () => {
		const list = releases(readFileSync('CHANGELOG.md', 'utf8'));
		expect(list).toHaveLength(3);
		expect(list[0].version).toBe(JSON.parse(readFileSync('package.json', 'utf8')).version);
		for (const r of list) {
			expect(r.date).toMatch(/^\d\d\.\d\d\.\d{4}$/);
			expect(r.changes.length).toBeGreaterThan(0);
			expect(r.changes.join()).not.toMatch(/\*\*|`/);
		}
	});
	it('казва размера на файла', () => {
		expect(size(26_400)).toBe('26 KB');
		expect(size(2_353_660)).toBe('2,4 MB');
	});
	it('всяка икона е в общия файл', () => {
		const file = readFileSync('static/site/icons.svg', 'utf8');
		expect(ICONS.filter((n) => !file.includes(`id="${n}"`))).toEqual([]);
	});
});
