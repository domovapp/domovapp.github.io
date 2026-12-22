<script lang="ts">
	import type { Snippet } from 'svelte';
	import { cellText, compareCells, toCsv, type Cell, type Grid, type Row } from './grid.ts';

	interface Props {
		grid: Grid;
		/** Колоната, по която е подредена в началото; отрицателна — отгоре надолу. */
		sort?: { col: number; dir: 1 | -1 };
		/** Последна колона с бутони. */
		action?: Snippet<[Row]>;
		/** Цял ред под реда — за формата за поправка. */
		below?: Snippet<[Row]>;
		empty?: string;
	}
	let { grid, sort = { col: 0, dir: 1 }, action, below, empty = 'Няма записи.' }: Props = $props();

	let q = $state('');
	let limit = $state(200);
	// svelte-ignore state_referenced_locally
	let by = $state(sort);
	const text = (r: Row) => r.cells.map((v, i) => cellText(v, grid.cols[i].kind)).join(' ').toLowerCase();
	const rows = $derived.by(() => {
		const words = q.toLowerCase().split(/\s+/).filter(Boolean);
		return grid.rows.filter((r) => !words.length || words.every((w) => text(r).includes(w))).sort((a, b) => compareCells(a.cells[by.col], b.cells[by.col], by.dir));
	});
	const sums = $derived(grid.cols.map((c, i) => (c.sum ? rows.reduce((s, r) => s + (r.off ? 0 : ((r.cells[i] as number) ?? 0)), 0) : null)));
	const right = (i: number) => grid.cols[i].kind === 'eur' || grid.cols[i].kind === 'num';
	function order(i: number) {
		by = { col: i, dir: by.col === i ? (by.dir === 1 ? -1 : 1) : 1 };
	}
	/** Каквото се вижда сега — с филтъра и подредбата. */
	export function csv(): string {
		return toCsv(grid.cols, rows.map((r) => r.cells as Cell[]));
	}
</script>

<div class="spread">
	<input class="inp" type="search" placeholder="Търси във всички колони" bind:value={q} aria-label="Търсене в таблицата" />
	<span class="muted small">{rows.length === grid.rows.length ? rows.length : `${rows.length} от ${grid.rows.length}`} {rows.length === 1 ? 'запис' : 'записа'}</span>
</div>
{#if !rows.length}
	<p class="muted">{grid.rows.length ? 'Нищо не отговаря на търсенето.' : empty}</p>
{:else}
	<div class="tbl-wrap">
		<table class="tbl">
			<thead>
				<tr>
					{#each grid.cols as c, i (i)}
						<th class={[right(i) && 'r']} aria-sort={by.col === i ? (by.dir === 1 ? 'ascending' : 'descending') : undefined}>
							<button class="sort" onclick={() => order(i)}>{c.label}<span aria-hidden="true">{by.col === i ? (by.dir === 1 ? ' ↑' : ' ↓') : ''}</span></button>
						</th>
					{/each}
					{#if action}<th></th>{/if}
				</tr>
			</thead>
			<tbody>
				{#each rows.slice(0, limit) as r (r.id)}
					<tr class={[r.off && 'off']}>
						{#each r.cells as v, i (i)}
							<td class={[right(i) && 'r', (grid.cols[i].kind === 'date' || grid.cols[i].kind === 'month' || grid.cols[i].kind === 'time') && 'nowrap', grid.cols[i].long && 'long']}>
								{#if r.href && (grid.cols[i].label === 'Имот')}<a href={r.href}>{cellText(v, grid.cols[i].kind)}</a>{:else}{cellText(v, grid.cols[i].kind)}{/if}
							</td>
						{/each}
						{#if action}<td class="act">{@render action(r)}</td>{/if}
					</tr>
					{@render below?.(r)}
				{/each}
			</tbody>
			{#if sums.some((s) => s !== null)}
				<tfoot>
					<tr>
						{#each sums as s, i (i)}<td class={[right(i) && 'r']}>{s !== null ? cellText(s, grid.cols[i].kind) : i === 0 ? 'Общо' : ''}</td>{/each}
						{#if action}<td></td>{/if}
					</tr>
				</tfoot>
			{/if}
		</table>
	</div>
	{#if rows.length > limit}<div><button class="btn small" onclick={() => (limit += 500)}>Покажи още ({rows.length - limit})</button></div>{/if}
{/if}

<style>
	.sort {
		padding: 0;
		border: 0;
		background: none;
		color: inherit;
		font-weight: inherit;
		cursor: pointer;
		white-space: nowrap;
	}
	.nowrap {
		white-space: nowrap;
	}
	.long {
		min-width: 260px;
		overflow-wrap: anywhere;
		font-size: 0.75rem;
		color: var(--muted);
	}
	.act {
		text-align: right;
		text-decoration: none;
	}
	tfoot td {
		font-weight: 700;
		border-bottom: 0;
	}
	.inp {
		width: min(100%, 320px);
	}
</style>
