<script lang="ts">
	import { dropOps, fixBill, fixOps, type FixColl, type FixRecord } from '../core/fix.ts';
	import { billTotal } from '../core/ledger.ts';
	import { formatEur, parseEur } from '../core/money.ts';
	import { isMonth, monthLabel, monthRange, monthsText } from '../core/months.ts';
	import { holderOrFirst, holdersOf, type Op } from '../core/ops.ts';
	import { INCOME } from '../core/report.ts';
	import type { Book, Expense, Income, IncomeKind, Payment, Transfer } from '../core/types.ts';
	import { t } from '../texts/index.ts';
	import { dateBg, eurInput, low, unitLabel } from './labels.ts';

	interface Props {
		book: Book;
		kind: FixColl;
		id: string;
		/** Администраторът може без причина (RG-55). */
		admin: boolean;
		run: (items: Array<{ op: Op; text: string }>) => Promise<string | null>;
		done: (msg: string) => void;
		cancel: () => void;
	}
	let { book, kind, id, admin, run, done, cancel }: Props = $props();

	// Формата се отваря наново за всеки запис; началните стойности са нарочно еднократни.
	// svelte-ignore state_referenced_locally
	const old = book[kind].find((x) => x.id === id) as FixRecord;
	// svelte-ignore state_referenced_locally
	const holders = holdersOf(book.settings);
	const any = old as Partial<Expense & Payment & Income & Transfer>;
	/** Сметка за няколко месеца се поправя цялата (RG-169): общата сума, от и до. */
	// svelte-ignore state_referenced_locally
	const total = kind === 'expenses' ? billTotal(old as Expense) : old.amount;
	let amount = $state(eurInput(total));
	let month = $state(any.span?.from ?? any.month ?? '');
	let toMonth = $state(any.span?.to ?? '');
	const months = (from: string, to: string) => (isMonth(from) && isMonth(to) && to > from ? monthsText(monthRange(from, to)) : from ? monthLabel(from) : '');
	let categoryId = $state(any.categoryId ?? '');
	let doc = $state(any.doc ?? '');
	let period = $state(any.period ?? '');
	let paidOn = $state(any.paidOn ?? '');
	let date = $state(any.date ?? '');
	let unitId = $state(any.unitId ?? '');
	let method = $state(any.method ?? 'cash');
	let incomeKind = $state((any.kind ?? 'other') as IncomeKind);
	// svelte-ignore state_referenced_locally
	let holder = $state(holderOrFirst(book.settings, any.holder));
	let note = $state(any.note ?? '');
	let reason = $state('');
	let err = $state('');

	const cat = (c: string) => book.categories.find((x) => x.id === c)?.name ?? '';
	const unit = (u: string) => { const x = book.units.find((y) => y.id === u); return x ? unitLabel(book, x) : ''; };
	const person = (h?: string) => holders.find((x) => x.id === holderOrFirst(book.settings, h))?.name ?? '';
	const opt = (v: string) => v.trim() || undefined;
	/** Кой запис е — за историята. */
	// svelte-ignore state_referenced_locally
	const name = kind === 'expenses' ? `сметка ${cat(any.categoryId!)} ${months(any.span?.from ?? any.month!, any.span?.to ?? '')}` : kind === 'payments' ? `разписка № ${any.receipt}, ${low(unit(any.unitId!))}` : kind === 'incomes' ? `приход ${INCOME[any.kind!].toLowerCase()} ${dateBg(any.date!)}` : `предаване от ${dateBg(any.date!)}`;

	function build(): FixRecord {
		const base = { ...(old as object), amount: parseEur(amount), note: opt(note) };
		// Държателят се пише само ако е сменен, за да не излиза промяна, каквато няма.
		const who = holder === holderOrFirst(book.settings, any.holder) ? any.holder : holder;
		if (kind === 'expenses') return { ...base, month, categoryId, doc: opt(doc), period: opt(period), paidOn: opt(paidOn) } as Expense;
		if (kind === 'payments') return { ...base, date, unitId, method, holder: who } as Payment;
		if (kind === 'incomes') return { ...base, date, kind: incomeKind, holder: who } as Income;
		return { ...base, date } as Transfer;
	}
	/** Какво се сменя, с думи: „сума 35,00 € → 36,00 €“. */
	function diffText(a: FixRecord, b: FixRecord): string {
		const x = a as typeof any;
		const y = b as typeof any;
		const say: Array<[string, string, string]> = [
			['сума', formatEur(total), formatEur(y.amount!)],
			['месец', months(any.span?.from ?? x.month ?? '', any.span?.to ?? ''), months(y.month ?? '', kind === 'expenses' ? toMonth : '')],
			['категория', cat(x.categoryId ?? ''), cat(y.categoryId ?? '')],
			['дата', x.date ? dateBg(x.date) : '', y.date ? dateBg(y.date) : ''],
			['платена на', x.paidOn ? dateBg(x.paidOn) : '', y.paidOn ? dateBg(y.paidOn) : ''],
			['имот', unit(x.unitId ?? ''), unit(y.unitId ?? '')],
			['начин', x.method === 'bank' ? 'по банка' : 'в брой', y.method === 'bank' ? 'по банка' : 'в брой'],
			['вид', x.kind ? INCOME[x.kind] : '', y.kind ? INCOME[y.kind] : ''],
			['парите са при', person(x.holder), person(y.holder)],
			['бележка №', x.doc ?? '', y.doc ?? ''],
			['период', x.period ?? '', y.period ?? ''],
			['забележка', x.note ?? '', y.note ?? '']
		];
		return say.filter(([, p, q]) => p !== q).map(([l, p, q]) => `${l} ${p || '—'} → ${q || '—'}`).join('; ');
	}

	const tail = () => (reason.trim() ? ` (${reason.trim()})` : '');
	async function apply(ops: Op[] | string, text: (op: Op) => string, msg: string) {
		err = '';
		if (typeof ops === 'string') return (err = ops);
		const res = await run(ops.map((op) => ({ op, text: text(op) })));
		if (res) err = res;
		else done(msg);
	}
	function save(e: SubmitEvent) {
		e.preventDefault();
		let next: FixRecord;
		try {
			next = build();
		} catch (x) {
			return void (err = (x as Error).message);
		}
		const what = diffText(old, next);
		apply(
			kind === 'expenses' ? fixBill(book, next as Expense, month, toMonth || month, reason, admin) : fixOps(book, kind, next, reason, new Date().toISOString(), admin),
			(op) => (op.t === 'reverse' ? `Сторно за поправка: ${name}${tail()}` : op.t === 'del' ? `Заменен запис: ${name}${tail()}` : `Поправка на ${name}${kind === 'payments' ? `, вече разписка № ${((op as { r: Payment }).r).receipt}` : ''}: ${what}${tail()}`),
			`Поправено: ${what}`
		);
	}
	function drop() {
		apply(dropOps(book, kind, id, reason, new Date().toISOString(), admin), () => `${kind === 'payments' ? 'Сторно' : 'Изтрито'}: ${name}, ${formatEur(total)}${tail()}`, kind === 'payments' ? 'Плащането е сторнирано.' : 'Записът е изтрит.');
	}
</script>

<form class="fix" onsubmit={save}>
	<div class="fields">
		{#if kind === 'expenses'}
			<label class="field">{t.bill.from}<input type="month" bind:value={month} required /></label>
			<label class="field">{t.bill.to}<input type="month" bind:value={toMonth} min={month} /></label>
			<label class="field">Категория<select bind:value={categoryId}>{#each book.categories as c (c.id)}<option value={c.id}>{c.name}</option>{/each}</select></label>
		{:else}
			<label class="field">Дата<input type="date" bind:value={date} required /></label>
		{/if}
		{#if kind === 'payments'}
			<label class="field">Имот<select bind:value={unitId}>{#each book.units as u (u.id)}<option value={u.id}>{unitLabel(book, u)}</option>{/each}</select></label>
			<label class="field">Начин<select bind:value={method}><option value="cash">В брой</option><option value="bank">По банка</option></select></label>
		{/if}
		{#if kind === 'incomes'}<label class="field">Какво<select bind:value={incomeKind}>{#each Object.entries(INCOME) as [k, l] (k)}<option value={k}>{l}</option>{/each}</select></label>{/if}
		<label class="field">Сума (€)<input inputmode="decimal" bind:value={amount} required /></label>
		{#if holders.length > 1 && (kind === 'payments' || kind === 'incomes')}<label class="field">Парите са при<select bind:value={holder}>{#each holders as h (h.id)}<option value={h.id}>{h.name}</option>{/each}</select></label>{/if}
		{#if kind === 'expenses'}
			{#if !any.unpaid}<label class="field">{t.bill.paidOn}<input type="date" bind:value={paidOn} /></label>{/if}
			<label class="field">Бележка №<input bind:value={doc} /></label>
			<label class="field">{t.bill.period}<input bind:value={period} /></label>
		{/if}
		<label class="field">Забележка<input bind:value={note} /></label>
		<label class="field">{admin ? 'Причина (по желание)' : 'Защо се променя'}<input bind:value={reason} required={!admin} /></label>
	</div>
	{#if any.span}<p class="muted small">{t.bill.whole(months(any.span.from, any.span.to))}</p>{/if}
	{#if kind === 'payments'}<p class="muted small">Старата разписка се сторнира, а поправеното плащане получава нов номер.</p>{/if}
	{#if err}<p class="notice err">{err}</p>{/if}
	<div class="spread">
		<div class="row"><button class="btn small primary">Запази поправката</button><button type="button" class="btn small" onclick={cancel}>Отказ</button></div>
		<button type="button" class="btn small danger" onclick={drop}>{kind === 'payments' ? 'Сторнирай плащането' : 'Изтрий записа'}</button>
	</div>
</form>

<style>
	.fix {
		display: grid;
		gap: 12px;
		padding: 14px;
		border-radius: var(--radius-md);
		background: var(--bg);
	}
	p {
		margin: 0;
	}
</style>
