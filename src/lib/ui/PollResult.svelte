<script lang="ts">
	import { CHOICES } from '../core/polls.ts';
	import type { Choice } from '../core/types.ts';
	import { t } from '../texts/index.ts';

	/** Лента с резултата: знак, дума и брой, за да се чете и без цвят. */
	let { count, ideal, total }: { count: Record<Choice, number>; ideal?: Record<Choice, number>; total: number } = $props();
	const pct = (n: number) => (total ? (n / total) * 100 : 0);
	const num = (n: number) => n.toLocaleString('bg-BG', { maximumFractionDigits: 2 });
</script>

<ul>
	{#each CHOICES as c (c)}
		<li class={c}><span class="lab">{t.news.sign[c]} {t.news.choice[c]}</span><span class="track" aria-hidden="true"><span style:width="{pct(count[c])}%"></span></span><strong class="num">{count[c]}</strong></li>
	{/each}
</ul>
{#if ideal}<p class="muted small">{t.news.ideal(num(ideal.yes), num(ideal.no), num(ideal.abstain))}</p>{/if}

<style>
	ul {
		display: grid;
		gap: 6px;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	li {
		display: grid;
		grid-template-columns: 8.2em 1fr 2em;
		align-items: center;
		gap: 10px;
		font-size: 0.875rem;
	}
	.track {
		height: 10px;
		border-radius: 5px;
		background: var(--off);
		overflow: hidden;
	}
	.track span {
		display: block;
		height: 100%;
	}
	.yes .track span {
		background: var(--paid-ink);
	}
	.no .track span {
		background: var(--due);
	}
	.abstain .track span {
		background: #93a1a8;
	}
	strong {
		text-align: right;
	}
	p {
		margin: 6px 0 0;
	}
</style>
