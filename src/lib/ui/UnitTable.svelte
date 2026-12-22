<script lang="ts">
	import { hasFund, type Status } from '../core/ledger.ts';
	import { unitTable, type UnitYear } from '../core/table.ts';
	import type { Book } from '../core/types.ts';
	import { compareCells, plainEur, shortMonth, toCsv, type Cell } from './grid.ts';
	import { dateBg, STATUS_SIGN, STATUS_TEXT, todayIso, unitLabel } from './labels.ts';

	interface Props {
		book: Book;
		year: number;
		filter?: 'all' | Status;
		/** Показва само този вход. */
		entrance?: string;
		href?: (unitId: string) => string;
		onselect?: (unitId: string) => void;
		selected?: string | null;
	}
	let { book, year, filter = 'all', entrance = 'all', href, onselect, selected = null }: Props = $props();
	let node = $state<HTMLElement>();
	export const element = () => node;

	const t = $derived(unitTable(book, year));
	const units = $derived(new Map(book.units.map((u) => [u.id, u])));
	const label = (id: string) => unitLabel(book, units.get(id)!);
	const all = $derived(filter === 'all' && entrance === 'all');
	const moved = $derived(t.rows.some((r) => r.moved));

	const COLS = {
		unit: (r: UnitYear): Cell => label(r.unitId),
		opening: (r: UnitYear): Cell => r.opening,
		charged: (r: UnitYear): Cell => r.charged,
		paid: (r: UnitYear): Cell => r.paid,
		closing: (r: UnitYear): Cell => r.closing
	};
	let by = $state<{ col: keyof typeof COLS; dir: 1 | -1 } | null>(null);
	function order(col: keyof typeof COLS) {
		by = { col, dir: by?.col === col && by.dir === 1 ? -1 : 1 };
	}
	const arrow = (col: keyof typeof COLS) => (by?.col === col ? (by.dir === 1 ? ' ↑' : ' ↓') : '');
	const rows = $derived.by(() => {
		const list = t.rows.filter((r) => (filter === 'all' || r.status === filter) && (entrance === 'all' || units.get(r.unitId)?.entranceId === entrance));
		const s = by;
		return s ? list.sort((a, b) => compareCells(COLS[s.col](a), COLS[s.col](b), s.dir)) : list;
	});
	const sum = (f: (r: UnitYear) => number) => rows.reduce((s, r) => s + f(r), 0);
	const cashTotal = $derived(t.cash.reduce((a, b) => a + b, 0));

	export function csv(): string {
		const eur = (label: string) => ({ label, kind: 'eur' as const });
		return toCsv(
			[{ label: `Имот, ${year} г.` }, eur('Отпреди'), ...t.months.map((m) => eur(shortMonth(m))), eur('Дял общо'), eur('Платено'), ...(moved ? [eur('На бивш собственик')] : []), eur('Остава'), { label: 'Състояние' }],
			rows.map((r) => [label(r.unitId), r.opening, ...r.values, r.charged, r.paid, ...(moved ? [r.moved] : []), r.closing, STATUS_TEXT[r.status]])
		);
	}
</script>

{#snippet head(col: keyof typeof COLS, text: string, cls = 'r')}
	<th class={cls} aria-sort={by?.col === col ? (by.dir === 1 ? 'ascending' : 'descending') : undefined}><button class="sort" onclick={() => order(col)}>{text}<span aria-hidden="true">{arrow(col)}</span></button><span class="paper" aria-hidden="true">{text}</span></th>
{/snippet}

<div class="sheet" bind:this={node}>
	<div class="head">
		<h2>Имотите през {year} г.</h2>
		<p>{book.settings.name}, към {dateBg(todayIso())} Сумите са в евро. По месеци е делът от сметките{hasFund(book) ? ' и фонда' : ''}.</p>
	</div>
	<div class="tbl-wrap">
		<table class="wide">
			<thead>
				<tr>
					{@render head('unit', 'Имот', '')}
					{@render head('opening', 'Отпреди')}
					{#each t.months as m (m)}<th class="r">{shortMonth(m)}</th>{/each}
					{@render head('charged', 'Дял общо')}
					{@render head('paid', 'Платено')}
					{#if moved}<th class="r">На бивш собств.</th>{/if}
					{@render head('closing', 'Остава')}
				</tr>
			</thead>
			<tbody>
				{#each rows as r (r.unitId)}
					<tr class={[selected === r.unitId && 'sel']}>
						<th scope="row">
							{#if href}<a href={href(r.unitId)}>{label(r.unitId)}</a>{:else if onselect}<button class="link" onclick={() => onselect(r.unitId)}>{label(r.unitId)}</button>{:else}{label(r.unitId)}{/if}
							<span class={['st', r.status]} title={STATUS_TEXT[r.status]} aria-label={STATUS_TEXT[r.status]}>{STATUS_SIGN[r.status]}</span>
						</th>
						<td class={['r', r.opening < 0 && 'due']}>{plainEur(r.opening)}</td>
						{#each r.values as v, i (i)}<td class="r">{plainEur(v)}</td>{/each}
						<td class="r">{plainEur(r.charged)}</td>
						<td class="r">{plainEur(r.paid)}</td>
						{#if moved}<td class="r">{plainEur(r.moved)}</td>{/if}
						<td class={['r', 'all', r.closing < 0 && 'due']}>{plainEur(r.closing)}</td>
					</tr>
				{/each}
			</tbody>
			<tfoot>
				<tr class="total">
					<th scope="row">Общо{all ? '' : ` (${rows.length})`}</th>
					<td class="r">{plainEur(sum((r) => r.opening))}</td>
					{#each t.months as m, i (m)}<td class="r">{plainEur(sum((r) => r.values[i]))}</td>{/each}
					<td class="r">{plainEur(sum((r) => r.charged))}</td>
					<td class="r">{plainEur(sum((r) => r.paid))}</td>
					{#if moved}<td class="r">{plainEur(sum((r) => r.moved))}</td>{/if}
					<td class="r all">{plainEur(sum((r) => r.closing))}</td>
				</tr>
				{#if all && cashTotal}
					<tr class="sub">
						<th scope="row">Поето от касата</th>
						<td></td>
						{#each t.cash as v, i (i)}<td class="r">{plainEur(v)}</td>{/each}
						<td class="r">{plainEur(cashTotal)}</td>
						<td></td>
						{#if moved}<td></td>{/if}
						<td class="all"></td>
					</tr>
				{/if}
			</tfoot>
		</table>
	</div>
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
	@media print {
		.sort {
			display: none;
		}
		th a {
			color: inherit;
			text-decoration: none;
		}
	}
	.sort,
	.link {
		padding: 0;
		border: 0;
		background: none;
		color: inherit;
		font-weight: inherit;
		cursor: pointer;
	}
	.link,
	th a {
		color: var(--primary);
		font-weight: 700;
	}
	.link {
		text-decoration: underline;
	}
	.st {
		margin-left: 4px;
		font-weight: 700;
	}
	.st.paid {
		color: var(--paid-ink);
	}
	.st.owes {
		color: var(--due);
	}
	.st.exempt {
		color: var(--muted);
	}
	.sel th,
	.sel td {
		background: var(--tone-tint);
	}
	.total th,
	.total td {
		font-weight: 700;
		border-top: 1px solid var(--ink);
	}
	.sub th,
	.sub td {
		color: var(--muted);
	}
</style>
