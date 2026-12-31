/**
 * Входът в демото (RG-168): двайсет апартамента, два магазина, гаражи, паркоместа и мазета, с година назад от днес.
 * Всичко е измислено. Телефоните започват с 02 0, а такива номера няма: никой не може да набере чужд човек оттук.
 */
import { allocate } from '../core/allocate.ts';
import { closeOps } from '../core/assembly.ts';
import { addDays, isDayOff } from '../core/days.ts';
import { accounts, chargesForMonth, chargesNow } from '../core/ledger.ts';
import { cents } from '../core/money.ts';
import { addMonths, lastDayOf, monthOf } from '../core/months.ts';
import { apply, check, type Entry, type Op } from '../core/ops.ts';
import { DEFAULT_CATEGORIES, LIVING_KINDS, MIN_WAGE, newUnit } from '../core/setup.ts';
import { voteId } from '../core/polls.ts';
import type { AgendaItem, Assembly, Book, Category, Choice, FileRef, UnitKind } from '../core/types.ts';

export const HOUSE = 'ул. Липова 12 (демо)';

/** Файловете към документите и сигналите: готови в сайта, тук са само отпечатъците им. */
export const FILES = {
	lamp: { id: '990c0efbc3d65bd9485726f9c8770f638897fba7db59335ede694722244fd8e3', ext: 'webp', size: 50072, at: 'brand/photo-lamp.webp' },
	contract: { id: '466c7fd1b3b2e0ec4948f728f749a0c4a5898b7a39d612bed6e7b87b694f113d', ext: 'pdf', size: 19841, at: 'demo/dogovor.pdf' },
	bill: { id: '3b96c510a6a08ff2cfce67c976449f8cf7b602b0744625c2097a0e3c5c200650', ext: 'pdf', size: 20297, at: 'demo/faktura.pdf' }
} as const satisfies Record<string, FileRef & { at: string }>;
const ref = ({ id, ext, size }: FileRef): FileRef => ({ id, ext, size });

/** По етажи отдолу нагоре: на първия има и два магазина, а най-горе са само два апартамента. */
const FLOORS = [2, 4, 4, 4, 4, 2];
const AREA = [74, 58, 82, 61];
const PEOPLE = [2, 3, 1, 4, 2, 2, 3, 2, 1, 4, 2, 3, 2, 1, 2, 5, 0, 2, 3, 2];
const NAMES = ['Ана Иванова', 'Борис Колев', 'Вера Тодорова', 'Георги Маринов', 'Дора Стоева', 'Емил Петков', 'Живка Русева', 'Захари Минков', 'Ива Герова', 'Калин Добрев', 'Лили Николова', 'Мария Ангелова', 'Никола Илиев', 'Огнян Савов', 'Петя Кирова', 'Румен Дачев', 'Соня Велева', 'Тодор Ганев', 'Христо Лазаров', 'Цвета Младенова'];
const GARAGE = [2, 4, 5, 7, 8, 10, 12, 14, 17, 19];
const PARKING = [1, 3, 6, 9, 11, 13, 15, 16, 18, 20];
/** Който има паркомясто, гараж и мазе: за бутоните „Кой съсед“ в демото. */
export const SEATS = { owes: '12', ahead: '5', tenant: '11' } as const;

const LIGHT = [16.9, 15.8, 14.7, 13.1, 12.2, 11.4, 11.1, 11.7, 13, 14.6, 16.2, 17.4];
const LIFT = [21.2, 20.6, 20.9, 19.1, 18.7, 18.2, 17.4, 17.1, 18.9, 19.8, 21, 22.3];
const BASEMENT = [9.4, 9.1, 8.8, 8.2, 7.9, 7.6, 7.5, 7.7, 8.1, 8.6, 9, 9.6];

export function demoHouse(today: string): Entry[] {
	const entries: Entry[] = [];
	let book: Book | null = null;
	let n = 0;
	const next = (p: string) => `${p}demo${++n}`;
	const run = (op: Op, text: string, at: string) => {
		const wrong = check(book, op, at);
		if (wrong) throw new Error(`${text}: ${wrong}`);
		book = apply(book, op);
		entries.push({ n: entries.length + 1, at: `${at}T09:00:00.000Z`, text, op });
	};
	const b = () => book!;
	const start = addMonths(monthOf(today), -11);
	const first = `${start}-01`;

	// ── Сградата ──
	run({ t: 'init', settings: {
		name: HOUSE,
		address: 'ул. Липова 12',
		startMonth: start,
		openingCash: cents(684.2),
		fund: { method: 'fixed', amount: cents(7), onlyKinds: LIVING_KINDS, opening: cents(310) },
		minWage: MIN_WAGE,
		holders: [
			{ id: 'main', name: 'Домоуправител' },
			{ id: 'k', name: 'Касиер' },
			{ id: 'bank', name: 'Банкова сметка', bank: { iban: 'BG80BNBG96611020345678', title: 'ЕС ул. Липова 12 (пример)', owner: 'condo' } }
		],
		onSale: 'keep',
		shares: { exempt: 'cash', excluded: 'others' },
		showDebts: true,
		callPhone: '02 000 0100',
		callName: NAMES[19],
		phones: [
			{ name: 'Асансьор, авария', phone: '02 000 0101', note: 'денонощно' },
			{ name: 'ВиК', phone: '02 000 0102' },
			{ name: 'Ток', phone: '02 000 0103', note: 'абонатен № 000123' }
		],
		pay: { on: true, prefix: 'LIPA', auto: false }
	} }, `Създадена е етажната собственост „${HOUSE}“`, first);
	run({ t: 'put', c: 'buildings', r: { id: 'bdemo', name: HOUSE } }, `Сграда „${HOUSE}“`, first);
	run({ t: 'put', c: 'entrances', r: { id: 'edemo', buildingId: 'bdemo', name: 'А' } }, 'Вход А', first);

	const list: Array<{ no: string; kind: UnitKind; floor: number; area: number; owner: string; person?: number }> = [];
	FLOORS.forEach((count, f) => {
		for (let k = 0; k < count; k++) {
			const no = list.length + 1;
			list.push({ no: String(no), kind: 'apartment', floor: f + 1, area: AREA[(no + f) % 4] + (f === 5 ? 24 : 0), owner: `o${no}`, person: no - 1 });
		}
	});
	['М1', 'М2'].forEach((no, k) => list.push({ no, kind: 'shop', floor: 1, area: 46 + 12 * k, owner: `m${k + 1}` }));
	GARAGE.forEach((of, k) => list.push({ no: `Г${k + 1}`, kind: 'garage', floor: 0, area: 18, owner: `o${of}` }));
	PARKING.forEach((of, k) => list.push({ no: `П${k + 1}`, kind: 'parking', floor: 0, area: 12, owner: `o${of}` }));
	for (let k = 1; k <= 20; k++) list.push({ no: `С${k}`, kind: 'storage', floor: -1, area: 5, owner: `o${k}` });
	// Идеалните части са точно 100,00 %.
	const parts = allocate(10_000, list.map((u): [string, number] => [u.no, u.area]));
	const uid = (no: string | number) => `udemo${no}`;
	for (const u of list) {
		const home = u.person !== undefined;
		run({ t: 'put', c: 'units', r: {
			...newUnit('edemo', u.no, u.floor, u.kind),
			id: uid(u.no),
			areaM2: u.area,
			idealPart: (parts.get(u.no) ?? 0) / 100,
			residents: home ? PEOPLE[u.person!] : u.kind === 'shop' ? 1 : 0,
			kidsUnder6: u.no === '4' || u.no === '16' ? 1 : 0,
			pets: u.no === '7' || u.no === '13' ? 1 : 0,
			occupancy: (home ? PEOPLE[u.person!] : u.kind === 'shop') ? 'occupied' : 'empty',
			participates: u.kind !== 'storage',
			owner: u.owner,
			...(u.no === '20' ? { exempt: { reason: 'Домоуправител, освободен вместо възнаграждение' } } : {}),
			...(u.no === '3' ? { opening: cents(-24.5) } : u.no === '9' ? { opening: cents(12) } : {}),
			...(home ? { contact: { name: NAMES[u.person!], phone: `02 000 02${u.no.padStart(2, '0')}` } } : u.kind === 'shop' ? { contact: { name: u.no === 'М1' ? 'Хлебарница „Погача“' : 'Книжарница „Лист“' } } : {})
		} }, `Имот ${u.no}`, first);
	}
	const kinds: Array<Omit<Category, 'id'>> = [
		...DEFAULT_CATEGORIES.map((c) => ({ ...c, onlyKinds: LIVING_KINDS, ...(/асансь/i.test(c.name) ? { exceptFloors: [1] } : {}) })),
		{ name: 'Ток гаражи', method: 'equal', onlyKinds: ['garage', 'parking'] }
	];
	kinds.forEach((c, k) => run({ t: 'put', c: 'categories', r: { id: `cdemo${k}`, ...c } }, `Категория „${c.name}“`, first));
	const cat = (name: string) => b().categories.find((c) => c.name === name)!.id;

	// ── Годината: какво става всеки ден, подредено по дати; бъдещето не се записва ──
	const plan: Array<{ on: string; go: (on: string) => void }> = [];
	const on = (day: string, go: (on: string) => void) => day <= today && plan.push({ on: day, go });
	const bill = (day: string, name: string, eur: number, x: { note?: string; fund?: true; unpaid?: true; doc?: string } = {}) =>
		on(day, () => run({ t: 'put', c: 'expenses', r: { id: next('x'), month: monthOf(day), categoryId: cat(name), amount: cents(eur), scope: { level: 'all' }, ...(x.unpaid ? { unpaid: true } : { paidOn: day }), paid: x.fund ? { from: 'fund' } : { from: 'cash', holder: 'main' }, ...(x.note ? { note: x.note } : {}), ...(x.doc ? { doc: x.doc } : {}) } }, `${name}, ${eur} €`, day));
	let receipt = 0;
	const noon = new Date(`${today}T12:00:00`);
	/** Един собственик плаща наведнъж за всичко свое: с една разписка, с малко напред. */
	const pays = (day: string, owner: string, ahead: number) =>
		on(day, () => {
			const now = accounts(b(), chargesNow(b(), noon), noon);
			const k = receipt + 1;
			const at = owner.startsWith('m') || k % 5 === 0 ? ['bank', 'bank'] as const : k % 3 === 0 ? ['cash', 'k'] as const : ['cash', 'main'] as const;
			for (const u of b().units.filter((x) => x.owner === owner && x.participates && !x.exempt)) {
				const owed = -now.get(u.id)!.balance;
				const [step, more] = u.kind === 'apartment' || u.kind === 'shop' ? [500, ahead] : [100, Math.round(ahead / 20)];
				const amount = Math.ceil((owed + more) / step) * step;
				if (amount > 0) run({ t: 'put', c: 'payments', r: { id: next('p'), unitId: u.id, date: day, amount, method: at[0], receipt: k, holder: at[1] } }, `Плащане, имот ${u.number}`, day);
				receipt = k;
			}
		});

	for (let m = 0; m < 12; m++) {
		const month = addMonths(start, m);
		const d = (day: number) => `${month}-${String(day).padStart(2, '0')}`;
		const season = Number(month.slice(5)) - 1;
		bill(d(4), 'Почистване', 90);
		bill(d(7), 'Поддръжка на асансьора', 48);
		bill(d(9), 'Ток общи части', LIGHT[season]);
		bill(d(9), 'Ток асансьор', LIFT[season]);
		bill(d(10), 'Ток гаражи', BASEMENT[season]);
		if (m === 2) bill(d(16), 'Ремонти', 286, { note: 'Нов домофон' });
		if (m === 5) bill(d(18), 'Ремонти', 420, { note: 'Боядисване на партера', fund: true });
		if (m === 6) bill(d(12), 'Други', 23.4, { note: 'Крушки и ключове за мазетата' });
		if (m === 9) bill(d(15), 'Ремонти', 164, { note: 'Нова брава на входната врата' });
		// Всеки плаща на тримесечие, всеки месец други. Ап. 5 плати наведнъж за годината. Ап. 8 спря през лятото, ап. 12 и магазин М2 са пропуснали последния път.
		for (let no = 1; no <= 20; no++) {
			if (no % 3 !== m % 3 || no === 17 || (no === 5 && m > 2) || (no === 8 && m > 5) || (no === 12 && m > 6)) continue;
			pays(d(2 + no), `o${no}`, no === 5 ? 21_000 : no === 8 || no === 12 ? 0 : 3000);
		}
		// Празният апартамент и магазините.
		if (m % 4 === 1) pays(d(21), 'o17', 4000);
		if (m % 2 === 0) pays(d(14), 'm1', 2000);
		if (m % 2 === 1 && m < 9) pays(d(15), 'm2', 1000);
		if (m % 3 === 1) on(d(20), (day) => run({ t: 'put', c: 'incomes', r: { id: next('i'), date: day, kind: 'rent', amount: cents(75), holder: 'bank', note: 'Наем за антената на покрива' } }, 'Наем за антената, 75 €', day));
		if (m % 4 === 3) on(d(24), (day) => run({ t: 'put', c: 'transfers', r: { id: next('t'), date: day, from: 'k', to: 'main', amount: cents(200), note: 'Предадено срещу подпис' } }, 'Предадени 200 €', day));
		// Месецът се приключва в началото на следващия.
		on(addDays(lastDayOf(month), 2), (day) => run({ t: 'close', month, at: `${day}T18:00:00.000Z`, charges: chargesForMonth(b(), month) }, `Приключен месец ${month}`, day));
	}
	bill(addDays(today, -1), 'Други', 38.6, { note: 'Луга и лопата за снега', unpaid: true });

	// ── Общо събрание преди половин година и поканата за следващото ──
	const workday = (day: string): string => (isDayOff(day) ? workday(addDays(day, 1)) : day);
	const item = (id: string, kind: AgendaItem['kind'], title: string, draft: string): AgendaItem => ({ id, kind, title, draft });
	const held = workday(addDays(today, -170));
	const invite: Assembly = { id: 'ademo1', date: addDays(held, -12), on: held, at: '19:00', place: 'партера, до пощенските кутии', by: 'manager', email: 'vhod@example.com', posted: { date: addDays(held, -12), at: '18:00' }, items: [item('i1', 'usual', 'Отчет за парите през последната година', 'Приема отчета на домоуправителя.'), item('i2', 'usual', 'Боядисване на партера', 'Партерът да се боядиса за до 420 €, платени от фонд „Ремонт“.')] };
	on(invite.date, (day) => run({ t: 'put', c: 'assemblies', r: invite }, 'Покана за общо събрание', day));
	const ids = [...[1, 2, 4, 5, 6, 7, 9, 10, 12, 13, 14, 16, 18, 19, 20].map(uid), uid('М1')];
	const say = (no: string[] = [], skip: string[] = []) => Object.fromEntries(ids.map((id): [string, Choice] => [id, no.includes(id) ? 'no' : skip.includes(id) ? 'abstain' : 'yes']));
	const met: Assembly = { ...invite, start: 'first', chair: NAMES[12], clerk: NAMES[1], present: ids.map((unitId) => ({ unitId, how: 'self' })), items: invite.items.map((x, k) => ({ ...x, votes: k ? say([uid(9)], [uid(14)]) : say(), decision: x.draft })) };
	on(held, (day) => run({ t: 'put', c: 'assemblies', r: met }, 'Присъстващи и гласове', day));
	on(addDays(held, 3), (day) => {
		for (const op of closeOps(b(), met, day)) run(op.t === 'put' && op.c === 'rulings' ? { ...op, r: { ...op.r, id: next('r') } } : op, 'Протокол от общо събрание', day);
		run({ t: 'put', c: 'assemblies', r: { ...b().assemblies.find((a) => a.id === 'ademo1')!, told: { date: day, at: '08:30' } } }, 'Протоколът е обявен на входа', day);
	});
	on(addDays(today, -3), (day) =>
		run({ t: 'put', c: 'assemblies', r: { id: 'ademo2', date: day, on: workday(addDays(today, 14)), at: '19:00', place: 'партера, до пощенските кутии', by: 'manager', email: 'vhod@example.com', posted: { date: day, at: '18:00' }, items: [item('i1', 'usual', 'Годишен отчет', 'Приема отчета на домоуправителя.'), item('i2', 'manager', 'Избор на домоуправител', 'Избира домоуправител за две години.'), item('i3', 'talk', 'Санирането на блока', 'Какви оферти да се поискат.')] } }, 'Покана за общо събрание', day)
	);

	// ── Допитвания, обяви, сигнали, документи ──
	const poll = (day: string, id: string, until: string, title: string, text: string, eur: number | null, votes: Array<[number | string, Choice]>) => {
		on(day, () => run({ t: 'put', c: 'polls', r: { id, date: day, until, title, text, ...(eur ? { amount: cents(eur) } : {}) } }, `Допитване: ${title}`, day));
		votes.forEach(([no, choice], k) => on([addDays(day, 1 + (k % 4)), today, until].sort()[0], (when) => run({ t: 'put', c: 'votes', r: { id: voteId(id, uid(no)), pollId: id, unitId: uid(no), choice, date: when } }, `Глас, имот ${no}`, when)));
	};
	poll(addDays(today, -40), 'qdemo1', addDays(today, -30), 'Кога да се чисти стълбището?', 'Предложението е всеки петък сутрин вместо понеделник.', null, [[1, 'yes'], [2, 'yes'], [3, 'yes'], [4, 'no'], [5, 'yes'], [6, 'yes'], [7, 'yes'], [9, 'no'], [10, 'yes'], [12, 'yes'], [13, 'yes'], [14, 'abstain'], [16, 'yes'], [18, 'yes'], [19, 'yes'], ['М1', 'yes']]);
	poll(addDays(today, -4), 'qdemo2', addDays(today, 9), 'Да сложим ли камера на входа?', 'Една камера над входната врата, без звук. Записът се пази седем дни.', 180, [[1, 'yes'], [2, 'yes'], [4, 'yes'], [6, 'no'], [7, 'yes'], [9, 'abstain'], [10, 'yes'], [13, 'yes'], [16, 'no'], [18, 'yes'], ['М2', 'yes']]);
	on(addDays(today, -29), (day) => run({ t: 'put', c: 'rulings', r: { id: next('r'), no: Math.max(0, ...b().rulings.map((r) => r.no)) + 1, date: day, kind: 'poll', title: 'Стълбището се чисти в петък', text: 'По резултата от допитването.', pollId: 'qdemo1' } }, 'Решение по допитване', day));
	const visit = workday(addDays(today, 6));
	on(addDays(today, -2), (day) => run({ t: 'put', c: 'posts', r: { id: next('n'), date: day, title: 'Годишен преглед на асансьора', text: 'Между 10 и 12 часа асансьорът няма да работи.', until: visit, when: visit, at: '10:00' } }, 'Обява', day));
	on(addDays(today, -9), (day) => run({ t: 'put', c: 'posts', r: { id: next('n'), date: day, title: 'Моля, затваряйте вратата на мазето', text: 'Вътре влиза студ и тръбите замръзват.', until: addDays(today, 20) } }, 'Обява', day));

	const issue = (day: string, title: string, text: string, no: number, state: 'new' | 'work' | 'done', files: FileRef[], steps: Array<[number, 'work' | 'done', string]>) =>
		on(day, () => run({ t: 'put', c: 'issues', r: { id: next('s'), date: day, title, text, unitId: uid(no), files, state, shared: true, steps: steps.map(([after, st, what]) => ({ date: addDays(day, after), state: st, text: what })) } }, `Сигнал: ${title}`, day));
	issue(addDays(today, -60), 'Теч в мазето до С7', 'Капе от тръбата над вратата.', 7, 'done', [], [[1, 'work', 'Обадихме се на водопроводчик.'], [3, 'done', 'Сменен е кранът.']]);
	issue(addDays(today, -3), 'Лампата на четвъртия етаж не свети', 'От снощи е тъмно.', 14, 'work', [ref(FILES.lamp)], [[1, 'work', 'Поръчана е нова.']]);
	issue(addDays(today, -1), 'Входната врата не се затваря докрай', 'Остава отворена през нощта.', 6, 'new', [], []);

	on(addDays(first, 12), (day) => run({ t: 'put', c: 'docs', r: { id: next('d'), date: day, kind: 'contract', title: 'Договор за поддръжка на асансьора', files: [ref(FILES.contract)], until: addDays(today, 21), shared: true } }, 'Документ: договор', day));
	on(addDays(first, 20), (day) => run({ t: 'put', c: 'docs', r: { id: next('d'), date: day, kind: 'rules', title: 'Правилник за вътрешния ред', files: [], shared: true } }, 'Документ: правилник', day));
	on(addDays(today, -15), (day) => run({ t: 'put', c: 'docs', r: { id: next('d'), date: day, kind: 'invoice', title: 'Фактура за тока на общите части', files: [ref(FILES.bill)], shared: true } }, 'Документ: фактура', day));

	plan.map((p, k) => ({ ...p, k })).sort((x, y) => x.on.localeCompare(y.on) || x.k - y.k).forEach((p) => p.go(p.on));
	return entries;
}
