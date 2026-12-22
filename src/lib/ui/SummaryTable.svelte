<script lang="ts">
	import { dateBg, todayIso } from './labels.ts';
	import type { SummaryTable, SumRow } from '../core/table.ts';
	import type { Book } from '../core/types.ts';
	import { plainEur, shortMonth, toCsv } from './grid.ts';

	interface Props {
		book: Book;
		t: SummaryTable;
	}
	let { book, t }: Props = $props();
	let node = $state<HTMLElement>();
	export const element = () => node;

	interface Line {
		row: SumRow;
		cls?: 'cash' | 'total' | 'sub';
		minus?: boolean;
	}
	const used = (r: SumRow) => r.values.some((v) => v !== 0);
	const lines = $derived<Array<Line | string>>([
		{ row: t.start, cls: 'cash' },
		'Приходи',
		...t.income.map((row) => ({ row })),
		{ row: t.incomeTotal, cls: 'total' },
		'Разходи',
		...t.expenses.map((row) => ({ row })),
		{ row: t.expenseTotal, cls: 'total' },
		...(used(t.notPaid) ? [{ row: t.notPaid }] : []),
		...(used(t.earlier) ? [{ row: t.earlier, minus: true }] : []),
		{ row: t.end, cls: 'cash' },
		...(t.fund ? [{ row: t.fund, cls: 'sub' as const }] : [])
	]);
	export function csv(): string {
		return toCsv(
			[{ label: `${t.year} г., в евро` }, ...t.months.map((m) => ({ label: shortMonth(m), kind: 'eur' as const })), { label: 'За годината', kind: 'eur' }],
			lines.map((l) => (typeof l === 'string' ? [l, ...t.months.map(() => null), null] : [l.row.label, ...l.row.values.map((v) => (l.minus ? -v : v)), l.minus ? -l.row.total : l.row.total]))
		);
	}
	const val = (v: number, l: Line) => plainEur(l.minus ? -v : v);
</script>

<div class="sheet" bind:this={node}>
	<div class="head">
		<h2>Приходи и разходи за {t.year} г.</h2>
		<p>{book.settings.name}{book.settings.address ? `, ${book.settings.address}` : ''}, към {dateBg(todayIso())} Сумите са в евро.</p>
	</div>
	<div class="tbl-wrap">
		<table class="wide">
			<thead><tr><th></th>{#each t.months as m (m)}<th class="r">{shortMonth(m)}</th>{/each}<th class="r all">За годината</th></tr></thead>
			<tbody>
				{#each lines as l, i (i)}
					{#if typeof l === 'string'}
						<tr class="sec"><th colspan={t.months.length + 2}>{l}</th></tr>
					{:else}
						<tr class={[l.cls]}>
							<th scope="row">{l.row.label}</th>
							{#each l.row.values as v, j (j)}<td class={['r', v < 0 && 'due']}>{val(v, l)}</td>{/each}
							<td class={['r', 'all', l.row.total < 0 && 'due']}>{val(l.row.total, l)}</td>
						</tr>
					{/if}
				{/each}
			</tbody>
		</table>
	</div>
	<div class="sign"><span>Съставил:</span><span>Проверил (контрольор):</span></div>
</div>

<style>
	h2 {
		margin: 0;
		font-size: 1.125rem;
	}
	.head p {
		margin: 4px 0 12px;
		font-size: 0.8125rem;
		color: var(--muted);
	}
	.cash th,
	.cash td {
		background: var(--tone-tint);
		font-weight: 700;
	}
	.total th,
	.total td {
		font-weight: 700;
		border-top: 1px solid var(--ink);
	}
	.sec th {
		padding-top: 14px;
		color: var(--primary);
		font-weight: 700;
	}
	.sub th,
	.sub td {
		color: var(--muted);
	}
	.sign {
		display: none;
	}
	@media print {
		.sign {
			display: flex;
			gap: 60px;
			margin-top: 40px;
		}
		.sign span {
			flex: 1;
			padding-bottom: 18px;
			border-bottom: 1px solid #000;
		}
	}
</style>
