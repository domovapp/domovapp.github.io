import { describe, expect, it } from 'vitest';
import { VIBER, viberText } from './share.ts';

describe('текстът за Viber (RG-138)', () => {
	it('кратката обява минава цяла', () => {
		expect(viberText(' Спират водата в четвъртък.\nОт 9 до 13 ч. ')).toBe('Спират водата в четвъртък.\nОт 9 до 13 ч.');
	});
	it('дългата се прекъсва след дума и завършва с връзката', () => {
		const long = 'Подмяна на щранговете във всички мазета, '.repeat(12);
		const tail = '… Цялото: https://vhod.example.com/home?t=news';
		const s = viberText(long, tail);
		expect(s.length).toBeLessThanOrEqual(VIBER);
		expect(s.endsWith(tail)).toBe(true);
		expect(long.startsWith(s.slice(0, -tail.length))).toBe(true);
		expect(long[s.length - tail.length]).toMatch(/[\s,]/);
		expect(viberText('а'.repeat(500)).length).toBeLessThanOrEqual(VIBER);
		expect(viberText(long, `… ${'x'.repeat(300)}`).length).toBeLessThanOrEqual(VIBER);
	});
});
