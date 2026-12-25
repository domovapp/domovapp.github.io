<script lang="ts">
	import { tick } from 'svelte';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { formatEur } from '#lib/core/money.ts';
	import { addMonths, isMonth, monthLabel, monthOf } from '#lib/core/months.ts';
	import { monthReport, statements } from '#lib/core/report.ts';
	import { store } from '#lib/store/book.svelte.ts';
	import { t } from '#lib/texts/index.ts';
	import { statementText, unitLabel } from '#lib/ui/labels.ts';
	import MonthReport from '#lib/ui/MonthReport.svelte';
	import { printNode } from '#lib/ui/print.ts';
	import SendMonth from '#lib/ui/SendMonth.svelte';
	import ShareButtons from '#lib/ui/ShareButtons.svelte';
	import { SERVER } from '#lib/store/remote.ts';
	import Statement from '#lib/ui/Statement.svelte';

	const book = $derived(store.book!);
	const now = monthOf(new Date());
	const start = store.book!.settings.startMonth;
	const asked = page.url.searchParams.get('m') ?? '';
	/** Последният изтекъл месец, ако воденето вече е започнало. */
	let month = $state(isMonth(asked) && asked >= start && asked <= now ? asked : [addMonths(now, -1), start].sort()[1]);
	let view = $state<'house' | 'units'>(page.url.searchParams.get('unit') ? 'units' : 'house');
	let full = $state(false);
	const report = $derived(monthReport(book, month));
	const list = $derived(view === 'units' ? statements(book, month) : []);
	let picked = $state(page.url.searchParams.get('unit') ?? '');
	const index = $derived(Math.max(0, list.findIndex((s) => s.units.some((u) => u.id === picked))));
	const current = $derived(list[index]);
	const go = (n: number) => (picked = list[(index + n + list.length) % list.length].units[0].id);

	let house = $state<{ element: () => HTMLElement | undefined }>();
	let one = $state<HTMLElement>();
	let all = $state<HTMLElement>();
	let printing = $state(false);
	let msg = $state('');
	async function printAll() {
		printing = true;
		await tick();
		if (all) printNode(all);
		printing = false;
	}
	/** Споделя текста, а където няма „Сподели“ — копира го. */
	async function share() {
		msg = '';
		const text = statementText(book, month, current);
		if (navigator.share) {
			await navigator.share({ text }).catch(() => undefined);
			return;
		}
		await navigator.clipboard.writeText(text).then(
			() => (msg = 'Копирано. Поставете го във Viber, имейл или съобщение.'),
			() => (msg = 'Браузърът не позволи копиране. Използвайте „Печат или PDF“.')
		);
	}
</script>

<svelte:head><title>Отчети — Domovapp</title></svelte:head>

<div class="stack">
	<div class="spread">
		<h1 class="title">Отчети</h1>
		<div class="row">
			<button class="btn small" onclick={() => (month = addMonths(month, -1))} disabled={month <= start} aria-label="Предишен месец">‹</button>
			<input class="inp" type="month" bind:value={() => month, (v) => isMonth(v) && v >= start && v <= now && (month = v)} min={start} max={now} aria-label="Месец" />
			<button class="btn small" onclick={() => (month = addMonths(month, 1))} disabled={month >= now} aria-label="Следващ месец">›</button>
		</div>
	</div>
	<div class="row" role="group" aria-label="Кой отчет">
		<button class={['btn', view === 'house' && 'primary']} onclick={() => (view = 'house')}>За таблото на входа</button>
		<button class={['btn', view === 'units' && 'primary']} onclick={() => (view = 'units')}>За всеки имот</button>
	</div>
	{#if month > now}
		<p class="notice">Воденето започва от {monthLabel(start)}. Първият отчет ще е за него.</p>
	{:else if !report.closed}
		<p class="notice warn">{monthLabel(month)} още не е приключен и сумите може да се променят. <a href={resolve('/app/expenses')}>Приключете месеца в „Сметки“</a></p>
	{/if}

	{#if view === 'house'}
		<p class="muted small">Законът иска отчетът да е на видно място във входа всеки месец. В него няма данни за отделни имоти.{#if !book.settings.address}{' '}<a href={resolve('/app/settings')}>Добавете адреса</a>, образецът го иска.{/if}</p>
		<div class="row">
			<button class="btn primary" onclick={() => { const el = house?.element(); if (el) printNode(el); }}>Печат или PDF</button>
			{#if report.closed}<ShareButtons text={t.month.shareText(book.settings.name, monthLabel(month), formatEur(report.incomeTotal), formatEur(report.expenseTotal), formatEur(report.cash.end), report.fund ? formatEur(report.fund.end) : '')} group={book.settings.group} path="/home?t=docs" onmsg={(s) => (msg = s)} />{/if}
			<label class="check small"><input type="checkbox" bind:checked={full} /> И редовете без суми, както са в образеца</label>
		</div>
		{#if msg}<p class="notice" role="status">{msg}</p>{/if}
		{#if SERVER && report.closed && store.rec?.role !== 'auditor'}<SendMonth {month} />{/if}
		<MonthReport bind:this={house} {book} {report} {full} />
		<p class="muted small">Сметка на грешен ред? Редът се избира в „Сметки“, в категорията ѝ.</p>
	{:else if current}
		<div class="row">
			<button class="btn small" onclick={() => go(-1)} aria-label="Предишен имот">‹</button>
			<select class="inp" value={current.units[0].id} onchange={(e) => (picked = e.currentTarget.value)} aria-label="Имот">
				{#each list as x (x.units[0].id)}<option value={x.units[0].id}>{x.units.map((u) => unitLabel(book, u)).join(', ')} ({formatEur(x.closing, { sign: true })})</option>{/each}
			</select>
			<button class="btn small" onclick={() => go(1)} aria-label="Следващ имот">›</button>
			<button class="btn primary" onclick={share}>Сподели като текст</button>
			<button class="btn" onclick={() => one && printNode(one)}>Печат или PDF</button>
			<button class="btn" onclick={printAll}>Печат на всички ({list.length})</button>
		</div>
		{#if msg}<p class="notice" role="status">{msg}</p>{/if}
		<div bind:this={one}><Statement {book} {month} {report} s={current} /></div>
		<p class="muted small">Имотите на един собственик са на едно извлечение. Без имена, за да може да се пусне в пощенската кутия.</p>
		{#if printing}<div hidden><div bind:this={all}>{#each list as x (x.units[0].id)}<Statement {book} {month} {report} s={x} />{/each}</div></div>{/if}
	{/if}
</div>
