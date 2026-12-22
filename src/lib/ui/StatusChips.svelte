<script lang="ts">
	import type { Status } from '../core/ledger.ts';

	interface Props {
		s: { owingCount: number; paidCount: number; exemptCount: number };
		total: number;
		filter: 'all' | Status;
	}
	let { s, total, filter = $bindable('all') }: Props = $props();

	const chips = $derived([
		{ id: 'all' as const, label: 'Всички', n: total },
		{ id: 'owes' as const, label: 'Дължат', n: s.owingCount },
		{ id: 'paid' as const, label: 'Платени', n: s.paidCount },
		{ id: 'exempt' as const, label: 'Освободени', n: s.exemptCount }
	]);
</script>

<div class="chips" role="group" aria-label="Покажи">
	{#each chips as c (c.id)}
		{#if c.id === 'all' || c.n}
			<button class={['chip', filter === c.id && 'on']} aria-pressed={filter === c.id} onclick={() => (filter = c.id)}>
				{c.label} <span class="num">{c.n}</span>
			</button>
		{/if}
	{/each}
</div>

<style>
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}
	.chip {
		border: 1px solid var(--line);
		background: #fff;
		border-radius: 999px;
		padding: 6px 12px;
		font-size: 0.875rem;
		cursor: pointer;
	}
	.chip.on {
		background: var(--ink);
		border-color: var(--ink);
		color: #fff;
	}
</style>
