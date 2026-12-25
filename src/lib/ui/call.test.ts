import { describe, expect, it } from 'vitest';
import { callHref } from './call.ts';

describe('телефонът за съседите (RG-128)', () => {
	it('набира само цифрите, а каквото не е телефон, не става бутон', () => {
		expect(callHref('0888 123 456')).toBe('tel:0888123456');
		expect(callHref(' +359 (888) 123-456 ')).toBe('tel:+359888123456');
		expect(callHref('02/123 45 67')).toBe('tel:021234567');
		expect(callHref('112')).toBe('tel:112');
		for (const x of [undefined, '', '   ', '12', 'Иван', '0888 123 456 Иван', 'javascript:alert(1)', '1'.repeat(16), '0888+123456']) expect(callHref(x)).toBeNull();
	});
});
