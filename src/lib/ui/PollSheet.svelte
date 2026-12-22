<script lang="ts">
	import { formatEur } from '../core/money.ts';
	import { CHOICES, pollState, tally, voters } from '../core/polls.ts';
	import type { Book, Poll } from '../core/types.ts';
	import { t } from '../texts/index.ts';
	import { dateBg, todayIso, unitLabel } from './labels.ts';

	/** Протокол от допитване за печат (RG-75): по имоти, без имена. */
	let { book, poll }: { book: Book; poll: Poll } = $props();
	const n = t.news;
	const r = $derived(tally(book, poll));
	const num = (v: number) => v.toLocaleString('bg-BG', { maximumFractionDigits: 3 });
	const open = $derived(pollState(poll, todayIso()) === 'open');
	const ruling = $derived(book.rulings.find((x) => x.pollId === poll.id));
</script>

<article>
	<p class="house"><strong>{book.settings.name}</strong>{book.settings.address ? `, ${book.settings.address}` : ''}</p>
	<h1>{n.sheetTitle}</h1>
	<h2>{poll.title}</h2>
	{#if poll.text}<p class="txt">{poll.text}</p>{/if}
	{#if poll.amount}<p>{n.sheetCost(formatEur(poll.amount))}</p>{/if}
	<p>{(open ? n.sheetOpen : n.sheetFor)(dateBg(poll.date), dateBg(poll.stopped?.at ?? poll.until))}{poll.stopped ? ` (${n.state.stopped.toLowerCase()}: ${poll.stopped.reason})` : ''} {n.voted(r.voted, r.total)}.</p>
	<table>
		<tbody>
			{#each CHOICES as c (c)}<tr><td>{n.choice[c]}</td><td class="r">{r.count[c]}</td>{#if r.ideal}<td class="r">{num(r.ideal[c])} %</td>{/if}</tr>{/each}
		</tbody>
	</table>
	<p>{open ? n.sheetInterim : n.outcome[r.outcome]}{#if ruling}{' '}{t.news.shareRuling(ruling.no, ruling.title)}.{/if}</p>
	<table class="by">
		<thead><tr><th>{n.sheetUnit}</th>{#if r.ideal}<th class="r">%</th>{/if}<th>{n.sheetVote}</th><th>{n.date}</th><th>{n.sheetWay}</th></tr></thead>
		<tbody>
			{#each voters(book, poll) as u (u.id)}
				<tr><td>{unitLabel(book, u)}</td>{#if r.ideal}<td class="r">{num(u.idealPart!)}</td>{/if}<td>{r.byUnit.has(u.id) ? n.choice[r.byUnit.get(u.id)!.choice] : n.noVote}</td><td>{r.byUnit.has(u.id) ? dateBg(r.byUnit.get(u.id)!.date) : ''}</td><td>{r.byUnit.has(u.id) ? n.way[r.byUnit.get(u.id)!.paper ? 'paper' : 'app'] : ''}</td></tr>
			{/each}
		</tbody>
	</table>
	<p class="note">{n.notAssembly}</p>
	<p class="sign">{n.sheetSign}: <span></span></p>
</article>

<style>
	article {
		font-size: 10.5pt;
		line-height: 1.4;
		color: #000;
	}
	h1 {
		margin: 4mm 0 1mm;
		font-size: 16pt;
	}
	h2 {
		margin: 0 0 3mm;
		font-size: 13pt;
	}
	p {
		margin: 0 0 3mm;
	}
	.txt {
		white-space: pre-wrap;
	}
	table {
		margin: 0 0 4mm;
		border-collapse: collapse;
	}
	.by {
		width: 100%;
		font-size: 9.5pt;
	}
	td,
	th {
		padding: 1mm 4mm 1mm 0;
		border-bottom: 1px solid #ccc;
		text-align: left;
	}
	.r {
		text-align: right;
		font-variant-numeric: tabular-nums;
	}
	tr {
		break-inside: avoid;
	}
	.note {
		font-size: 9pt;
	}
	.sign {
		display: flex;
		gap: 3mm;
		width: 80mm;
		margin: 12mm 0 0 auto;
	}
	.sign span {
		flex: 1;
		border-bottom: 1px solid #000;
	}
</style>
