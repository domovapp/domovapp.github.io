<script lang="ts">
	import { gap } from '../core/handover.ts';
	import { formatEur } from '../core/money.ts';
	import type { Book, Handover } from '../core/types.ts';
	import { t } from '../texts/index.ts';
	import { dateBg } from './labels.ts';

	/** Приемо-предавателен протокол за печат (RG-99). */
	let { book, h, entries }: { book: Book; h: Handover; entries: number } = $props();
	const p = t.hand.paper;
	const house = $derived(`${book.settings.name}${book.settings.address ? `, ${book.settings.address}` : ''}`);
	const d = $derived(gap(h));
	const total = (k: 'book' | 'counted') => formatEur(h.money.reduce((s, m) => s + m[k], 0));
</script>

<article>
	<h1>{p.title}</h1>
	<p>{p.lead(dateBg(h.date), house)}</p>
	<p><strong>{p.from}:</strong> {h.from || '______________________________'}<br /><strong>{p.to}:</strong> {h.to || '______________________________'}</p>
	<h2>{p.money}</h2>
	<table>
		<thead><tr><th>{p.where}</th><th class="r">{p.byBook}</th><th class="r">{p.counted}</th></tr></thead>
		<tbody>{#each h.money as m (m.holder)}<tr><td>{m.name}</td><td class="r">{formatEur(m.book)}</td><td class="r">{formatEur(m.counted)}</td></tr>{/each}</tbody>
		{#if h.money.length > 1}<tfoot><tr><th>{p.total}</th><th class="r">{total('book')}</th><th class="r">{total('counted')}</th></tr></tfoot>{/if}
	</table>
	<p>{d === 0 ? p.even : d > 0 ? p.more(formatEur(d)) : p.less(formatEur(-d))}</p>
	<h2>{p.items}</h2>
	<ul><li>{p.book(entries)}</li>{#if book.docs.length}<li>{p.docs(book.docs.length)}</li>{/if}{#each h.items as x (x)}<li>{x}</li>{/each}</ul>
	{#if h.note}<p class="txt"><strong>{p.note}:</strong> {h.note}</p>{/if}
	<div class="signs">{#each p.signs as x (x)}<p>{x}: <span></span></p>{/each}</div>
</article>

<style>
	article {
		font-size: 11pt;
		line-height: 1.45;
		color: #000;
	}
	h1 {
		margin: 4mm 0 6mm;
		font-size: 18pt;
		text-align: center;
	}
	h2 {
		margin: 5mm 0 2mm;
		font-size: 12.5pt;
	}
	p {
		margin: 0 0 3mm;
	}
	.txt {
		white-space: pre-wrap;
	}
	table {
		width: 100%;
		margin-bottom: 3mm;
		border-collapse: collapse;
	}
	th,
	td {
		padding: 1.8mm 2mm;
		border: 1px solid #999;
		text-align: left;
	}
	.r {
		text-align: right;
		white-space: nowrap;
		font-variant-numeric: tabular-nums;
	}
	ul {
		margin: 0 0 3mm;
		padding-left: 6mm;
	}
	.signs {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 10mm 12mm;
		margin-top: 14mm;
		break-inside: avoid;
	}
	.signs p {
		display: flex;
		gap: 2mm;
		margin: 0;
	}
	.signs span {
		flex: 1;
		border-bottom: 1px solid #000;
	}
</style>
