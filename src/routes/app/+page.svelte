<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { annualSummary, billTotal, checks, hasFund, type Status, unpaidExpenses, wageMissing, wholeBills } from '#lib/core/ledger.ts';
	import { holdersOf } from '#lib/core/ops.ts';
	import { usedFiles } from '#lib/core/files.ts';
	import { flat, onFloors } from '#lib/core/floors.ts';
	import { monthOf } from '#lib/core/months.ts';
	import { payOn, waiting } from '#lib/core/bank.ts';
	import { todo } from '#lib/core/assembly.ts';
	import { pollState } from '#lib/core/polls.ts';
	import { t } from '#lib/texts/index.ts';
	import { tableYears } from '#lib/core/table.ts';
	import { ending } from '#lib/core/todos.ts';
	import { dateBg, entranceName, entrancesOf, floorItems, todayIso, unitName } from '#lib/ui/labels.ts';
	import { day } from '#lib/ui/meet.ts';
	import { formatEur } from '#lib/core/money.ts';
	import { store } from '#lib/store/book.svelte.ts';
	import { fileKeys } from '#lib/store/files.ts';
	import { api, SERVER } from '#lib/store/remote.ts';
	import { waitingFor } from '#lib/store/waiting.svelte.ts';
	import { session } from '#lib/store/session.svelte.ts';
	import AccountPanel from '#lib/ui/AccountPanel.svelte';
	import Facade from '#lib/ui/Facade.svelte';
	import FloorPlan from '#lib/ui/FloorPlan.svelte';
	import MonthBars from '#lib/ui/MonthBars.svelte';
	import StatusChips from '#lib/ui/StatusChips.svelte';
	import UnitTable from '#lib/ui/UnitTable.svelte';
	import { remembered, remember } from '#lib/ui/view.ts';
	import AskPush from '#lib/ui/AskPush.svelte';

	const book = $derived(store.book!);
	const s = $derived(store.sum!);
	const issues = $derived(checks(book));
	const year = new Date().getFullYear();
	const noWage = $derived(wageMissing(book, todayIso()));
	let filter = $state<'all' | Status>('all');
	let selected = $state<string | null>(null);
	let entrance = $state<string>('all');
	/** Фасада или таблица — помни се на това устройство. */
	let table = $state(remembered() === 'table');
	function look(t: boolean) {
		table = t;
		remember(t ? 'table' : 'facade');
	}
	/** Входове без въведени етажи (RG-159): подреждат се направо тук. */
	const unsorted = $derived(store.canEdit ? book.entrances.filter((e) => entrance === 'all' || e.id === entrance).map((e) => ({ id: e.id, name: book.entrances.length > 1 ? entranceName(e) : '', units: book.units.filter((u) => u.entranceId === e.id) })).filter((x) => flat(x.units)) : []);
	let sorting = $state<string | null>(null);
	let sortErr = $state('');
	const thisYear = $derived(tableYears(book)[0]);
	const sel = $derived(selected && book.units.some((u) => u.id === selected) ? selected : null);
	const holders = $derived(holdersOf(book.settings));
	const annual = $derived(annualSummary(book, new Date().getFullYear(), todayIso()));
	const unpaid = $derived(wholeBills(unpaidExpenses(book)));
	/** Съседи, които чакат одобрение на данните си (RG-135). */
	const asks = $derived(waitingFor.asks);
	onMount(() => void waitingFor.load(store.rec?.id));
	/** Файлове, които книгата иска, а ги няма: върнат архив без тях, друг браузър (RG-85, RG-154). */
	let lost = $state(0);
	onMount(() => {
		const used = [...usedFiles(book).keys()];
		if (used.length && store.rec) fileKeys(store.rec.id).then((here) => (lost = used.filter((k) => !here.has(k)).length), () => undefined);
	});
	/** Второто място за архива не отговаря (RG-144). */
	let outside = $state.raw<{ error?: string; since?: string }>({});
	onMount(() => {
		if (SERVER && session.me?.admin) api<typeof outside>('GET', 'backup').then((x) => (outside = x), () => undefined);
	});
	/** Сметки от доставчици, дошли по пощата (RG-139). */
	const bills = $derived(waitingFor.bills);
	const fresh = $derived(book.issues.filter((i) => i.state === 'new').length);
	/** Договор или застраховка, които изтичат до месец. */
	const ends = $derived(ending(book, todayIso()));
	const polls = $derived(book.polls.filter((p) => pollState(p, todayIso()) === 'open').length);
	/** Какво предстои по общите събрания, с последния ден. */
	const meet = $derived(book.assemblies.flatMap((a) => {
		const d = todo(a, todayIso());
		const what = t.meet.dash(day(a.on), a.at);
		return d ? [{ id: a.id, warn: d.what !== 'meet' && d.by <= todayIso(new Date(Date.now() + 2 * 864e5)), text: d.what === 'post' && d.by < todayIso() ? t.meet.todo.late(what, day(d.by)) : t.meet.todo[d.what](what, day(d.by)) }] : [];
	}));
	/** Докато няма нито сметка, нито плащане, „Платили 100%“ не значи нищо. */
	const started = $derived(book.expenses.length > 0 || book.payments.length > 0 || book.units.some((u) => u.opening));
	const moves = $derived(payOn(book) ? waiting(book).length : 0);
	const formerOpen = $derived(s.former.filter((f) => f.balance !== 0));
	const lateAnnual = $derived(new Set([...(annual?.byUnit ?? new Map()).entries()].filter(([, st]) => st.state === 'late').map(([id]) => id)));
</script>

<svelte:head><title>Табло — Domovapp</title></svelte:head>

{#if !book.expenses.length && !book.payments.length}
	<section class="notice spread start">
		<span>{t.into.start}</span>
		<span class="row"><a class="btn small act" href="{resolve('/import')}?into=1">{t.into.link}</a><a class="btn small" href={resolve('/app/units')}>Имоти</a><a class="btn small primary" href={resolve('/app/expenses')}>Сметки на месеца</a></span>
	</section>
{/if}

{#if SERVER && store.canEdit}<AskPush lead={t.ask.push.leadManager} icon />{/if}
{#if fresh}<p class="notice warn"><a href={resolve('/app/issues')}>{t.issues.dash(fresh)}</a></p>{/if}
{#if asks}<p class="notice warn"><a href="{resolve('/app/neighbors')}#iskania">{t.folk.asksDash(asks)}</a></p>{/if}
{#if outside.error}<p class="notice err" role="alert">{t.version.outside(dateBg(todayIso(new Date(outside.since ?? Date.now()))), outside.error)}</p>{/if}
{#if bills}<p class="notice warn"><a href="{resolve('/app/expenses')}#poshta">{t.bills.dash(bills)}</a></p>{/if}
{#each ends as d (d.id)}<p class="notice warn"><a href={resolve('/app/documents')}>{t.docs.ending(d.title, dateBg(d.until!))}</a></p>{/each}
{#each meet as x (x.id)}<p class={['notice', x.warn && 'warn']}><a href="{resolve('/app/assembly')}?id={x.id}">{x.text}</a></p>{/each}
{#if polls}<p class="notice"><a href={resolve('/app/news')}>{t.news.dash(polls)}</a></p>{/if}
{#if moves}<p class="notice"><a href={resolve('/app/bank')}>{t.pay.dash(moves)}</a></p>{/if}

{#if noWage}
	<p class="notice warn">Няма минимална заплата за {year} г. и вноската за фонда е по старата. <a href={resolve('/app/settings')}>Въведете я в „Настройки“</a></p>
{/if}

<div class={['grid', table && 'one']}>
	<section class="card stack">
		<div class="spread">
			<div class="row"><h1 class="title">Входът</h1><span class="row" role="group" aria-label="Изглед"><button class={['btn', 'small', !table && 'primary']} aria-pressed={!table} onclick={() => look(false)}>Фасада</button><button class={['btn', 'small', table && 'primary']} aria-pressed={table} onclick={() => look(true)}>Таблица</button></span></div>
			<StatusChips {s} total={book.units.length} bind:filter />
		</div>
		{#if book.entrances.length > 1}
			<div class="row ents" role="group" aria-label="Вход">
				<button class={['btn', 'small', entrance === 'all' && 'primary']} onclick={() => (entrance = 'all')}>Всички входове</button>
				{#each entrancesOf(book) as e (e.id)}<button class={['btn', 'small', entrance === e.id && 'primary']} onclick={() => (entrance = e.id)}>{book.buildings.length > 1 ? `${book.buildings.find((b) => b.id === e.buildingId)?.name}, ` : ''}{entranceName(e)}</button>{/each}
			</div>
		{/if}
		{#if table}
			<UnitTable {book} year={thisYear} {filter} {entrance} href={(id) => `${resolve('/app/unit')}?id=${id}`} />
			<p class="small"><a href={resolve('/app/table')}>Приходи и разходи, други години, печат и Excel</a></p>
		{:else}
			<Facade {book} accounts={s.accounts} {filter} {entrance} selected={sel} onselect={(id) => (selected = id)} marked={lateAnnual} />
			{#each unsorted as e (e.id)}
				<div class="notice spread"><span>{t.look.flat(onFloors(e.units).length, e.name)}</span>{#if sorting !== e.id}<button class="btn small primary" onclick={() => (sorting = e.id)}>{t.look.arrange}</button>{/if}</div>
				{#if sorting === e.id}<FloorPlan units={e.units} oncancel={() => (sorting = null)} onsave={async (moved) => {
					sortErr = moved.length ? ((await store.run(floorItems(book, $state.snapshot(moved)))) ?? '') : '';
					if (!sortErr) sorting = null;
				}} />{/if}
			{/each}
			{#if sortErr}<p class="notice err">{sortErr}</p>{/if}
		{/if}
		{#if lateAnnual.size && !table}<p class="small muted legend"><span class="ldot" aria-hidden="true"></span> Годишната вноска не е внесена след срока</p>{/if}
	</section>
	<div class="stack">
		<div class="two">
			<section class={['card', 'cash', s.cash < 0 && 'neg']}>
				<p class="label">В касата</p>
				<p class="big num">{formatEur(s.cash)}</p>
				{#if holders.length > 1}<p class="hint">{#each holders as h, i (h.id)}{i ? ' · ' : ''}{h.name}: <span class="whole">{formatEur(s.cashByHolder.get(h.id) ?? 0)}</span>{/each}</p>{/if}
				{#if hasFund(book)}<p class="hint">Във фонд „Ремонт“: <span class="whole">{formatEur(s.fund.inHand)}</span>{#if s.fund.missing}{' '}· дължат се още <span class="whole">{formatEur(s.fund.missing)}</span>{/if}</p>{/if}
				{#if unpaid.length}<p class="hint"><a href={resolve('/app/expenses')}>Чакат плащане {unpaid.length === 1 ? '1 сметка' : `${unpaid.length} сметки`}: {formatEur(unpaid.reduce((t, x) => t + billTotal(x), 0))}</a></p>{/if}
				{#if s.cashShare}<p class="hint">Поети от касата през {year}: {formatEur(s.cashShare)} (дял на имотите, които не плащат)</p>{/if}
				<details>
					<summary>Чии са парите</summary>
					<dl>
						<dt>Платено напред от имотите</dt><dd>{formatEur(s.whose.ahead)}</dd>
						{#if s.whose.owes}<dt>Още дължат</dt><dd>{formatEur(-s.whose.owes)}</dd>{/if}
						{#if s.whose.fund}<dt>Фонд „Ремонт“{s.fund.missing ? ' (с дължимото)' : ''}</dt><dd>{formatEur(s.whose.fund)}</dd>{/if}
						{#if s.whose.former}<dt>Бивши собственици</dt><dd>{formatEur(s.whose.former)}</dd>{/if}
						{#if s.whose.waiting}<dt>За неплатени сметки</dt><dd>{formatEur(s.whose.waiting)}</dd>{/if}
						{#if s.whose.prepaid}<dt>{t.bill.prepaid}</dt><dd>{formatEur(-s.whose.prepaid)}</dd>{/if}
						<dt>Общи пари</dt><dd>{formatEur(s.whose.common)}</dd>
					</dl>
					<p>{s.whose.common < 0 ? 'Общите пари са на минус. Разликата засега е покрита с парите, внесени напред от съседите.' : 'Общите пари са от началото и от други приходи, без поетото от касата.'}</p>
				</details>
				{#if s.cash < 0}<p class="hint">На минус е, защото платилите са {s.share.paidPct}% от имотите.</p>{/if}
			</section>
			<section class="card">
				<p class="label muted">Дължат</p>
				<p class="big num">{s.share.owes} <span class="muted of">от {s.share.total}</span></p>
				<p class={['num', s.owingCount ? 'due' : 'ok']}>{s.owingCount ? `общо ${formatEur(s.owingTotal)}` : started ? 'Никой не дължи' : t.fix.none}</p>
				{#if s.share.total && started}
					<div class="bar" role="img" aria-label="Платили {s.share.paidPct}%, дължат {100 - s.share.paidPct}%"><span style:width="{s.share.paidPct}%"></span></div>
					<p class="hint muted">Платили {s.share.paid} ({s.share.paidPct}%) · Дължат {s.share.owes} ({100 - s.share.paidPct}%)</p>
				{/if}
			</section>
		</div>
		{#if annual}
			<section class="card">
				<p class="label muted">Годишна вноска {annual.year}, срок {dateBg(annual.due)}</p>
				<p class="num an"><strong>Внесли {annual.paid} от {annual.total}</strong>{#if annual.late}{' · '}<span class="late">не са внесли {annual.late}</span>{:else if annual.pending}{' · '}<span class="muted">предстоят {annual.pending}</span>{/if}</p>
			</section>
		{/if}
		{#if formerOpen.length}
			<section class="card stack">
				<p class="label muted">Бивши собственици с неуредени сметки</p>
				{#each formerOpen as f (f.change.id)}
					<a class="spread former" href="{resolve('/app/unit')}?id={f.change.unitId}">
						<span>{f.unit ? unitName(f.unit) : ''}{f.change.formerName ? `, ${f.change.formerName}` : ''}</span>
						<span class={['num', f.balance < 0 ? 'due' : 'ok']}>{f.balance < 0 ? `дължи ${formatEur(-f.balance)}` : `да му се върнат ${formatEur(f.balance)}`}</span>
					</a>
				{/each}
			</section>
		{/if}
		{#if table}<!-- в таблицата номерът отваря имота -->
		{:else if sel}
			<section class="card stack">
				<AccountPanel {book} account={s.accounts.get(sel)!} charges={s.charges} unitId={sel} />
				<div class="row">
					<a class="btn small" href="{resolve('/app/unit')}?id={sel}">Отвори имота</a>
					<a class="btn small primary act" href="{resolve('/app/payments')}?unit={sel}">+ Плащане</a>
				</div>
			</section>
		{:else}
			<section class="card muted">Изберете прозорец, за да видите личната сметка на имота.</section>
		{/if}
		{#if issues.length || lost}
			<section class="notice warn">
				<strong>Проверки</strong>
				<ul>{#each issues as i, n (n)}<li>{i.text}</li>{/each}{#if lost}<li>{t.files.lost(lost)} <a href={resolve('/app/documents')}>{t.files.lostGo}</a></li>{/if}</ul>
			</section>
		{/if}
	</div>
</div>
<section class="card mt"><MonthBars byMonth={s.byMonth} /></section>

<style>
	.start {
		margin-bottom: 16px;
	}
	.grid {
		display: grid;
		grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr);
		gap: 16px;
		align-items: start;
	}
	.grid.one {
		grid-template-columns: minmax(0, 1fr);
	}
	.two {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 16px;
	}
	.cash {
		background: var(--primary);
		border-color: var(--primary);
		color: #fff;
	}
	.cash.neg {
		background: var(--due);
		border-color: var(--due);
	}
	.label {
		margin: 0 0 6px;
		font-size: 0.875rem;
	}
	.cash .label,
	.cash .hint {
		color: var(--on-primary);
	}
	.cash a {
		color: #fff;
	}
	.cash details {
		margin-top: 8px;
		font-size: 0.875rem;
		color: var(--on-primary);
	}
	.cash summary {
		cursor: pointer;
	}
	.cash dl {
		display: grid;
		grid-template-columns: 1fr auto;
		gap: 4px 10px;
		margin: 8px 0;
	}
	.cash dd {
		margin: 0;
		text-align: right;
		white-space: nowrap;
		font-variant-numeric: tabular-nums;
	}
	.cash details p {
		margin: 0;
		font-size: 0.8125rem;
	}
	.big {
		margin: 0;
		font-size: 2rem;
		font-weight: 700;
		letter-spacing: -1px;
	}
	.of {
		font-size: 1rem;
		font-weight: 500;
	}
	.hint,
	.due,
	.ok {
		margin: 6px 0 0;
		font-size: 0.875rem;
	}
	.due,
	.ok {
		font-weight: 600;
	}
	.mt {
		margin-top: 16px;
	}
	.bar {
		height: 8px;
		margin-top: 10px;
		border-radius: 4px;
		background: var(--due-tint);
		overflow: hidden;
	}
	.bar span {
		display: block;
		height: 100%;
		background: var(--paid-ink);
	}
	.an {
		margin: 0;
	}
	.late::before {
		content: '● ';
		color: var(--accent);
	}
	.legend {
		margin: 0;
	}
	.ldot {
		display: inline-block;
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: var(--accent);
	}
	.former {
		color: inherit;
		text-decoration: none;
		font-size: 0.875rem;
	}
	.due {
		color: var(--due);
	}
	ul {
		margin: 6px 0 0;
		padding-left: 18px;
	}
	@media (max-width: 900px) {
		.grid {
			grid-template-columns: 1fr;
		}
	}
	@media (max-width: 520px) {
		.two {
			grid-template-columns: 1fr;
		}
	}
</style>
