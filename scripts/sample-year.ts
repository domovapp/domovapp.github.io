/**
 * Измислен вход с цяла година сметки: за екранните снимки на сайта (scripts/make-screens.py).
 *
 *     node scripts/sample-year.ts > /tmp/primer.json
 *
 * Излиза архив, който се отваря с „Отвори архив“. Тук никога не се слагат реални имена, телефони или адреси.
 */
import { accounts, chargesForMonth, summarize } from '../src/lib/core/ledger.ts';
import { cents } from '../src/lib/core/money.ts';
import { apply, check, FORMAT_VERSION, type Entry, type Op } from '../src/lib/core/ops.ts';
import { DEFAULT_CATEGORIES, MIN_WAGE, newUnit, setupOps } from '../src/lib/core/setup.ts';
import type { Book, Choice, UnitKind } from '../src/lib/core/types.ts';

const NAME = 'бл. 12, вх. А (пример)';
const TODAY = '2026-12-23';
const entries: Entry[] = [];
let book: Book | null = null;
let id = 0;
const next = (p: string) => `${p}primer${++id}`;

function run(op: Op, text: string, at: string): void {
	const wrong = check(book, op, TODAY);
	if (wrong) throw new Error(`${text}: ${wrong}`);
	book = apply(book, op);
	entries.push({ n: entries.length + 1, at: `${at}T10:00:00.000Z`, text, op });
}

const setup = setupOps({
	settings: {
		name: NAME,
		address: 'ж.к. Липите',
		startMonth: '2026-01',
		openingCash: cents(186.4),
		fund: { method: 'fixed', amount: cents(4) },
		minWage: MIN_WAGE,
		holders: [
			{ id: 'main', name: 'Домоуправител' },
			{ id: 'k', name: 'Касиер' }
		],
		onSale: 'keep',
		shares: { exempt: 'cash', excluded: 'others' },
		showDebts: true
	},
	buildings: [{ name: NAME, entrances: [{ name: 'А', from: 1, to: 15, floors: 5, firstFloor: 1 }] }],
	categories: DEFAULT_CATEGORIES
});
const area = [68, 82, 55];
const total = 5 * area.reduce((a, b) => a + b, 0);
const people = [2, 3, 1, 4, 2, 1, 2, 3, 2, 1, 2, 2, 3, 2, 2];
let i = 0;
for (const x of setup) {
	const op = structuredClone(x.op);
	if (op.t === 'put' && op.c === 'units') {
		const n = i++;
		Object.assign(op.r, { residents: people[n], areaM2: area[n % 3], idealPart: Math.round((area[n % 3] / total) * 10000) / 100, opening: 0 });
		if (n === 14) Object.assign(op.r, { exempt: { reason: 'Домоуправител, освободен вместо възнаграждение' } });
	}
	run(op, x.text, '2026-01-02');
}
const b = () => book!;
// Под земята: гаражите и мазетата не участват в общите сметки.
for (const [kind, floor, numbers] of [['garage', 0, ['Г1', 'Г2', 'Г3']], ['storage', -1, ['М1', 'М2', 'М3', 'М4', 'М5']]] as Array<[UnitKind, number, string[]]>)
	for (const no of numbers) run({ t: 'put', c: 'units', r: { ...newUnit(b().entrances[0].id, no, floor, kind), id: next('u'), residents: 0, participates: false } }, `Имот ${no}`, '2026-01-02');
const cat = (name: string) => b().categories.find((c) => c.name === name)!.id;
const unit = (no: number) => b().units.find((u) => u.number === String(no))!.id;

const LIGHT = [8.9, 8.4, 7.9, 7.1, 6.6, 6.2, 6.1, 6.3, 7, 7.7, 8.5, 9.1];
const LIFT = [11.2, 10.8, 10.9, 10.1, 9.8, 9.4, 9.1, 8.9, 9.9, 10.4, 11, 11.6];
const EXTRA: Record<number, Array<[string, number, string]>> = {
	3: [['Ремонти', 214, 'Нов домофон']],
	5: [['Други', 18.6, 'Крушки и ключ за мазето']],
	9: [['Ремонти', 168, 'Поправка на входната врата']],
	11: [['Други', 12.4, 'Сол за стълбите']]
};
let receipt = 0;
const pad = (n: number) => String(n).padStart(2, '0');

for (let m = 1; m <= 12; m++) {
	const month = `2026-${pad(m)}`;
	const bills: Array<[string, number, string?]> = [['Ток общи части', LIGHT[m - 1]], ['Ток асансьор', LIFT[m - 1]], ['Поддръжка на асансьора', 36], ['Почистване', 45], ...(EXTRA[m] ?? [])];
	bills.forEach(([name, eur, note], k) =>
		run({ t: 'put', c: 'expenses', r: { id: next('x'), month, categoryId: cat(name), amount: cents(eur), scope: { level: 'all' }, paidOn: `${month}-${pad(8 + k)}`, paid: { from: 'cash', holder: 'main' }, note } }, `${name}, ${eur} €`, `${month}-${pad(8 + k)}`)
	);
	// Плаща се на тримесечие, с кръгла сума: всеки месец други имоти. Номер 8 и 11 изостават накрая.
	for (let n = 1; n <= 14; n++) {
		if (n % 3 !== m % 3 || (n === 8 && m >= 10) || (n === 11 && m >= 7)) continue;
		const owed = -accounts(b(), undefined, new Date(`${month}-28`)).get(unit(n))!.balance;
		const amount = Math.max(1500, Math.ceil((owed + 2900) / 500) * 500);
		const day = 2 + n;
		run({ t: 'put', c: 'payments', r: { id: next('p'), unitId: unit(n), date: `${month}-${pad(day)}`, amount, method: n % 4 === 0 ? 'bank' : 'cash', receipt: ++receipt, holder: n % 3 === 0 ? 'k' : 'main' } }, `Плащане, имот ${n}`, `${month}-${pad(day)}`);
	}
	if (m === 6) run({ t: 'put', c: 'incomes', r: { id: next('i'), date: '2026-06-15', kind: 'ads', amount: cents(60), note: 'Рекламно пано на партера' } }, 'Друг приход', '2026-06-15');
	if (m === 11) run({ t: 'put', c: 'transfers', r: { id: next('t'), date: '2026-11-20', from: 'k', to: 'main', amount: cents(200), note: 'Предадено' } }, 'Предадени 200 €', '2026-11-20');
	const last = `${month}-${new Date(2026, m, 0).getDate()}`;
	if (m < 12) run({ t: 'close', month, at: `${last}T18:00:00.000Z`, charges: chargesForMonth(b(), month) }, `Приключен месец ${month}`, last);
}

// Новини, допитвания, решения и сигнали
const vote = (pollId: string, n: number, choice: Choice, date: string, paper = false) =>
	run({ t: 'put', c: 'votes', r: { id: `${pollId}|${unit(n)}`, pollId, unitId: unit(n), choice, date, ...(paper ? { paper } : {}) } }, `Глас, имот ${n}`, date);
const camera = next('q');
run({ t: 'put', c: 'polls', r: { id: camera, date: '2026-12-18', until: '2027-01-10', title: 'Да сложим ли камера на входа?', text: 'Една камера над входната врата, без звук. Записът се пази седем дни.', amount: cents(180) } }, 'Допитване', '2026-12-18');
for (const [n, c, paper] of [[1, 'yes'], [2, 'yes'], [4, 'yes'], [5, 'no'], [6, 'yes'], [7, 'yes', true], [9, 'abstain'], [10, 'yes'], [12, 'yes'], [13, 'no', true]] as Array<[number, Choice, boolean?]>) vote(camera, n, c, '2026-12-20', paper);
run({ t: 'put', c: 'posts', r: { id: next('n'), date: '2026-12-21', title: 'Асансьорът се проверява на 8 януари', text: 'Между 9 и 12 часа няма да работи.', until: '2027-01-08' } }, 'Обява', '2026-12-21');
run({ t: 'put', c: 'rulings', r: { id: next('r'), no: 1, date: '2026-02-26', kind: 'assembly', title: 'Нов домофон за всички апартаменти', text: 'Избрана е офертата за 214 €.' } }, 'Решение № 1', '2026-02-26');
run({ t: 'put', c: 'rulings', r: { id: next('r'), no: 2, date: '2026-09-04', kind: 'assembly', title: 'Поправка на входната врата', text: 'Плаща се по идеални части.' } }, 'Решение № 2', '2026-09-04');
const lamp = next('s');
run({ t: 'put', c: 'issues', r: { id: lamp, date: '2026-12-21', title: 'Лампата на третия етаж не свети', unitId: unit(9), files: [], state: 'work', shared: true, steps: [{ date: '2026-12-22', state: 'work', text: 'Поръчана е нова.' }] } }, 'Сигнал', '2026-12-21');
const bulb = next('s');
run({ t: 'put', c: 'issues', r: { id: bulb, date: '2026-12-22', title: 'Входната врата не се затваря докрай', unitId: unit(5), files: [], state: 'new', steps: [] } }, 'Сигнал', '2026-12-22');
run({ t: 'put', c: 'docs', r: { id: next('d'), date: '2026-01-15', kind: 'contract', title: 'Договор за поддръжка на асансьора', files: [], until: '2027-01-15', shared: true } }, 'Документ', '2026-01-15');

const s = summarize(b());
const seen = b().units.map((u) => `${u.number}:${(s.accounts.get(u.id)!.balance / 100).toFixed(2)}`).join(' ');
console.error(`Записи: ${entries.length}. Сметки: ${seen}`);
console.log(JSON.stringify({ format: 'domovapp', version: FORMAT_VERSION, exportedAt: `${TODAY}T10:00:00.000Z`, book: { id: 'primer-bl-12', name: NAME, entries, people: {} } }, null, 1));
