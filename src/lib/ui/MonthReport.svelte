<script lang="ts">
	import { formatEur } from '../core/money.ts';
	import { addMonths, lastDayOf, monthLabel } from '../core/months.ts';
	import type { MonthReport } from '../core/report.ts';
	import type { Book } from '../core/types.ts';
	import { dateBg } from './labels.ts';

	interface Props {
		book: Book;
		report: MonthReport;
		/** Покажи и редовете без суми, както са в образеца. */
		full: boolean;
	}
	let { book, report: r, full }: Props = $props();
	let node = $state<HTMLElement>();
	export const element = () => node;
	const zero = (c: number) => (c ? formatEur(c) : '—');
	const first = $derived(`${r.month}-01`);
	const before = $derived(lastDayOf(addMonths(r.month, -1)));
</script>

<article bind:this={node} class="rep">
	<p class="form">По образеца към чл. 23, ал. 1, т. 3а от ЗУЕС</p>
	<h2>Ежемесечен отчет за приходите и разходите на етажна собственост</h2>
	<p class="where"><strong>{book.settings.name}</strong>{book.settings.address ? `, ${book.settings.address}` : ''}</p>
	<p class="where">за <strong>{monthLabel(r.month)}</strong></p>

	<table>
		<thead><tr><th>Приходи</th><th class="r">Стойност</th></tr></thead>
		<tbody>
			{#each r.income as x (x.no)}
				{#if full || x.amount || x.no === 'I' || x.no === 'II'}
					<tr class="main"><td>{x.no}. {x.label}</td><td class="r">{zero(x.amount)}</td></tr>
					{#each x.lines as l, i (i)}{#if x.lines.length > 1 || l.text !== 'Вноски от имотите'}<tr class="line"><td>{l.text}</td><td class="r">{formatEur(l.amount)}</td></tr>{/if}{/each}
					{#if x.note === 'fundIncluded'}<tr class="line"><td>Включени са във вноските по т. I. За месеца за фонда се отделят {formatEur(r.setAside)}.</td><td></td></tr>{/if}
				{/if}
			{/each}
			<tr class="total"><td>Общо приходи</td><td class="r">{formatEur(r.incomeTotal)}</td></tr>
		</tbody>
	</table>

	<table>
		<thead><tr><th>Разходи</th><th class="r">Стойност</th></tr></thead>
		<tbody>
			{#each r.expenses as s (s.no)}
				{#if full || s.amount}
					<tr class="main"><td>{s.no}. {s.label}</td><td class="r">{zero(s.amount)}</td></tr>
					{#each s.rows as x (x.label)}
						{#if x.no && (full || x.amount)}<tr class="sub"><td>{x.no}. {x.label}</td><td class="r">{zero(x.amount)}</td></tr>{/if}
						{#each x.lines as l, i (i)}<tr class="line"><td>{l.text}</td><td class="r">{formatEur(l.amount)}</td></tr>{/each}
					{/each}
				{/if}
			{/each}
			<tr class="total"><td>Общо разходи</td><td class="r">{formatEur(r.expenseTotal)}</td></tr>
		</tbody>
	</table>

	<table class="cash">
		<thead><tr><th>Каса (за сведение)</th><th class="r"></th></tr></thead>
		<tbody>
			<tr><td>В касата към {dateBg(before)}</td><td class="r">{formatEur(r.cash.start)}</td></tr>
			<tr><td>+ Приходи</td><td class="r">{formatEur(r.incomeTotal)}</td></tr>
			<tr><td>− Разходи</td><td class="r">{formatEur(r.expenseTotal)}</td></tr>
			{#if r.cash.notPaid}<tr><td>+ Сметки за месеца, които не са платени през него</td><td class="r">{formatEur(r.cash.notPaid)}</td></tr>{/if}
			{#if r.cash.earlier}<tr><td>− Платени през месеца сметки за други месеци</td><td class="r">{formatEur(r.cash.earlier)}</td></tr>{/if}
			<tr class="total"><td>В касата към {dateBg(lastDayOf(r.month))}</td><td class="r">{formatEur(r.cash.end)}</td></tr>
			{#if r.fund}<tr><td>От тях във фонд „Ремонт“ (към {dateBg(first)}: {formatEur(r.fund.start)})</td><td class="r">{formatEur(r.fund.end)}</td></tr>{/if}
		</tbody>
	</table>

	<p class="sign">Съставител: <span></span></p>
</article>

<style>
	.rep {
		width: 100%;
		max-width: 760px;
		padding: 28px;
		border: 1px solid var(--line);
		border-radius: var(--radius-md);
		background: #fff;
		color: var(--ink);
		font-size: 0.875rem;
	}
	.form {
		margin: 0 0 14px;
		font-size: 0.75rem;
		text-align: right;
		color: var(--muted);
	}
	h2 {
		margin: 0 auto 8px;
		max-width: 26em;
		font-size: 1.1875rem;
		line-height: 1.25;
		text-align: center;
		text-wrap: balance;
	}
	.where {
		margin: 2px 0;
		text-align: center;
	}
	table {
		width: 100%;
		margin-top: 18px;
		border-collapse: collapse;
	}
	th {
		text-align: left;
		font-size: 0.8125rem;
		color: var(--primary);
		border-bottom: 2px solid var(--primary);
	}
	th,
	td {
		padding: 5px 0;
		vertical-align: top;
	}
	td {
		border-top: 1px solid var(--line);
	}
	tr {
		break-inside: avoid;
	}
	.r {
		padding-left: 14px;
		text-align: right;
		white-space: nowrap;
		font-variant-numeric: tabular-nums;
	}
	.main td {
		font-weight: 600;
	}
	.sub td:first-child {
		padding-left: 16px;
	}
	.line td {
		border-top: 0;
		padding-top: 0;
		font-size: 0.8125rem;
		color: var(--muted);
	}
	.line td:first-child {
		padding-left: 32px;
	}
	.total td {
		font-weight: 700;
		border-top: 2px solid var(--ink);
	}
	.cash {
		break-inside: avoid;
	}
	.sign {
		display: flex;
		gap: 8px;
		width: min(300px, 100%);
		margin: 34px 0 0 auto;
	}
	.sign span {
		flex: 1;
		border-bottom: 1px solid var(--muted);
	}
	@media (max-width: 520px) {
		.rep {
			padding: 16px;
		}
	}
	@media print {
		.rep {
			max-width: none;
			padding: 0;
			border: 0;
			font-size: 11pt;
		}
	}
</style>
