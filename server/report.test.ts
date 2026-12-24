import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { Store } from './db.ts';
import { clean, report } from './report.ts';

describe('файлът за проверка не издава никого (RG-103)', () => {
	it('маха имейли, телефони, кодове, адреси и имена на папки', () => {
		const t = clean(
			[
				'Неуспешен вход с ivan.petrov+dom@example.com',
				'Обадете се на 0888 123 456, +359 888 123456, 0888123456 или 02/ 987 65 43',
				'Код: XR3V-KF9Q-CKMZ и бележка AB3D-EF7H',
				'http://localhost:8090/login#kod=XR3V-KF9Q-CKMZ',
				'https://vhod.example.com/login#v-Ab3_dEf9Gh1jKl',
				'работи на https://drawings-realized-reward.trycloudflare.com',
				'Отворена книга „бл. 23, вх. А“, 14 записа',
				'ECONNREFUSED 192.168.8.5:443',
				'at C:\\Users\\Ivan\\x.js и /home/ivan/x.js и /Users/Ivan/x.js'
			].join('\n')
		);
		for (const bad of ['ivan', 'Ivan', 'example.com', '888', '987', 'XR3V', 'AB3D', 'Ab3_', 'drawings', 'вх. А', '192.168']) expect(t).not.toContain(bad);
		expect(t).toContain('http://localhost:8090/login#<код>');
		expect(t).toContain('14 записа');
	});
	it('оставя това, по което се намира грешката', () => {
		for (const t of [
			'2026-12-24T16:29:00.123Z error: TypeError: x is not a function at /_app/immutable/chunks/B1a2.js:12:3456',
			'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36',
			'2026-12-24 16:29:00 Domovapp Server 0.12.0 работи на http://localhost:8090',
			'connect ECONNREFUSED 127.0.0.1:8090',
			'icacls C:\\ProgramData\\Domovapp\\danni *S-1-5-32-544:(OI)(CI)F → 0',
			'Страница /app/payments'
		])
			expect(clean(t)).toBe(t);
	});
	it('от базата излизат само броят и действията, не и хората', () => {
		const dir = mkdtempSync(join(tmpdir(), 'domovapp-'));
		const store = new Store(dir);
		afterAll(() => rmSync(dir, { recursive: true, force: true }));
		store.migrate();
		store.log('app', 'Първоначална настройка от maria@example.com', { user: 'u1' });
		store.log('page', 'Страница /app', { user: 'u2' });
		store.log('role', 'Даден достъп на Мария Иванова: домоуправител', { user: 'u1' });
		store.log('refused', 'Плащане от ап. 5, 35,00 € — отказано: Месецът е приключен.', { user: 'u1' });
		const t = report(store, dir, '1.2.3');
		store.close();
		for (const bad of ['maria', 'Мария', 'ап. 5', '35,00', 'u1']) expect(t).not.toContain(bad);
		for (const good of ['Domovapp Server 1.2.3', 'Проверка: ok', 'page човек 2: Страница /app', 'Месецът е приключен.', 'role: 1, без текста']) expect(t).toContain(good);
	});
});
