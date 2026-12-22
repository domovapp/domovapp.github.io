<script lang="ts">
	import { resolve } from '$app/paths';
	import { summarize, type Status } from '#lib/core/ledger.ts';
	import { formatEur } from '#lib/core/money.ts';
	import { demoBook as book } from '#lib/sample/demo.ts';
	import AccountPanel from '#lib/ui/AccountPanel.svelte';
	import Brand from '#lib/ui/Brand.svelte';
	import Facade from '#lib/ui/Facade.svelte';
	import { holdersOf } from '#lib/core/ops.ts';
	import MonthBars from '#lib/ui/MonthBars.svelte';
	import StatusChips from '#lib/ui/StatusChips.svelte';
	import SummaryTable from '#lib/ui/SummaryTable.svelte';
	import ThemePicker from '#lib/ui/ThemePicker.svelte';
	import { showTheme } from '#lib/ui/theme.ts';
	import { t } from '#lib/texts/index.ts';
	import type { Theme } from '#lib/core/types.ts';
	import UnitTable from '#lib/ui/UnitTable.svelte';
	import { summaryTable, tableYears } from '#lib/core/table.ts';

	const s = summarize(book);
	const year = tableYears(book)[0];
	let table = $state(false);
	let theme = $state<Theme>('aqua');
	$effect(() => showTheme(theme));
	$effect(() => () => showTheme());
	let filter = $state<'all' | Status>('all');
	let selected = $state(book.units.find((u) => s.accounts.get(u.id)?.status === 'owes')?.id ?? book.units[0].id);
</script>

<svelte:head><title>Демо — Domovapp</title></svelte:head>

<div class="wrap stack">
	<header class="spread">
		<Brand sub={book.settings.name} />
		<div class="row"><span class="badge">Демо с измислени данни</span><a class="btn primary" href={resolve('/new')}>Започни своя вход</a></div>
	</header>

	<div class={['grid', table && 'one']}>
		<section class="card stack">
			<div class="spread">
				<div class="row"><h1 class="title">Входът</h1><span class="row" role="group" aria-label="Изглед"><button class={['btn', 'small', !table && 'primary']} aria-pressed={!table} onclick={() => (table = false)}>Фасада</button><button class={['btn', 'small', table && 'primary']} aria-pressed={table} onclick={() => (table = true)}>Таблица</button></span></div>
				<StatusChips {s} total={book.units.length} bind:filter />
			</div>
			{#if table}<UnitTable {book} {year} {filter} {selected} onselect={(id) => (selected = id)} />{:else}<Facade {book} accounts={s.accounts} {filter} {selected} onselect={(id) => (selected = id)} />{/if}
		</section>
		{#if table}<section class="card"><SummaryTable {book} t={summaryTable(book, year)} /></section>{/if}
		<div class="stack">
			<div class="two">
				<section class="card cash">
					<p class="label">В касата</p>
					<p class="big num">{formatEur(s.cash)}</p>
					<p class="hint">{#each holdersOf(book.settings) as h, i (h.id)}{i ? ' · ' : ''}{h.name}: {formatEur(s.cashByHolder.get(h.id) ?? 0)}{/each}</p>
					<p class="hint">Във фонд „Ремонт“: {formatEur(s.fund.inHand)}{s.fund.missing ? ` · дължат се още ${formatEur(s.fund.missing)}` : ''}</p>
				</section>
				<section class="card">
					<p class="label muted">Дължат</p>
					<p class="big num">{s.owingCount} <span class="muted of">имота</span></p>
					<p class="due num">общо {formatEur(s.owingTotal)}</p>
				</section>
			</div>
			<section class="card"><AccountPanel {book} account={s.accounts.get(selected)!} charges={s.charges} unitId={selected} /></section>
		</div>
	</div>
	<section class="card"><MonthBars byMonth={s.byMonth} /></section>
	<section class="card stack">
		<h2>{t.look.title}</h2>
		<ThemePicker bind:value={theme} />
	</section>
</div>

<style>
	.grid {
		display: grid;
		grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr);
		gap: 16px;
		align-items: start;
	}
	.grid.one {
		grid-template-columns: minmax(0, 1fr);
	}
	h2 {
		margin: 0;
		font-size: 1.125rem;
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
	.label {
		margin: 0 0 6px;
		font-size: 0.875rem;
	}
	.cash .label,
	.cash .hint {
		color: var(--on-primary);
	}
	.big {
		margin: 0;
		font-size: 2rem;
		font-weight: 700;
		letter-spacing: -1px;
	}
	.of {
		font-size: 1.0625rem;
		font-weight: 500;
	}
	.hint,
	.due {
		margin: 6px 0 0;
		font-size: 0.875rem;
	}
	.due {
		font-weight: 600;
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
