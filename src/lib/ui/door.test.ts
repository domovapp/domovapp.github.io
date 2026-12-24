import { describe, expect, it } from 'vitest';
import { houseLink } from './door.ts';

describe('вратата към сградата (RG-107)', () => {
	it('приема адрес, както го пише човек', () => {
		for (const x of ['vhod.example.com', ' https://vhod.example.com ', 'https://vhod.example.com/home/', 'VHOD.example.com/start']) expect(houseLink(x), x).toEqual({ origin: 'https://vhod.example.com', href: 'https://vhod.example.com/' });
	});
	it('връзката от имейла и от бележката пази личния код', () => {
		expect(houseLink('https://vhod.example.com/login#k-ABCD-1234')?.href).toBe('https://vhod.example.com/login#k-ABCD-1234');
		expect(houseLink('https://vhod.example.com/друго#k-ABCD')?.href).toBe('https://vhod.example.com/');
	});
	it('без https е само в домашната мрежа', () => {
		expect(houseLink('192.168.1.20:8080')?.origin).toBe('http://192.168.1.20:8080');
		expect(houseLink('http://192.168.1.20:8080/')?.origin).toBe('http://192.168.1.20:8080');
		expect(houseLink('http://vhod.example.com')).toBeNull();
		expect(houseLink('http://192.168.1.20.example.com')?.origin ?? null).toBeNull();
	});
	it('друго не приема', () => {
		for (const x of ['', 'моят вход', 'вход', 'javascript:alert(1)', 'https://a:b@example.com', 'ftp://example.com', 'https://domovapp.github.io/start']) expect(houseLink(x), x).toBeNull();
		expect(houseLink('https://app.example.com/start', 'https://app.example.com')).toBeNull();
	});
});
