import { describe, expect, it } from 'vitest';
import { demoBook } from '../sample/demo.ts';
import { attach, detach } from '../store/people.ts';
import { closeOps, heldOn, itemResult, majority, minutesBy, overProxied, phase, postBy, quorum, reopenOps, sharesNow, todo, votable, warnings } from './assembly.ts';
import { addDays, easter, hourLater, isDayOff, isHoliday, isWorkday, monthLater, nextWorkday } from './days.ts';
import { apply, check, type Op } from './ops.ts';
import { residentView } from './resident.ts';
import type { AgendaItem, Assembly, Attend, Book, Choice, ItemKind } from './types.ts';

const DAY = '2027-01-19';
const run = (book: Book, today: string, ...ops: Op[]) =>
	ops.reduce((b, op) => {
		const err = check(b, op, today);
		if (err) throw new Error(err);
		return apply(b, op);
	}, book);
const item = (id: string, kind: ItemKind = 'usual', x: Partial<AgendaItem> = {}): AgendaItem => ({ id, kind, title: `Въпрос ${id}`, ...x });
const base: Assembly = { id: 'a1', date: '2027-01-05', on: DAY, at: '19:00', place: 'пред входа', by: 'manager', email: 'vhod@example.com', items: [item('i1')] };
const put = (a: Assembly): Op => ({ t: 'put', c: 'assemblies', r: a });
/** Десет имота по 10 %. */
const ten: Book = { ...demoBook, units: demoBook.units.slice(0, 10).map((u) => ({ ...u, idealPart: 10, owner: undefined })) };
const id = (n: number) => ten.units[n].id;
const here = (...n: number[]): Attend[] => n.map((i) => ({ unitId: id(i), how: 'self' }));
const votes = (c: Choice, ...n: number[]) => Object.fromEntries(n.map((i) => [id(i), c]));
const posted = { date: '2027-01-08', at: '18:00' };
const range = (n: number) => Array.from({ length: n }, (_, i) => i);

describe('дни и празници', () => {
	it('Великден, почивни дни и следващият работен', () => {
		expect([2024, 2025, 2026, 2027].map(easter)).toEqual(['2024-05-05', '2025-04-20', '2026-04-12', '2027-05-02']);
		expect(isHoliday('2027-04-30')).toBe(true);
		expect(isHoliday('2027-03-03')).toBe(true);
		// 26.12.2026 е събота: почива се и в понеделник, но понеделникът не е официален празник.
		expect(isHoliday('2026-12-28')).toBe(false);
		expect(isWorkday('2026-12-28')).toBe(false);
		expect(nextWorkday('2026-12-23')).toBe('2026-12-29');
		// 1 май 2027 е Велика събота: почивният за него е вторник, след Великденския понеделник.
		expect(nextWorkday('2027-04-29')).toBe('2027-05-05');
		expect(addDays('2027-03-01', -8)).toBe('2027-02-21');
		expect(hourLater('23:30')).toBe('00:30');
		expect(['2027-01-19', '2027-01-31', '2027-12-05'].map(monthLater)).toEqual(['2027-02-19', '2027-02-28', '2028-01-05']);
	});
});

describe('почивните дни по закон', () => {
	it('всеки от празниците по чл. 154, ал. 1 от КТ', () => {
		const fixed = ['01-01', '03-03', '05-01', '05-06', '05-24', '09-06', '09-22', '12-24', '12-25', '12-26'];
		expect(fixed.filter((d) => isHoliday(`2028-${d}`))).toEqual(fixed);
		// 2028: Великден е на 16 април.
		expect(['2028-04-13', '2028-04-14', '2028-04-15', '2028-04-16', '2028-04-17', '2028-04-18'].map(isHoliday)).toEqual([false, true, true, true, true, false]);
		expect(Array.from({ length: 366 }, (_, i) => addDays('2028-01-01', i)).filter(isHoliday)).toHaveLength(14);
	});
	it('и почивният понеделник заради празник не е ден за събрание (чл. 13, ал. 8; RG-152)', () => {
		expect(isDayOff('2026-12-28')).toBe(true);
		expect(isDayOff('2026-12-27')).toBe(false);
		expect(warnings(ten, { ...base, on: '2026-12-28' }, '2026-12-10')).toContain('holiday');
		expect(warnings(ten, { ...base, on: '2026-12-28', urgent: true }, '2026-12-10')).not.toContain('holiday');
	});
});

describe('покана (RG-90, RG-91)', () => {
	it('поканата е 8 дни по-рано, а при неотложен случай поне 24 часа', () => {
		expect(postBy(base)).toBe('2027-01-11');
		expect(warnings(ten, { ...base, posted: { date: '2027-01-11', at: '20:00' } }, DAY)).toEqual([]);
		expect(warnings(ten, { ...base, posted: { date: '2027-01-12', at: '08:00' } }, DAY)).toContain('soon');
		expect(warnings(ten, base, '2027-01-12')).toContain('soon');
		const quick = { ...base, urgent: true };
		expect(warnings(ten, { ...quick, posted: { date: '2027-01-18', at: '19:00' } }, DAY)).toEqual([]);
		expect(warnings(ten, { ...quick, posted: { date: '2027-01-18', at: '20:00' } }, DAY)).toEqual(['urgentSoon']);
	});
	it('казва за празник, липсващ имейл и липсващи идеални части, но не спира', () => {
		const a = { ...base, on: '2027-03-03', email: '' };
		expect(warnings(ten, a, '2027-01-05')).toEqual(['holiday', 'email']);
		expect(warnings({ ...ten, units: ten.units.map((u, i) => (i ? u : { ...u, idealPart: undefined, areaM2: undefined })) }, a, '2027-01-05')).toContain('missing');
		expect(check(ten, put(a), '2027-01-05')).toBeNull();
	});
	it('без въпрос, място или по стария закон не става', () => {
		expect(check(ten, put({ ...base, items: [] }), DAY)).toContain('поне една точка');
		expect(check(ten, put({ ...base, items: [item('i1', 'usual', { title: ' ' })] }), DAY)).toContain('точка 1');
		expect(check(ten, put({ ...base, place: '' }), DAY)).toContain('къде');
		expect(check(ten, put({ ...base, on: '2022-05-10' }), DAY)).toContain('друг');
		expect(check(ten, put({ ...base, on: '2027-02-30' }), DAY)).toContain('ден и час');
		expect(check(ten, put({ ...base, items: [item('i1', 'evict')] }), DAY)).toContain('кой имот');
	});
	it('сложената покана не се променя и не се изтрива, а се сваля или отменя', () => {
		const b = run(ten, DAY, put({ ...base, posted }));
		expect(check(b, put({ ...base, posted, items: [...base.items, item('i2')] }), DAY)).toContain('вече е на входа');
		expect(check(b, put({ ...base, items: [...base.items, item('i2')] }), DAY)).toBeNull();
		expect(check(b, { t: 'del', c: 'assemblies', id: 'a1' }, DAY)).toContain('отменя');
		expect(check(b, put({ ...base, posted, cancelled: { at: DAY, reason: ' ' } }), DAY)).toContain('причина');
		const off = run(b, DAY, put({ ...base, posted, cancelled: { at: DAY, reason: 'няма кворум' } }));
		expect(phase(off.assemblies[0])).toBe('cancelled');
		expect(check(off, put({ ...base, posted }), DAY)).toContain('отменено');
		expect(check(run(ten, DAY, put(base)), { t: 'del', c: 'assemblies', id: 'a1' }, DAY)).toBeNull();
	});
});

describe('идеални части', () => {
	it('сбор 100 % се ползва направо; иначе по площ, а без площи пропорционално', () => {
		expect(sharesNow(ten).shares).toMatchObject({ how: 'ideal', total: 1_000_000 });
		const half = { ...ten, units: ten.units.map((u) => ({ ...u, idealPart: 4.8 })) };
		expect(sharesNow({ ...half, units: half.units.map((u, i) => ({ ...u, areaM2: 50 + i })) }).shares).toMatchObject({ how: 'area', total: 54500 });
		expect(sharesNow({ ...half, units: half.units.map((u) => ({ ...u, areaM2: undefined })) }).shares).toMatchObject({ how: 'scaled', total: 480000 });
	});
	it('мазе без идеални части не пречи, апартамент без тях се казва', () => {
		const b = { ...ten, units: [...ten.units, { ...ten.units[0], id: 'm1', kind: 'storage' as const, number: 'М1', idealPart: undefined, areaM2: undefined }] };
		expect(sharesNow(b).shares?.parts.m1).toBeUndefined();
		const bad = { ...ten, units: ten.units.map((u, i) => ({ ...u, areaM2: undefined, idealPart: i === 3 ? undefined : 10 })) };
		expect(sharesNow(bad)).toMatchObject({ missing: [{ id: id(3) }] });
	});
});

describe('кворум (RG-93)', () => {
	const at = (n: number, x: Partial<Assembly> = {}, b = ten) => quorum(b, { ...base, posted, present: here(...range(n)), ...x });
	it('51 % в обявения час, 26 % след час, на следващия работен ден колкото и да са', () => {
		expect(at(5)).toMatchObject({ need: 51, ok: false });
		expect(at(6)).toMatchObject({ need: 51, ok: true });
		expect(at(2, { start: 'hour' })).toMatchObject({ need: 26, ok: false });
		expect(at(3, { start: 'hour' }).ok).toBe(true);
		expect(at(1, { start: 'next' })).toMatchObject({ need: 0, ok: true });
		expect(at(0, { start: 'next' }).ok).toBe(false);
	});
	it('точно 51 % стига, малко под него не', () => {
		const b = { ...ten, units: ten.units.map((u, i) => ({ ...u, idealPart: [51, 5.44, 5.445, 5.445, 5.445, 5.445, 5.445, 5.445, 5.445, 5.445][i] })) };
		expect(at(1, {}, b)).toMatchObject({ need: 51, ok: true });
		const less = { ...b, units: b.units.map((u, i) => ({ ...u, idealPart: i === 0 ? 50.999 : i === 1 ? 5.441 : u.idealPart })) };
		expect(at(1, {}, less).ok).toBe(false);
	});
	it('един собственик с над 51 %: трябват 75 % и след час', () => {
		const b = { ...ten, units: ten.units.map((u, i) => (i < 6 ? { ...u, owner: 'x' } : u)) };
		expect(at(6, { start: 'hour' }, b)).toMatchObject({ need: 75, ok: false });
		expect(at(8, {}, b).ok).toBe(true);
		expect(warnings(b, base, '2027-01-05')).toContain('big');
	});
	it('без кворум не се гласува, преди деня не се отбелязва кой е дошъл', () => {
		const b = run(ten, DAY, put({ ...base, posted }));
		expect(check(b, put({ ...base, posted, present: here(0) }), '2027-01-18')).toContain('не е започнало');
		expect(check(b, put({ ...base, present: here(0) }), DAY)).toContain('сложена поканата');
		expect(check(b, put({ ...base, posted, present: here(0, 1) }), DAY)).toBeNull();
		expect(check(b, put({ ...base, posted, present: here(0, 1), items: [item('i1', 'usual', { votes: votes('yes', 0, 1) })] }), DAY)).toContain('Няма кворум');
		expect(check(b, put({ ...base, posted, start: 'next', present: here(0, 1) }), DAY)).toContain('не е започнало');
		expect(heldOn({ ...base, start: 'next' })).toBe('2027-01-20');
	});
	it('въпросите, за които законът не иска кворум, се гласуват и без него (чл. 15, ал. 1; RG-150)', () => {
		const items = [item('i1', 'usual'), item('i2', 'forgive'), item('i3', 'manager')];
		const a = { ...base, posted, remote: true, items, present: here(0, 1, 2, 3) };
		const b = run(ten, DAY, put({ ...a, present: undefined }), put(a));
		expect(a.items.map((i) => votable(b, a, i))).toEqual([false, true, true]);
		// 4 от 10 са на събранието и 4 пращат декларация: 80 % от всички — опрощаването е прието.
		const forgive = { ...items[1], votes: votes('yes', 0, 1, 2, 3), late: votes('yes', 4, 5, 6, 7) };
		const manager = { ...items[2], votes: votes('yes', 0, 1, 2, 3) };
		const held = { ...a, items: [items[0], forgive, manager] };
		expect(itemResult(b, held, forgive)?.passed).toBe(true);
		expect(itemResult(b, held, manager)?.passed).toBe(false);
		expect(check(b, put(held), DAY)).toBeNull();
		// По обикновената точка — не; протоколът се приключва и без нея, но не и без гласове по другите.
		expect(check(b, put({ ...held, items: [{ ...items[0], votes: votes('yes', 0) }, forgive, manager] }), DAY)).toContain('Няма кворум');
		const after = '2027-01-26';
		const done = run(b, after, put(held), ...closeOps(b, held, after));
		expect(done.rulings.map((r) => r.title)).toEqual(['Въпрос i2']);
		expect(check(b, closeOps(b, { ...held, items: [items[0], items[1], manager] }, after)[0], after)).toContain('По точка 2 няма гласове');
		// Само обикновена точка и без кворум: няма какво да се приключи.
		const only = { ...a, items: [items[0]] };
		const c = run(ten, DAY, put({ ...only, present: undefined }), put(only));
		expect(check(c, closeOps(c, only, after)[0], after)).toContain('Няма кворум');
	});
	it('при собственик с над 51 % кворумът е 75 % за всичко (чл. 15, ал. 4)', () => {
		const b = { ...ten, units: ten.units.map((u, i) => (i < 6 ? { ...u, owner: 'x' } : u)) };
		expect(votable(b, { ...base, posted, items: [item('i1', 'manager')], present: here(...range(6)) }, item('i1', 'manager'))).toBe(false);
	});
	it('един човек представлява най-много трима собственици', () => {
		const by = (n: number, x: Partial<Attend>): Attend => ({ unitId: id(n), how: 'proxy', ...x });
		const four = [1, 2, 3, 4].map((n) => by(n, { byUnit: id(0) }));
		expect(overProxied(ten, four.slice(0, 3))).toEqual([]);
		expect(overProxied(ten, four)).toHaveLength(4);
		expect(overProxied(ten, [1, 2, 3, 4].map((n) => by(n, { name: n % 2 ? 'Иван  Петров' : 'иван петров ' })))).toHaveLength(4);
		// Два имота на един собственик се броят за един.
		const b = { ...ten, units: ten.units.map((u, i) => (i === 3 || i === 4 ? { ...u, owner: 'x' } : u)) };
		expect(overProxied(b, four)).toEqual([]);
		expect(check(run(ten, DAY, put({ ...base, posted })), put({ ...base, posted, present: [...here(0, 5), ...four] }), DAY)).toContain('най-много трима');
	});
});

describe('мнозинства (RG-94)', () => {
	const res = (i: AgendaItem, present = here(...range(6)), x: Partial<Assembly> = {}, b = ten) => itemResult(b, { ...base, posted, present, items: [i], ...x }, i)!;
	it('обикновен въпрос: над половината от представените, а не точно половината', () => {
		expect(res(item('i', 'usual', { votes: votes('yes', 0, 1, 2) })).passed).toBe(false);
		expect(res(item('i', 'usual', { votes: votes('yes', 0, 1, 2, 3) }))).toMatchObject({ passed: true, base: 600_000 });
	});
	it('избор на управител: над 50 % от всички; друг начин на делене и саниране: поне 51 %', () => {
		expect(res(item('i', 'manager', { votes: votes('yes', 0, 1, 2, 3, 4) })).passed).toBe(false);
		expect(res(item('i', 'manager', { votes: votes('yes', ...range(6)) })).passed).toBe(true);
		// 50,5 %: стига за „над половината“, не стига за „поне 51 %“.
		const c = { ...ten, units: ten.units.map((u, i) => ({ ...u, idealPart: i === 0 ? 10.5 : i === 9 ? 9.5 : 10 })) };
		const five = votes('yes', 0, 1, 2, 3, 4);
		expect(res(item('i', 'manager', { votes: five }), here(...range(6)), {}, c).passed).toBe(true);
		expect(res(item('i', 'split', { votes: five }), here(...range(6)), {}, c).passed).toBe(false);
		expect(res(item('i', 'renovation', { votes: five }), here(...range(6)), {}, c).passed).toBe(false);
	});
	it('75 % за кредит и опрощаване, 100 % за надстройка, две трети от имотите за изчислени части', () => {
		expect(res(item('i', 'useful', { votes: votes('yes', ...range(7)) }), here(...range(7))).passed).toBe(false);
		expect(res(item('i', 'forgive', { votes: votes('yes', ...range(8)) }), here(...range(8))).passed).toBe(true);
		expect(res(item('i', 'build', { votes: votes('yes', ...range(9)) }), here(...range(9))).passed).toBe(false);
		expect(res(item('i', 'build', { votes: votes('yes', ...range(10)) }), here(...range(10))).passed).toBe(true);
		expect(res(item('i', 'parts', { votes: votes('yes', ...range(6)) }), here(...range(8))).passed).toBe(false);
		expect(res(item('i', 'parts', { votes: votes('yes', ...range(7)) }), here(...range(8))).passed).toBe(true);
	});
	it('при изваждане собственикът не гласува и частите му не се броят', () => {
		const i = item('i', 'evict', { unitId: id(0), votes: votes('yes', ...range(8).slice(1)) });
		const r = res(i, here(...range(8)));
		expect(r).toMatchObject({ base: 900_000, passed: true });
		const b = run(ten, DAY, put({ ...base, posted, items: [item('i', 'evict', { unitId: id(0) })] }));
		expect(check(b, put({ ...base, posted, present: here(...range(8)), items: [item('i', 'evict', { unitId: id(0), votes: votes('no', 0) })] }), DAY)).toContain('не е на събранието');
	});
	it('с декларация се гласува само по позволените въпроси и само от отсъствалите', () => {
		const a = (kind: ItemKind, late: Record<string, Choice>, remote = true): Assembly => ({ ...base, posted, remote, present: here(...range(6)), items: [item('i1', kind, { votes: votes('yes', ...range(5)), late })] });
		const b = run(ten, DAY, put({ ...base, posted, items: [item('i1', 'renovation')] }));
		const ok = a('renovation', votes('yes', 7));
		expect(check(b, put(ok), DAY)).toBeNull();
		expect(itemResult(ten, ok, ok.items[0])).toMatchObject({ passed: true });
		expect(itemResult(ten, { ...ok, remote: false }, ok.items[0])!.passed).toBe(false);
		expect(check(b, put(a('renovation', votes('yes', 0))), DAY)).toContain('не са били');
		expect(check(b, put(a('renovation', votes('yes', 7), false)), DAY)).toContain('с декларация');
		expect(majority('usual', DAY)!.remote).toBeUndefined();
		expect(minutesBy(ok)).toBe('2027-02-02');
	});
});

describe('протокол и решения (RG-96, RG-97)', () => {
	const held: Assembly = { ...base, posted, present: here(...range(6)), items: [item('i1', 'usual', { votes: votes('yes', ...range(6)), draft: 'Приема бюджета.' }), item('i2', 'split', { votes: votes('yes', ...range(5)) }), item('i3', 'talk')] };
	const open = () => run(ten, DAY, put({ ...held, present: undefined, items: held.items.map(({ votes: _, ...i }) => i) }), put(held));
	it('приетото влиза в решенията, неприетото и обсъденото не', () => {
		const b = run(open(), DAY, ...closeOps(open(), held, DAY));
		expect(phase(b.assemblies[0])).toBe('closed');
		expect(b.rulings).toMatchObject([{ no: 1, date: DAY, kind: 'assembly', title: 'Въпрос i1', text: 'Приема бюджета.', assemblyId: 'a1' }]);
		expect(todo(b.assemblies[0], DAY)).toEqual({ what: 'tell', by: '2027-01-26' });
	});
	it('резултатът не се променя, ако после се поправят идеални части', () => {
		let b = run(open(), DAY, ...closeOps(open(), held, DAY));
		const was = itemResult(b, b.assemblies[0], b.assemblies[0].items[0]);
		b = run(b, DAY, { t: 'put', c: 'units', r: { ...b.units[0], idealPart: 90 } });
		expect(itemResult(b, b.assemblies[0], b.assemblies[0].items[0])).toEqual(was);
		expect(check(b, { t: 'del', c: 'units', id: id(0) }, DAY)).not.toBeNull();
	});
	it('готовият протокол се променя само след отваряне, а то маха решенията му', () => {
		const b = run(open(), DAY, ...closeOps(open(), held, DAY));
		const a = b.assemblies[0];
		expect(check(b, put({ ...a, place: 'другаде' }), DAY)).toContain('не се променя');
		expect(check(b, put({ ...a, told: { date: DAY, at: '20:00' } }), DAY)).toBeNull();
		expect(check(b, put(held), DAY)).toContain('махнете решенията');
		const again = run(b, DAY, ...reopenOps(b, a, 'грешен глас'));
		expect(again.rulings).toEqual([]);
		expect(phase(again.assemblies[0])).toBe('held');
	});
	it('без гласове по някоя точка протоколът не се приключва', () => {
		const half = { ...held, items: [held.items[0], item('i2', 'split')] };
		const b = run(ten, DAY, put(half));
		expect(check(b, closeOps(b, half, DAY)[0], DAY)).toContain('точка 2 няма гласове');
	});
	it('имената и изказванията стоят извън историята и изчезват с изтриването', () => {
		const a: Assembly = { ...held, chair: 'Иван Иванов', clerk: 'Мария Петрова', present: [{ ...held.present![0], how: 'proxy', name: 'Петър Петров' }, ...held.present!.slice(1)], items: [{ ...held.items[0], said: 'Иванов предложи друго' }, ...held.items.slice(1)] };
		const r = detach([{ op: put(a), text: '' }]);
		expect(JSON.stringify(r.items)).not.toMatch(/Иван|Петр|Мария|example/);
		const b = attach(run(ten, DAY, r.items[0].op), r.people)!;
		expect(b.assemblies[0]).toEqual(a);
		expect(detach([{ op: { t: 'del', c: 'assemblies', id: 'a1' }, text: '' }], r.people).people).toEqual({});
	});
	it('съседът вижда поканата и приетото, но не кой как е гласувал', () => {
		const draft = run(ten, DAY, put(base));
		expect(residentView(draft, [id(0)], DAY).assemblies).toEqual([]);
		const b = attach(run(open(), DAY, ...closeOps(open(), held, DAY)), { 'a1|chair': { name: 'Иван Иванов' } })!;
		const v = residentView(b, [id(0)], DAY).assemblies[0];
		expect(v).toMatchObject({ held: { on: DAY, pct: 60 }, mine: [{ pct: 10 }] });
		expect(v.items.map((i) => i.result?.passed)).toEqual([true, false, undefined]);
		expect(v.items[1].result).toMatchObject({ yes: 50 });
		expect(JSON.stringify(v)).not.toMatch(/Иван|present|votes/);
	});
});
