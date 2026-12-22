import { describe, expect, it } from 'vitest';
import { demoBook } from '../sample/demo.ts';
import { accounts } from './ledger.ts';
import { apply, check, type Op } from './ops.ts';
import { nextRuling, pollState, tally, voteId, voters } from './polls.ts';
import { residentView } from './resident.ts';
import { newUnit } from './setup.ts';
import type { Book, Choice, Poll } from './types.ts';

const TODAY = '2026-12-22';
const run = (book: Book, ...ops: Op[]) =>
	ops.reduce((b, op) => {
		const err = check(b, op, TODAY);
		if (err) throw new Error(err);
		return apply(b, op);
	}, book);
const poll: Poll = { id: 'q1', date: '2026-12-20', until: '2026-12-27', title: 'Да сменим ли входната врата?', amount: 120000 };
const vote = (unitId: string, choice: Choice, x: object = {}): Op => ({ t: 'put', c: 'votes', r: { id: voteId('q1', unitId), pollId: 'q1', unitId, choice, date: TODAY, ...x } });
const start = () => run(demoBook, { t: 'put', c: 'units', r: newUnit(demoBook.entrances[0].id, 'Г1', 0, 'garage') }, { t: 'put', c: 'polls', r: poll });

describe('допитвания (RG-74, RG-75)', () => {
	it('един глас на имот, гаражът не гласува, гласът може да се смени', () => {
		let b = start();
		const [u1, u2] = b.units;
		const garage = b.units.at(-1)!;
		expect(voters(b, poll)).toHaveLength(21);
		expect(check(b, vote(garage.id, 'yes'), TODAY)).toBe('Този имот не гласува.');
		b = run(b, vote(u1.id, 'yes'), vote(u2.id, 'no'), vote(u1.id, 'no'), vote(u1.id, 'abstain'));
		expect(b.votes).toHaveLength(2);
		const t = tally(b, poll);
		expect(t).toMatchObject({ total: 21, voted: 2, count: { yes: 0, no: 1, abstain: 1 }, outcome: 'no' });
		expect(t.missing).toHaveLength(19);
		expect(t.ideal!.total).toBeCloseTo(100, 0);
		expect(t.ideal!.no).toBe(u2.idealPart);
	});
	it('след срока не се гласува, но хартиен глас може да се впише, докато няма решение', () => {
		let b = start();
		const late = '2026-12-28';
		const u = b.units[0].id;
		expect(pollState(poll, '2026-12-27')).toBe('open');
		expect(pollState(poll, late)).toBe('ended');
		expect(check(b, vote(u, 'yes'), late)).toContain('изтекъл');
		expect(check(b, vote(u, 'yes', { paper: true }), late)).toBeNull();
		b = run(b, { t: 'put', c: 'rulings', r: { id: 'r1', no: 1, date: TODAY, kind: 'poll', title: 'Сменяме вратата', pollId: 'q1' } });
		expect(check(b, vote(u, 'yes', { paper: true }), TODAY)).toContain('вече има решение');
	});
	it('въпросът не се променя, след като има гласове; удължава се или се спира', () => {
		let b = start();
		expect(check(b, { t: 'put', c: 'polls', r: { ...poll, title: 'Друго' } }, TODAY)).toBeNull();
		b = run(b, vote(b.units[0].id, 'yes'));
		expect(check(b, { t: 'put', c: 'polls', r: { ...poll, title: 'Друго' } }, TODAY)).toContain('не може да се промени');
		expect(check(b, { t: 'put', c: 'polls', r: { ...poll, until: '2027-01-05' } }, TODAY)).toBeNull();
		expect(check(b, { t: 'del', c: 'polls', id: 'q1' }, TODAY)).toContain('се спира');
		b = run(b, { t: 'put', c: 'polls', r: { ...poll, stopped: { at: TODAY, reason: 'нова оферта' } } });
		expect(check(b, vote(b.units[1].id, 'yes'), TODAY)).toBe('Допитването е спряно.');
	});
	it('решенията имат поредни номера, а сметка може да сочи решение', () => {
		let b = start();
		expect(nextRuling(b)).toBe(1);
		b = run(b, { t: 'put', c: 'rulings', r: { id: 'r1', no: 1, date: TODAY, kind: 'assembly', title: 'Нова врата' } });
		expect(nextRuling(b)).toBe(2);
		expect(check(b, { t: 'put', c: 'rulings', r: { id: 'r2', no: 1, date: TODAY, kind: 'manager', title: 'x' } }, TODAY)).toContain('Вече има решение № 1');
		const e = b.expenses.at(-1)!;
		expect(check(b, { t: 'put', c: 'expenses', r: { ...e, decision: 'няма' } }, TODAY)).toBe('Няма такова решение.');
		b = run(b, { t: 'put', c: 'expenses', r: { ...e, decision: 'r1' } });
		expect(check(b, { t: 'del', c: 'rulings', id: 'r1', reason: 'x' }, TODAY)).toContain('Има сметки');
	});
});

describe('какво вижда съседът (RG-79)', () => {
	const secret = () => {
		let b = start();
		b = { ...b, units: b.units.map((u) => ({ ...u, contact: { name: `Човек ${u.number}`, phone: `0888 ${u.number}` } })), payments: b.payments.map((p) => ({ ...p, note: `бележка ${p.receipt}` })) };
		return run(b, vote(b.units[0].id, 'yes'), vote(b.units[1].id, 'no'));
	};
	it('само своите имоти, сметки и плащания; без имена, телефони и чужди гласове', () => {
		const b = secret();
		const me = b.units[2];
		const v = residentView(b, [me.id], TODAY);
		expect(v.book.units.map((u) => u.id)).toEqual([me.id]);
		expect(v.accounts).toEqual([accounts(b).get(me.id)]);
		expect(v.charges.length).toBeGreaterThan(0);
		expect(v.charges.every((c) => c.unitId === me.id)).toBe(true);
		expect(v.book.payments.every((p) => p.unitId === me.id)).toBe(true);
		const text = JSON.stringify(v);
		for (const bad of ['Човек', '0888', 'бележка', 'Касиер', 'contact']) expect(text).not.toContain(bad);
		// Чуждите имоти са само номер и етаж.
		expect(v.facade).toHaveLength(22);
		expect(v.facade.filter((u) => u.status)).toHaveLength(1);
		// Докато се гласува, се вижда само колко са гласували.
		expect(v.polls[0]).toMatchObject({ state: 'open', voted: 2, total: 21, mine: [{ unitId: me.id }] });
		expect(v.polls[0].count).toBeUndefined();
		expect(residentView(b, [me.id], '2026-12-28').polls[0].count).toEqual({ yes: 1, no: 1, abstain: 0 });
	});
	it('червено и зелено по номера само ако е включено', () => {
		const b = secret();
		const on = residentView({ ...b, settings: { ...b.settings, showDebts: true } }, [b.units[2].id], TODAY);
		expect(on.facade.every((u) => u.status)).toBe(true);
	});
	it('чужд или изтрит имот не дава нищо', () => {
		const v = residentView(secret(), ['няма'], TODAY);
		expect(v.book.units).toEqual([]);
		expect(v.accounts).toEqual([]);
	});
});
