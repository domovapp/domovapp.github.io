import { describe, expect, it } from 'vitest';
import { demoBook } from '../sample/demo.ts';
import { attach, detach } from '../store/people.ts';
import { gap, moneyNow, openMonths } from './handover.ts';
import { cashOnHand } from './ledger.ts';
import { apply, check, type Op } from './ops.ts';
import type { Handover } from './types.ts';

const TODAY = '2026-12-24';
const h: Handover = { id: 'h1', date: TODAY, from: 'Стар Домоуправител', to: 'Нов Домоуправител', note: 'ключът е у Иван', money: moneyNow(demoBook), items: ['Ключове'] };
const put = (r: Handover): Op => ({ t: 'put', c: 'handovers', r });

describe('предаване на управлението (RG-99)', () => {
	it('парите по държатели правят касата, а разликата се смята', () => {
		expect(h.money.reduce((s, m) => s + m.book, 0)).toBe(cashOnHand(demoBook));
		expect(gap(h)).toBe(0);
		expect(gap({ money: [{ holder: 'a', name: 'А', book: 1000, counted: 800 }, { holder: 'b', name: 'Б', book: 0, counted: 50 }] })).toBe(-150);
	});
	it('приема се само от новия: никой не записва приемането сам, а приетото не се пипа', () => {
		expect(check(demoBook, put(h), TODAY)).toBeNull();
		expect(check(demoBook, put({ ...h, accepted: TODAY }), TODAY)).toContain('от неговия профил');
		expect(check(demoBook, put({ ...h, date: '2027-01-01' }), TODAY)).toContain('бъдещето');
		expect(check(demoBook, put({ ...h, money: [{ ...h.money[0], counted: -1 }] }), TODAY)).toContain('под нулата');
		const b = apply(demoBook, put({ ...h, accepted: TODAY }));
		expect(check(b, put(h), TODAY)).toContain('не се променя');
		expect(check(b, { t: 'del', c: 'handovers', id: 'h1' }, TODAY)).toContain('не се изтрива');
	});
	it('имената и бележката стоят извън историята', () => {
		const r = detach([{ op: put(h), text: '' }]);
		expect(JSON.stringify(r.items)).not.toMatch(/Стар|Нов |Иван/);
		expect(attach(apply(demoBook, r.items[0].op), r.people)!.handovers).toEqual([h]);
	});
	it('казва кои месеци още не са приключени', () => {
		const b = { ...demoBook, settings: { ...demoBook.settings, startMonth: '2026-10' }, closures: [{ month: '2026-10', at: '', charges: [] }] };
		expect(openMonths(b, TODAY)).toEqual(['2026-11']);
	});
});
