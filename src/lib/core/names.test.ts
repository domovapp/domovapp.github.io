import { describe, expect, it } from 'vitest';
import { demoBook } from '../sample/demo.ts';
import { cap, entranceFull, entranceName, entrancesOf, houseLine, initials, low, unitDoc, unitFull, unitLabel, unitLabels, unitName } from './names.ts';
import type { UnitKind } from './types.ts';

describe('как се наричат имотите и входовете', () => {
	const name = (kind: UnitKind, number: string) => unitName({ kind, number });
	it('апартаментът е „Ап.“, другите са с думата си', () => {
		expect(name('apartment', '5')).toBe('Ап. 5');
		expect(name('garage', 'Г1')).toBe('Гараж Г1');
		expect(name('shop', 'М2')).toBe('Магазин М2');
		expect(name('other', '9')).toBe('Имот 9');
		expect(name('parking', '4')).toBe('Паркинг 4');
	});
	it('добавен по-късно вход стои при своя блок', () => {
		const e = (id: string, buildingId: string) => ({ id, buildingId, name: id });
		const book = { buildings: [{ id: '1', name: 'Първи' }, { id: '2', name: 'Втори' }], entrances: [e('А', '1'), e('Б', '2'), e('В', '1')] };
		expect(entrancesOf(book).map((x) => x.id)).toEqual(['А', 'В', 'Б']);
	});
	it('инициалите са от първото и последното име', () => {
		expect(['Мария Петрова', 'иван иванов стоянов', 'Техник', 'ani@example.com', '', '  7 '].map(initials)).toEqual(['МП', 'ИС', 'Т', 'A', '·', '·']);
	});
	it('думата не се повтаря, ако вече е в номера', () => {
		expect(name('apartment', 'ап. 5')).toBe('Ап. 5');
		expect(name('shop', 'Магазин 2')).toBe('Магазин 2');
		expect(name('apartment', 'А5')).toBe('Ап. А5');
		expect(entranceName({ name: 'А' })).toBe('вх. А');
		expect(entranceName({ name: 'Вход 2' })).toBe('вход 2');
	});
	it('входът се казва само когато е повече от един', () => {
		const u = demoBook.units[0];
		expect(unitLabel(demoBook, u)).toBe('Ап. 1 (вх. А)');
		expect(unitLabel({ entrances: demoBook.entrances.slice(0, 1) }, u)).toBe('Ап. 1');
		expect(unitLabels(demoBook, demoBook.units.slice(0, 2).map((x) => x.id))).toBe('ап. 1 (вх. А), ап. 2 (вх. А)');
	});
	it('в документите са цели думи', () => {
		expect(unitFull({ kind: 'apartment', number: '5' })).toBe('Апартамент 5');
		expect(unitFull({ kind: 'apartment', number: 'ап.5' })).toBe('Апартамент 5');
		expect(unitFull({ kind: 'garage', number: 'Г1' })).toBe('Гараж Г1');
		expect(entranceFull({ name: 'А' })).toBe('вход А');
		expect(entranceFull({ name: 'Вход 2' })).toBe('вход 2');
		expect(unitDoc(demoBook, demoBook.units[0])).toBe('Апартамент 1 (вход А)');
	});
	it('главна в началото, малка по средата', () => {
		expect([cap('вх. А'), low('Гараж Г1')]).toEqual(['Вх. А', 'гараж Г1']);
	});
	it('името не се повтаря, когато е самият адрес', () => {
		expect(houseLine({ name: 'Примерна 7', address: 'гр. Примерово, ул. Примерна 7' })).toBe('гр. Примерово, ул. Примерна 7');
		expect(houseLine({ name: 'бл. 7', address: 'ул. Примерна 7' })).toBe('бл. 7, ул. Примерна 7');
		expect(houseLine({ name: 'бл. 7' })).toBe('бл. 7');
	});
});
