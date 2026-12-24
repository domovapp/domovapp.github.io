import { describe, expect, it } from 'vitest';
import { getSetting, newSettings, setSetting } from './settings.ts';

describe('файлът с настройките', () => {
	it('новият файл има порт и слуша само на този компютър', () => {
		const t = newSettings(8090, 'D:\\Arhiv');
		expect(getSetting(t, 'PORT')).toBe('8090');
		expect(getSetting(t, 'HOST')).toBe('127.0.0.1');
		// Примерите са бележки и не важат.
		expect(getSetting(t, 'PUBLIC_URL')).toBe('');
		expect(getSetting(t, 'BACKUP_DIR')).toBe('');
	});
	it('сменя само своя ред', () => {
		const t = newSettings(8080, '/mnt/disk');
		const next = setSetting(t, 'HOST', '0.0.0.0');
		expect(getSetting(next, 'HOST')).toBe('0.0.0.0');
		expect(next.replace('0.0.0.0', '127.0.0.1')).toBe(t);
	});
	it('добавя и маха ред, а останалото остава каквото е било', () => {
		const t = newSettings(8080, '/mnt/disk');
		const url = 'https://a-b.trycloudflare.com';
		const on = setSetting(t, 'PUBLIC_URL', url);
		expect(getSetting(on, 'PUBLIC_URL')).toBe(url);
		expect(setSetting(on, 'PUBLIC_URL', null)).toBe(t);
		expect(setSetting(t, 'PUBLIC_URL', null)).toBe(t);
	});
	it('чете файл, записан с Notepad: край на ред с CRLF', () => {
		const t = 'PORT=8080\r\nHOST=127.0.0.1\r\nBACKUP_DIR=D:\\Архив $1\r\n';
		expect(getSetting(t, 'PORT')).toBe('8080');
		expect(getSetting(t, 'BACKUP_DIR')).toBe('D:\\Архив $1');
		expect(getSetting(setSetting(t, 'PUBLIC_URL', 'https://x.bg'), 'PUBLIC_URL')).toBe('https://x.bg');
		expect(setSetting(t, 'HOST', null)).toBe('PORT=8080\r\nBACKUP_DIR=D:\\Архив $1\r\n');
	});
});
