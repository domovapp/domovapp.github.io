import { describe, expect, it } from 'vitest';
import { wayFor } from './install.svelte.ts';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1';
const IPAD = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Safari/605.1.15';
const ANDROID = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';

describe('как се инсталира на това устройство', () => {
	it('бутон има само когато браузърът го позволи', () => {
		expect(wayFor(ANDROID, 5, false, true)).toBe('button');
		expect(wayFor(WINDOWS, 0, false, true)).toBe('button');
		expect(wayFor(ANDROID, 5, false, false)).toBe('android');
		expect(wayFor(WINDOWS, 0, false, false)).toBe('none');
	});
	it('iPhone и iPad са с упътване, а истински Mac — не', () => {
		expect(wayFor(IPHONE, 5, false, false)).toBe('iphone');
		expect(wayFor(IPAD, 5, false, false)).toBe('iphone');
		expect(wayFor(IPAD, 0, false, false)).toBe('none');
	});
	it('без https Android не може, и това се казва (RG-107)', () => {
		expect(wayFor(ANDROID, 5, false, false, false)).toBe('insecure');
		expect(wayFor(IPHONE, 5, false, false, false)).toBe('iphone');
		expect(wayFor(WINDOWS, 0, false, false, false)).toBe('none');
	});
	it('отвореното от иконата не се кани пак', () => {
		expect(wayFor(IPHONE, 5, true, false)).toBe('installed');
	});
	it('вътре в Viber и Facebook се казва да се отвори в браузъра', () => {
		expect(wayFor(`${ANDROID.replace('; K)', '; K; wv)')} Viber/25`, 5, false, false)).toBe('inapp');
		expect(wayFor(`${IPHONE} [FBAN/FBIOS;FBAV/500]`, 5, false, false)).toBe('inapp');
	});
});
