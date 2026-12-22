<script lang="ts">
	import { resolve } from '$app/paths';
	import { formatEur } from '../core/money.ts';
	import { CHOICES, voters } from '../core/polls.ts';
	import type { Book, Poll } from '../core/types.ts';
	import { SERVER } from '../store/remote.ts';
	import { t } from '../texts/index.ts';
	import { dateBg, unitLabel } from './labels.ts';
	import Qr from './Qr.svelte';

	/** За печат (RG-89): лист за таблото и отделно лист за събиране на гласове по вратите. */
	let { book, poll }: { book: Book; poll: Poll } = $props();
	const n = t.news;
</script>

<article>
	<section class="board">
		<p class="house">{book.settings.name}</p>
		<p class="kind">{n.boardTitle}</p>
		<h1>{poll.title}</h1>
		{#if poll.text}<p class="txt">{poll.text}</p>{/if}
		{#if poll.amount}<p class="txt"><strong>{n.sheetCost(formatEur(poll.amount))}</strong></p>{/if}
		<p class="until">{n.boardUntil(dateBg(poll.until))}</p>
		{#if SERVER}<div class="qr"><Qr text="{location.origin}{resolve('/home')}?t=news" label={n.boardQr} size={190} /><p>{n.boardQr}</p></div>{/if}
		<p class="how">{n.boardNoPhone}</p>
		<p class="small">{n.notAssembly}</p>
	</section>
	<section class="list">
		<p class="small">{book.settings.name}</p>
		<h2>{n.listTitle}</h2>
		<p><strong>{poll.title}</strong>{poll.amount ? ` ${n.sheetCost(formatEur(poll.amount))}` : ''} {n.boardUntil(dateBg(poll.until))}</p>
		<p class="small">{n.listLead}</p>
		<table>
			<thead><tr><th>{n.sheetUnit}</th>{#each CHOICES as c (c)}<th class="c">{n.choice[c]}</th>{/each}<th>{n.date}</th><th class="s">{n.listSign}</th></tr></thead>
			<tbody>{#each voters(book, poll) as u (u.id)}<tr><td>{unitLabel(book, u)}</td>{#each CHOICES as c (c)}<td class="c"><span class="box"></span></td>{/each}<td></td><td></td></tr>{/each}</tbody>
		</table>
		<p class="small">{n.notAssembly}</p>
	</section>
</article>

<style>
	article {
		color: #000;
	}
	.board {
		break-after: page;
		text-align: center;
	}
	.house {
		margin: 6mm 0 10mm;
		font-size: 14pt;
	}
	.kind {
		margin: 0 0 4mm;
		font-size: 16pt;
	}
	h1 {
		margin: 0 0 8mm;
		font-size: 32pt;
		line-height: 1.15;
	}
	.txt {
		margin: 0 0 6mm;
		font-size: 16pt;
		white-space: pre-wrap;
	}
	.until {
		display: inline-block;
		margin: 2mm 0 8mm;
		padding: 3mm 8mm;
		border: 2px solid #000;
		border-radius: 4mm;
		font-size: 20pt;
		font-weight: 700;
	}
	.qr {
		display: grid;
		justify-items: center;
		gap: 3mm;
		margin: 0 auto 6mm;
		max-width: 120mm;
		font-size: 12pt;
	}
	.how {
		margin: 0 0 10mm;
		font-size: 14pt;
	}
	.small {
		font-size: 9.5pt;
	}
	.list {
		font-size: 10.5pt;
	}
	h2 {
		margin: 0 0 3mm;
		font-size: 15pt;
	}
	.list p {
		margin: 0 0 3mm;
	}
	table {
		width: 100%;
		border-collapse: collapse;
		margin-bottom: 4mm;
	}
	th,
	td {
		padding: 1.8mm 2mm;
		border: 1px solid #999;
		text-align: left;
	}
	tr {
		break-inside: avoid;
	}
	.c {
		width: 20mm;
		text-align: center;
	}
	.s {
		width: 45mm;
	}
	.box {
		display: inline-block;
		width: 4.5mm;
		height: 4.5mm;
		border: 1.2px solid #000;
	}
</style>
