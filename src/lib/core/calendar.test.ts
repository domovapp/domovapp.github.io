import { describe, expect, it } from 'vitest';
import { googleLink, ics, sofia } from './calendar.ts';

const at = new Date('2026-12-25T10:00:00Z');
describe('събитие за календара (RG-137)', () => {
	it('часът е българският, зиме и лете, и през нощта на смяната', () => {
		expect(sofia('2027-01-14', '19:00').toISOString()).toBe('2027-01-14T17:00:00.000Z');
		expect(sofia('2027-07-14', '19:00').toISOString()).toBe('2027-07-14T16:00:00.000Z');
		expect(sofia('2027-01-01', '00:30').toISOString()).toBe('2026-12-31T22:30:00.000Z');
		expect(sofia('2027-03-28', '09:00').toISOString()).toBe('2027-03-28T06:00:00.000Z');
		expect(sofia('2027-10-31', '09:00').toISOString()).toBe('2027-10-31T07:00:00.000Z');
	});
	it('файлът е с начало и край, а знаците в текста не го чупят', () => {
		const f = ics({ uid: 'o-1', title: 'Спират водата; вход А, Б', day: '2027-01-14', at: '09:00', minutes: 90, place: 'пред входа', text: 'Първи ред\nВтори \\ ред' }, at);
		expect(f).toContain('DTSTART:20270114T070000Z\r\nDTEND:20270114T083000Z\r\n');
		expect(f).toContain('SUMMARY:Спират водата\\; вход А\\, Б');
		expect(f.replaceAll('\r\n ', '')).toContain('DESCRIPTION:Първи ред\\nВтори \\\\ ред');
		expect(f.match(/BEGIN:/g)).toHaveLength(3);
	});
	it('без час е за целия ден, без аларма', () => {
		const f = ics({ uid: 'x', title: 'Чистене', day: '2026-12-31' }, at);
		expect(f).toContain('DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101');
		expect(f).not.toContain('VALARM');
	});
	it('редовете са до 75 байта и буквите са цели', () => {
		const long = 'Подмяна на щранговете за студена и топла вода в целия вход '.repeat(5).trim();
		const f = ics({ uid: 'x', title: long, day: '2027-01-14' }, at);
		for (const l of f.split('\r\n')) expect(new TextEncoder().encode(l).length).toBeLessThanOrEqual(75);
		expect(f.replaceAll('\r\n ', '')).toContain(`SUMMARY:${long}`);
	});
	it('връзката за Google носи същия час', () => {
		const u = new URL(googleLink({ uid: 'x', title: 'Общо събрание', day: '2027-01-14', at: '19:00', place: 'пред входа' }));
		expect(u.host).toBe('calendar.google.com');
		expect(u.searchParams.get('dates')).toBe('20270114T170000Z/20270114T180000Z');
		expect(u.searchParams.get('location')).toBe('пред входа');
	});
});
