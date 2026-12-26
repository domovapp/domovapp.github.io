<script lang="ts" module>
	export type Paper = 'invite' | 'posting' | 'list' | 'proxy' | 'late' | 'minutes' | 'notice';
</script>

<script lang="ts">
	import { barred, bigOwner, itemResult, lateBy, majority, pct, quorum, sharesOf, votable } from '../core/assembly.ts';
	import { hourLater } from '../core/days.ts';
	import { CHOICES } from '../core/polls.ts';
	import type { AgendaItem, Assembly, Attend, Book, Choice } from '../core/types.ts';
	import { t } from '../texts/index.ts';
	import { dateBg, low } from './labels.ts';
	import { docOf, heldWhen, neededDoc, pc, pc2, secondDay, unitById, when } from './meet.ts';

	/** Документите на общото събрание за печат (RG-95). В протокола и списъка има имена: за това са по закон. */
	let { book, a, doc }: { book: Book; a: Assembly; doc: Paper } = $props();
	const m = t.meet;
	const p = m.paper;
	const s = $derived(sharesOf(book, a));
	const q = $derived(quorum(book, a));
	const house = $derived(`${book.settings.name}${book.settings.address ? `, ${book.settings.address}` : ''}`);
	const part = (id: string) => (s?.parts[id] ? pc2(pct(s.parts[id], s.total)) : '');
	const startAt = $derived(a.start === 'hour' ? hourLater(a.at) : a.at);
	const name = (x: Attend) => (x.how === 'proxy' ? (x.name ?? unitById(book, x.byUnit ?? '')?.contact?.name ?? '') : (unitById(book, x.unitId)?.contact?.name ?? ''));
	const manner = (x: Attend) => `${p.manner[x.how]}${x.byUnit ? ` (${low(docOf(book, x.byUnit))})` : ''}`;
	const voting = $derived(book.units.filter((u) => s?.parts[u.id]));
	/** „Апартамент 1 (4,51 %), …“ — само гласовете от събранието или само с декларация. */
	const who = (i: AgendaItem, c: Choice, late = false) => {
		const from = (late ? i.late : i.votes) ?? {};
		const ids = book.units.filter((u) => from[u.id] === c).map((u) => u.id);
		return ids.length ? `${pc(pct(ids.reduce((n, id) => n + (s?.parts[id] ?? 0), 0), s?.total ?? 0))} %, ${ids.map((id) => low(docOf(book, id))).join(', ')}` : p.none;
	};
	const results = $derived(a.items.map((i) => ({ i, r: itemResult(book, a, i) })));
	const accepted = $derived(results.filter((x) => x.r?.passed).map((x) => x.i));
</script>

{#snippet sign(role: string)}<p class="sign">{role}: <span></span> <small>{p.sign}</small></p>{/snippet}
{#snippet agenda(drafts: boolean)}
	<ol class="agenda">{#each a.items as i (i.id)}<li>{i.title}{i.unitId ? ` (${low(docOf(book, i.unitId))})` : ''}{#if drafts && i.draft}<div class="draft">{p.draft}: {i.draft}</div>{/if}</li>{/each}</ol>
{/snippet}

<article class={doc}>
	{#if doc !== 'proxy' && doc !== 'late'}<p class="house">{p.house}: <strong>{house}</strong></p>{/if}
	{#if doc === 'invite'}
		<h1>{p.invite}</h1>
		<p>{p.inviteLead(p.law[a.by], p.callers[a.by])} {p.inviteWhat} {house}</p>
		<p class="when">{when(a)}<br /><span>{a.place}</span></p>
		<h2>{p.agenda}</h2>
		{@render agenda(true)}
		<div class="fine">
			<p>{s && bigOwner(book, s) ? p.quorumBig : p.quorum(hourLater(a.at), secondDay(a))}</p>
			<p>{p.proxyNote}</p>
			{#if a.remote}<p>{p.remote(dateBg(lateBy(a)))}</p>{/if}
			{#if a.email}<p>{p.email(a.email)}</p>{/if}
		</div>
		<p>{p.postedLine(a.posted ? dateBg(a.posted.date) : p.blankDate, a.posted?.at ?? p.blankTime)}</p>
		{@render sign(p.signedBy)}
	{:else if doc === 'posting'}
		<h1>{p.posting}</h1>
		<p>{p.postingText(a.posted ? dateBg(a.posted.date) : p.blankDate, a.posted?.at ?? p.blankTime, house, when(a))}</p>
		<p>{p.postingLaw}</p>
		{@render sign(p.made)}
		{@render sign(p.witness)}
	{:else if doc === 'list'}
		<h1>{p.list}</h1>
		<p>{p.listLead(when(a))}</p>
		<table>
			<thead><tr><th>{p.unit}</th><th class="r">{p.share}</th><th class="w">{p.person}</th><th class="w">{p.signature}</th></tr></thead>
			<tbody>
				{#if a.present?.length}
					{#each a.present as x (x.unitId)}<tr><td>{docOf(book, x.unitId)}</td><td class="r">{part(x.unitId)}</td><td>{name(x)}{x.how === 'self' ? '' : ` (${manner(x)})`}</td><td></td></tr>{/each}
				{:else}
					{#each voting as u (u.id)}<tr><td>{docOf(book, u.id)}</td><td class="r">{part(u.id)}</td><td>{u.contact?.name ?? ''}</td><td></td></tr>{/each}
				{/if}
			</tbody>
		</table>
	{:else if doc === 'proxy'}
		<h1>{p.proxy}</h1>
		<p class="lines">{p.proxyText}</p>
		<ul class="boxes">{#each p.proxyWho as x (x)}<li><span class="box"></span> {x}</li>{/each}</ul>
		<p>{p.proxyWhat(house, when(a))}</p>
		<h2>{p.agenda}</h2>
		{@render agenda(false)}
		<p>{p.proxyInstr}:</p>
		<p class="rule"></p><p class="rule"></p>
		<p>{p.date}: {p.blankDate}</p>
		{@render sign(p.signer)}
	{:else if doc === 'late'}
		<h1>{p.late}</h1>
		<p class="mid">{p.lateLaw}</p>
		<p>{house}</p>
		<p class="lines">{p.lateText(heldWhen(a))}</p>
		<table>
			<thead><tr><th>{p.draft}</th>{#each CHOICES as c (c)}<th class="c">{m.choice[c]}</th>{/each}</tr></thead>
			<tbody>{#each a.items.filter((i) => majority(i.kind, a.on)?.remote) as i (i.id)}<tr><td><strong>{i.title}</strong>{#if i.decision || i.draft}<br />{i.decision || i.draft}{/if}</td>{#each CHOICES as c (c)}<td class="c"><span class="box"></span></td>{/each}</tr>{/each}</tbody>
		</table>
		<p>{p.lateBy(dateBg(lateBy(a)))}</p>
		<p>{p.date}: {p.blankDate}</p>
		{@render sign(p.signature)}
	{:else if doc === 'minutes'}
		<h1>{p.minutes}</h1>
		<p>{p.minutesLead(heldWhen(a), startAt, a.place, house)} {#if a.posted}{p.convened(p.conveners[a.by], dateBg(a.posted.date), a.posted.at)}{/if}</p>
		<p>{p.stage[a.start ?? 'first']} {(q.ok ? p.quorumHad : p.quorumLess)(pc(pct(q.have, q.total)), a.present?.length ?? 0)}{s?.how === 'area' ? ` ${p.byArea}` : s?.how === 'scaled' ? ` ${p.byScale}` : ''}</p>
		<p>{p.led(a.chair || p.blankName)} {p.wrote(a.clerk || p.blankName)}</p>
		<h2>{p.agenda}</h2>
		{@render agenda(false)}
		{#each results as { i, r }, n (i.id)}
			<section>
				<h2>{m.item(n + 1)}. {i.title}</h2>
				{#if i.said}<p class="txt"><strong>{p.said}:</strong> {i.said}</p>{/if}
				{#if r && !r.voted && !votable(book, a, i)}<p>{p.noQuorum}</p>
				{:else if r}
					<p class="keep"><strong>{p.voted}:</strong></p>
					<ul>{#each CHOICES as c (c)}<li>{m.choice[c].toLowerCase()}: {who(i, c)}</li>{/each}</ul>
					{#if i.late && Object.keys(i.late).length}<p class="keep"><strong>{p.lateVoted(dateBg(lateBy(a)))}:</strong></p><ul>{#each CHOICES as c (c)}<li>{m.choice[c].toLowerCase()}: {who(i, c, true)}</li>{/each}</ul>{/if}
					{#if barred(book, i).length}<p>{p.barred(barred(book, i).map((id) => low(docOf(book, id))).join(', '))}</p>{/if}
					<p>{p.needed}: {neededDoc(i.kind, a.on)}.</p>
					<p class="txt res"><strong>{p.outcome[r.passed ? 'passed' : 'failed']}:</strong> {i.decision || i.draft || i.title}</p>
				{:else}<p>{p.noVote}</p>{/if}
			</section>
		{/each}
		<h2>{p.present}</h2>
		<table>
			<thead><tr><th>{p.unit}</th><th class="r">{p.share}</th><th>{p.person}</th><th></th></tr></thead>
			<tbody>{#each a.present ?? [] as x (x.unitId)}<tr><td>{docOf(book, x.unitId)}</td><td class="r">{part(x.unitId)}</td><td>{name(x)}</td><td>{manner(x)}</td></tr>{/each}</tbody>
		</table>
		<div class="end">
			<p>{p.attached}</p>
			{#if a.closed}<p>{p.readyOn(dateBg(a.closed.date))}</p>{/if}
			{@render sign(p.chair)}
			{@render sign(p.clerk)}
		</div>
	{:else}
		<h1>{p.notice}</h1>
		<p class="big">{p.noticeText(heldWhen(a))}</p>
		{#if accepted.length}<h2>{p.noticeResults}</h2><ol class="agenda">{#each accepted as i (i.id)}<li><strong>{i.title}</strong>{#if i.decision || i.draft}<div class="draft">{i.decision || i.draft}</div>{/if}</li>{/each}</ol>{/if}
		<p class="fine">{p.noticeLaw}</p>
		<p>{p.noticePosted(a.told ? dateBg(a.told.date) : p.blankDate, a.told?.at ?? p.blankTime)}</p>
		{@render sign(p.manager)}
		{@render sign(p.witness)}
	{/if}
</article>

<style>
	article {
		font-size: 11pt;
		line-height: 1.45;
		color: #000;
	}
	h1 {
		margin: 6mm 0 5mm;
		font-size: 18pt;
		text-align: center;
	}
	h2 {
		margin: 5mm 0 2mm;
		font-size: 12.5pt;
		break-after: avoid;
	}
	p {
		margin: 0 0 3mm;
	}
	.house {
		font-size: 10.5pt;
	}
	.mid {
		margin-top: -4mm;
		text-align: center;
	}
	.when {
		margin: 6mm 0;
		padding: 4mm;
		border: 2px solid #000;
		border-radius: 3mm;
		font-size: 17pt;
		font-weight: 700;
		text-align: center;
	}
	.when span {
		font-size: 13pt;
		font-weight: 500;
	}
	.invite .agenda {
		font-size: 13pt;
	}
	.agenda {
		margin: 0 0 4mm;
		padding-left: 7mm;
	}
	.agenda li {
		margin-bottom: 1.5mm;
	}
	.draft {
		font-size: 0.88em;
	}
	.fine {
		font-size: 10pt;
	}
	.big {
		font-size: 14pt;
	}
	.txt {
		white-space: pre-wrap;
	}
	.lines {
		line-height: 2.1;
	}
	ul {
		margin: 0 0 3mm;
		padding-left: 6mm;
	}
	.boxes {
		padding: 0;
		list-style: none;
	}
	.boxes li {
		margin-bottom: 2.5mm;
	}
	.box {
		display: inline-block;
		width: 4mm;
		height: 4mm;
		border: 1.2px solid #000;
		vertical-align: -0.5mm;
	}
	.rule {
		height: 8mm;
		margin: 0;
		border-bottom: 1px solid #000;
	}
	.rule + p:not(.rule) {
		margin-top: 6mm;
	}
	section {
		margin-top: 2mm;
	}
	table {
		width: 100%;
		margin: 0 0 4mm;
		border-collapse: collapse;
		font-size: 10.5pt;
	}
	th,
	td {
		padding: 1.6mm 2mm;
		border: 1px solid #999;
		text-align: left;
	}
	.list td {
		height: 9mm;
	}
	.w {
		width: 48mm;
	}
	.r {
		text-align: right;
		font-variant-numeric: tabular-nums;
	}
	.c {
		width: 22mm;
		text-align: center;
	}
	.keep {
		margin-bottom: 1mm;
		break-after: avoid;
	}
	td:first-child {
		white-space: nowrap;
	}
	.late td:first-child {
		white-space: normal;
	}
	tr,
	.res,
	.end,
	.sign {
		break-inside: avoid;
	}
	.sign {
		display: grid;
		grid-template-columns: 1fr 70mm;
		align-items: end;
		gap: 0 3mm;
		width: 130mm;
		margin: 9mm 0 0 auto;
	}
	.sign,
	.sign small {
		text-align: right;
	}
	.sign span {
		border-bottom: 1px solid #000;
	}
	.sign small {
		grid-column: 2;
		text-align: center;
		font-size: 8.5pt;
	}
</style>
