<script lang="ts">
	import { formatEur } from '../core/money.ts';
	import { monthLabel } from '../core/months.ts';

	let { byMonth, title = 'Сметки на входа по месеци' }: { byMonth: Map<string, number>; title?: string } = $props();
	const rows = $derived([...byMonth].slice(-12));
	const max = $derived(Math.max(1, ...rows.map(([, v]) => v)));
</script>

<h2>{title}</h2>
{#if rows.length}
	<ul class="bars">
		{#each rows as [m, v] (m)}
			<li>
				<span class="muted">{monthLabel(m)}</span>
				<span class="bar"><span style="width: {(v / max) * 100}%"></span></span>
				<span class="num r">{formatEur(v)}</span>
			</li>
		{/each}
	</ul>
{:else}
	<p class="muted">Още няма въведени сметки.</p>
{/if}

<style>
	h2 {
		margin: 0 0 14px;
		font-size: 1.125rem;
	}
	.bars {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		grid-template-columns: auto 1fr auto;
		gap: 10px 12px;
	}
	li {
		display: grid;
		grid-column: 1 / -1;
		grid-template-columns: subgrid;
		align-items: center;
		white-space: nowrap;
		font-size: 0.875rem;
	}
	.bar {
		height: 11px;
		border-radius: 999px;
		background: var(--tone-tint);
		overflow: hidden;
	}
	.bar span {
		display: block;
		height: 100%;
		background: var(--tone-line);
		border-radius: 999px;
	}
	.r {
		text-align: right;
		font-weight: 600;
	}
</style>
