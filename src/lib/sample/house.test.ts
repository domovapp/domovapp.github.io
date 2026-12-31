import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { addDays } from '../core/days.ts';
import { checks, summarize } from '../core/ledger.ts';
import { replay } from '../core/ops.ts';
import { demoHouse, FILES, SEATS } from './house.ts';

describe('входът в демото (RG-168)', () => {
	const count = (day: string) => {
		const book = replay(demoHouse(day))!;
		const s = summarize(book, new Date(`${day}T12:00:00`));
		return { book, s, of: (no: string) => s.accounts.get(book.units.find((u) => u.number === no)!.id)! };
	};
	it('е сградата, която собственикът описа: 20 апартамента, 2 магазина, 10 гаража, 10 паркоместа и 20 мазета', () => {
		const { book, s, of } = count('2026-12-27');
		const by = (k: string) => book.units.filter((u) => u.kind === k).length;
		expect([by('apartment'), by('shop'), by('garage'), by('parking'), by('storage')]).toEqual([20, 2, 10, 10, 20]);
		expect(book.units.reduce((n, u) => n + Math.round(u.idealPart! * 100), 0)).toBe(10_000);
		expect(of(SEATS.owes).balance).toBeLessThan(0);
		expect(of(SEATS.ahead).balance).toBeGreaterThan(5000);
		expect(of('20').status).toBe('exempt');
		expect(s.cash).toBeGreaterThan(s.fund.inHand);
		expect(checks(book)).toEqual([]);
	});
	it('се прави за всеки ден, и след години: нищо не е от бъдещето и никой отговор не липсва', () => {
		for (let k = 0; k < 40; k++) {
			const day = addDays('2026-12-28', k * 19);
			const { book, s, of } = count(day);
			expect([...book.payments, ...book.posts, ...book.issues, ...book.docs].every((x) => x.date <= day)).toBe(true);
			expect([of(SEATS.owes).balance < 0, of(SEATS.ahead).balance > 0, s.cash > 0]).toEqual([true, true, true]);
			expect(s.cashByHolder.get('main')).toBeGreaterThan(0);
			expect([book.closures.length > 9, book.polls.length, book.rulings.length, book.assemblies.length]).toEqual([true, 2, 3, 2]);
		}
	});
	it('файловете му са същите, които са в сайта', () => {
		for (const f of Object.values(FILES)) {
			const data = readFileSync(new URL(`../../../static/${f.at}`, import.meta.url));
			expect([createHash('sha256').update(data).digest('hex'), data.length]).toEqual([f.id, f.size]);
		}
	});
});
