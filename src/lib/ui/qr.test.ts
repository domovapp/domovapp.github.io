import encodeQR from 'qr';
import decodeQR from 'qr/decode.js';
import { expect, it } from 'vitest';

it('QR кодът се чете обратно, и с кирилица', () => {
	for (const text of ['otpauth://totp/Domovapp:a%40example.com?secret=ABC234&issuer=Domovapp', 'BCD\n002\n1\nSCT\n\nЕС бл. 7, вх. А\nBG80BNBG96611020345678\nEUR12.40\n\n\nK7M3-07-42']) {
		const cells = encodeQR(text, 'raw', { ecc: 'medium', border: 4 });
		// Както го рисува Qr.svelte: всяка клетка 6 точки.
		const side = cells.length * 6;
		const data = new Uint8Array(side * side * 4).fill(255);
		cells.forEach((row, y) => row.forEach((on, x) => {
			if (on) for (let j = 0; j < 6; j++) for (let i = 0; i < 6; i++) data.fill(0, ((y * 6 + j) * side + x * 6 + i) * 4, ((y * 6 + j) * side + x * 6 + i) * 4 + 3);
		}));
		expect(decodeQR({ width: side, height: side, data })).toBe(text);
	}
});
