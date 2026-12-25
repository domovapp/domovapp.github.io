import { describe, expect, it } from 'vitest';
import { readBill } from './bill.ts';

describe('RG-139: какво пише във фактурата', () => {
	it('сума, номер и сметка', () => {
		expect(readBill('ФАКТУРА № 0000001234\nУслуга 43,75\nДДС 20% 8,75\nСума за плащане: 52,50 €\nСрок за плащане: 20.12.2026 г.\nIBAN: BG80 BNBG 9661 1020 3456 78')).toEqual({ amount: 5250, sure: true, doc: '0000001234', iban: 'BG80BNBG96611020345678' });
	});
	it('при лева и евро взема еврото', () => {
		expect(readBill('Общо за плащане: 102,68 лв. / 52,50 €').amount).toBe(5250);
		expect(readBill('Общо за плащане: 52,50 € (102,68 лв.)').amount).toBe(5250);
		expect(readBill('Обща сума за плащане в EUR 1 234,56 BGN 2 414,59')).toMatchObject({ amount: 123456, sure: true });
	});
	it('само левове не превръща', () => {
		expect(readBill('Сума за плащане: 102,68 лв.').amount).toBeUndefined();
		expect(readBill('Сума за плащане (лв.): 102,68').amount).toBeUndefined();
	});
	it('хиляди с точка, интервал и запетая', () => {
		for (const s of ['1.234,56', '1 234,56', '1,234.56', '1234.56', '1\u00a0234,56']) expect(readBill(`Дължима сума ${s} EUR`).amount).toBe(123456);
	});
	it('сумата е на следващия ред', () => expect(readBill('Сума за плащане\n52,50').amount).toBe(5250));
	it('датата, процентът и нулата не са сума', () => {
		expect(readBill('Срок за плащане 20.12.2026').amount).toBeUndefined();
		expect(readBill('Общо 20,00 %').amount).toBeUndefined();
		expect(readBill('За плащане: 0,00 €').amount).toBeUndefined();
	});
	it('две различни суми: взема първата, но не е сигурна', () => {
		expect(readBill('Сума за плащане по фактурата 52,50 €\nОбщо за плащане с просрочените 105,00 €')).toMatchObject({ amount: 5250, sure: false });
	});
	it('без „за плащане“ взема най-голямото „общо“ и не е сигурна', () => {
		const r = readBill('Общо 43,75\nДДС 8,75\nОбщо с ДДС 52,50');
		expect(r.amount).toBe(5250);
		expect(r.sure).toBeFalsy();
	});
	it('номер без знак и без объркване с датата', () => {
		expect(readBill('Електронна фактура 1234567890 от 05.12.2026').doc).toBe('1234567890');
		expect(readBill('Фактура от 05.12.2026').doc).toBeUndefined();
		expect(readBill('Invoice No. 778899 Total due EUR 12.00')).toMatchObject({ doc: '778899', amount: 1200 });
	});
	it('грешен IBAN не се взема', () => expect(readBill('BG81 BNBG 9661 1020 3456 78').iban).toBeUndefined());
	it('празно и дълъг текст', () => {
		expect(readBill('')).toEqual({});
		const at = performance.now();
		readBill('общо за плащане 1,1 '.repeat(5000));
		expect(performance.now() - at).toBeLessThan(1500);
	});
});
