<script lang="ts">
	import { tick } from 'svelte';
	import { beforeNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { closeOps, heldOn, itemResult, lateBy, minutesBy, pct, phase, postBy, quorum, reopenOps, votable, warnings } from '#lib/core/assembly.ts';
	import { monthLater } from '#lib/core/days.ts';
	import type { Op } from '#lib/core/ops.ts';
	import type { AgendaItem, Assembly } from '#lib/core/types.ts';
	import { store } from '#lib/store/book.svelte.ts';
	import { SERVER } from '#lib/store/remote.ts';
	import { session } from '#lib/store/session.svelte.ts';
	import { t } from '#lib/texts/index.ts';
	import { todayIso } from '#lib/ui/labels.ts';
	import { day, heldWhen, itemsText, pc, when } from '#lib/ui/meet.ts';
	import MeetForm from '#lib/ui/MeetForm.svelte';
	import MeetPaper, { type Paper } from '#lib/ui/MeetPaper.svelte';
	import MeetPeople from '#lib/ui/MeetPeople.svelte';
	import MeetVotes from '#lib/ui/MeetVotes.svelte';
	import MeetWarnings from '#lib/ui/MeetWarnings.svelte';
	import { printNode } from '#lib/ui/print.ts';
	import CalendarAdd from '#lib/ui/CalendarAdd.svelte';
	import ShareButtons from '#lib/ui/ShareButtons.svelte';
	import { askText } from '#lib/ui/ask.ts';

	const m = t.meet;
	const book = $derived(store.book!);
	const today = todayIso();
	const canEdit = $derived(store.rec?.role !== 'auditor');
	const list = $derived([...book.assemblies].sort((a, b) => b.on.localeCompare(a.on)));
	const id = $derived(page.url.searchParams.get('id'));
	const a = $derived(book.assemblies.find((x) => x.id === id));
	const st = $derived(a && phase(a));
	const link = (x?: string) => `${resolve('/app/assembly')}${x ? `?id=${x}` : ''}`;

	let err = $state('');
	let msg = $state('');
	let editing = $state(false);
	let dirty = $state(false);
	/** След запис формите се зареждат наново от книгата. */
	let round = $state(0);
	let opened = $state<string | null>(null);

	const run = async (items: Array<{ op: Op; text: string }>): Promise<boolean> => {
		msg = '';
		err = (await store.run(items)) ?? '';
		if (err) scrollTo({ top: 0, behavior: 'smooth' });
		else {
			dirty = false;
			round++;
			msg = m.saved;
		}
		return !err;
	};
	const put = (r: Assembly, text: string) => run([{ op: { t: 'put', c: 'assemblies', r }, text }]);
	const plain = (x: Assembly) => $state.snapshot(x) as Assembly;
	beforeNavigate((n) => {
		if (dirty && !confirm(m.leave)) n.cancel();
		else dirty = false;
	});

	async function save(r: Assembly) {
		const old = book.assemblies.some((x) => x.id === r.id);
		if (!(await put(r, (old ? m.log.edit : m.log.make)(day(r.on))))) return;
		editing = false;
		if (!old) goto(link(r.id));
	}
	async function remove(x: Assembly) {
		if (confirm(m.removeAsk) && (await run([{ op: { t: 'del', c: 'assemblies', id: x.id }, text: m.log.gone(day(x.on)) }]))) goto(link());
	}
	async function cancel(x: Assembly) {
		const reason = (await askText(m.callAsk))?.trim();
		if (reason) put({ ...plain(x), cancelled: { at: today, reason } }, m.log.called(day(x.on), reason));
	}
	const now = () => new Date().toTimeString().slice(0, 5);
	let stampDay = $state(today);
	let hour = $state(now());
	function posted(e: SubmitEvent, x: Assembly) {
		e.preventDefault();
		put({ ...plain(x), posted: { date: stampDay, at: hour } }, m.log.posted(day(stampDay), hour));
	}
	function told(e: SubmitEvent, x: Assembly) {
		e.preventDefault();
		put({ ...plain(x), told: { date: stampDay, at: hour } }, m.log.told(day(stampDay)));
	}
	const unpost = (x: Assembly) => confirm(m.unpostAsk) && put({ ...plain(x), posted: undefined }, m.log.unposted(day(x.on))).then((ok) => (editing = ok));
	const people = (x: Assembly) => put(x, m.log.people(x.present?.length ?? 0, pc(pct(quorum(book, x).have, quorum(book, x).total))));
	async function item(x: Assembly, i: AgendaItem, n: number) {
		if (await put({ ...plain(x), items: plain(x).items.map((y) => (y.id === i.id ? i : y)) }, m.log.item(n, i.title))) opened = x.items[n]?.id ?? null;
	}
	const results = $derived(a ? a.items.map((i) => ({ i, r: itemResult(book, a, i) })) : []);
	/** Отваря се първата точка, по която още може да се гласува. */
	const lead = $derived(results.findIndex((x) => x.r && !x.r.voted && votable(book, a!, x.i)));
	const blank = $derived(results.filter((x) => x.r && !x.r.voted && votable(book, a!, x.i)).map((x) => m.item(results.indexOf(x) + 1).toLowerCase()));
	const passed = $derived(results.filter((x) => x.r?.passed));

	let chair = $state('');
	let clerk = $state('');
	$effect(() => {
		chair = a?.chair ?? '';
		clerk = a?.clerk ?? '';
	});
	function close(e: SubmitEvent, x: Assembly) {
		e.preventDefault();
		if (!confirm(m.closeAsk(passed.length))) return;
		const ops = closeOps(book, { ...plain(x), chair: chair.trim() || undefined, clerk: clerk.trim() || undefined }, today);
		run(ops.map((op) => ({ op, text: op.t === 'put' && op.c === 'rulings' ? t.news.log.ruling((op.r as { no: number }).no, (op.r as { title: string }).title) : m.log.closed(day(heldOn(x))) })));
	}
	async function reopen(x: Assembly) {
		const reason = (await askText(m.reopenAsk))?.trim();
		if (reason) run(reopenOps(book, plain(x), reason).map((op) => ({ op, text: op.t === 'del' ? t.news.log.rulingGone(book.rulings.find((r) => r.id === op.id)?.no ?? 0, reason) : m.log.reopened(day(heldOn(x)), reason) })));
	}

	const docs = $derived<Paper[]>(
		st === 'draft' || st === 'posted' ? ['invite', 'posting', 'list', 'proxy'] : st === 'held' ? ['list', ...(a?.remote ? ['late' as const] : []), 'minutes'] : st === 'closed' ? ['minutes', 'notice', 'list'] : []
	);
	let printing = $state<Paper | null>(null);
	let sheet = $state<HTMLElement>();
	async function print(d: Paper) {
		printing = d;
		await tick();
		if (sheet) printNode(sheet);
		printing = null;
	}
	const textOf = (x: Assembly) => (phase(x) === 'closed' ? m.shareResult(day(heldOn(x)), itemsText(passed.map((p) => p.i))) : m.shareText(book.settings.name, when(x), x.place, itemsText(x.items)));
</script>

<svelte:head><title>{m.title} — Domovapp</title></svelte:head>

<div class="stack">
	<div class="spread">
		<h1 class="title">{a ? `${m.title}, ${day(a.on)}` : m.title}</h1>
		{#if a}<a class="btn small" href={link()}>{m.back}</a>{:else if canEdit && !editing}<button class="btn primary" onclick={() => (editing = true)}>{m.add}</button>{/if}
	</div>
	{#if err}<p class="notice err" role="alert">{err}</p>{:else if msg}<p class="notice" role="status">{msg}</p>{/if}

	{#if editing && canEdit}
		<MeetForm {book} old={a} mail={session.me?.email ?? ''} onsave={save} oncancel={() => (editing = false)} />
	{:else if a}
		<section class="card stack">
			<div class="spread">
				<div><h2>{when(a)}</h2><p class="muted">{a.place}</p></div>
				<span class={['badge', (st === 'closed' || st === 'cancelled') && 'grey']}>{m.phase[st!]}</span>
			</div>
			{#if a.cancelled}<p>{a.cancelled.reason}</p>{/if}
			{#if st !== 'closed' && st !== 'held'}<ol>{#each a.items as i (i.id)}<li>{i.title}{#if i.draft}<br /><span class="muted small">{i.draft}</span>{/if}</li>{/each}</ol>{/if}
			{#if canEdit && (st === 'draft' || st === 'posted')}
				<MeetWarnings {book} {a} list={warnings(book, a, today)} />
				{#if a.posted}<p class="small">{m.postedAt(day(a.posted.date), a.posted.at)}</p>
				{:else}
					<p><strong>{m.postBy(day(postBy(a)))}</strong></p>
					<form class="row" onsubmit={(e) => posted(e, a)}><input class="inp" type="date" bind:value={stampDay} max={today} aria-label={m.on} required /><input class="inp" type="time" bind:value={hour} aria-label={m.at} required /><button class="btn primary">{m.markPosted}</button></form>
					<p class="muted small">{m.markHint} {SERVER ? m.notified : ''}</p>
				{/if}
			{/if}
			{#if (st === 'posted' || st === 'draft') && a.on >= today}<CalendarAdd event={{ uid: a.id, title: `${m.title} (${book.settings.name})`, day: a.on, at: a.at, minutes: 90, place: a.place }} />{/if}
			{#if docs.length}<div class="row"><span class="small muted">{m.docs}:</span>{#each docs as d (d)}<button class="btn small" onclick={() => print(d)}>{m.doc[d]}</button>{/each}</div>{/if}
			<div class="row">
				{#if st !== 'cancelled' && st !== 'draft'}<ShareButtons text={textOf(a)} group={book.settings.group} onmsg={(s) => (msg = s)} />{/if}
				{#if canEdit}
					{#if st === 'draft'}<button class="btn small" onclick={() => (editing = true)}>{m.edit}</button><button class="btn small" onclick={() => remove(a)}>{m.remove}</button>
					{:else if st === 'posted'}<button class="btn small" onclick={() => unpost(a)}>{m.unpost}</button><button class="btn small" onclick={() => cancel(a)}>{m.call}</button>{/if}
				{/if}
			</div>
		</section>

		{#if canEdit && (st === 'posted' || st === 'held')}
			<section class="card stack">
				{#if today < a.on}<h2>{m.steps.people}</h2><p class="muted">{m.notYet(day(a.on))}</p>
				{:else}
					{#key round}
						<details class="bare" open={!quorum(book, a).ok}>
							<summary><h2>{m.steps.people}</h2>{#if a.present}<span class="muted small">{m.have(pc(pct(quorum(book, a).have, quorum(book, a).total)))}</span>{/if}</summary>
							<div class="body stack"><MeetPeople {book} {a} bind:dirty onsave={people} /></div>
						</details>
					{/key}
				{/if}
			</section>
		{/if}
		{#if st === 'held' || st === 'closed'}
			<section class="card stack">
				<h2>{m.steps.votes}</h2>
				{#if st === 'closed'}<p class="muted small">{heldWhen(a)}. {m.have(pc(pct(quorum(book, a).have, quorum(book, a).total)))}.</p>{/if}
				{#if results.some((x) => votable(book, a, x.i))}
					{#key round}
						{#each results as { i, r }, n (i.id)}
							<details open={opened ? opened === i.id : n === lead}>
								<summary><strong>{n + 1}. {i.title}</strong>{#if r?.voted}<span class={['badge', !r.passed && 'owes']}>{m[r.passed ? 'passed' : 'failed']}</span>{:else if r && !votable(book, a, i)}<span class="badge grey">{m.noQuorumBadge}</span>{/if}</summary>
								<div class="body">{#if r && !votable(book, a, i)}<p class="muted">{m.noQuorum}</p>{:else}<MeetVotes {book} {a} item={i} n={n + 1} canEdit={canEdit && st === 'held'} bind:dirty onsave={(x) => item(a, x, n + 1)} />{/if}</div>
							</details>
						{/each}
					{/key}
				{:else}<p class="muted">{m.needPeople}</p>{/if}
			</section>
			<section class="card stack">
				<h2>{m.steps.minutes}</h2>
				{#if st === 'held'}
					<p>{m.minutesBy(day(minutesBy(a)))}</p>
					{#if a.remote && today <= lateBy(a)}<p class="notice">{m.waitLate(day(lateBy(a)))}</p>{/if}
					{#if canEdit}
						<form class="stack" onsubmit={(e) => close(e, a)}>
							<div class="fields"><label class="field">{m.chair}<input bind:value={chair} maxlength="120" /></label><label class="field">{m.clerk}<input bind:value={clerk} maxlength="120" /></label></div>
							{#if blank.length}<p class="muted small">{m.missingVotes(blank.join(', '))}</p>{/if}
							<div><button class="btn primary" disabled={!!blank.length || dirty}>{m.close}</button></div>
						</form>
					{/if}
				{:else}
					{#if a.told}<p>{m.told(day(a.told.date), a.told.at)}</p>
					{:else if canEdit}
						<p>{m.minutesBy(day(minutesBy(a)))}</p>
						<form class="row" onsubmit={(e) => told(e, a)}><input class="inp" type="date" bind:value={stampDay} max={today} aria-label={m.on} required /><input class="inp" type="time" bind:value={hour} aria-label={m.at} required /><button class="btn primary">{m.markTold}</button></form>
					{/if}
					{#each passed as { i } (i.id)}{#if i.kind === 'manager'}<p class="notice">{m.after.manager(day(monthLater(heldOn(a))))}</p>{:else if i.kind === 'split'}<p class="notice"><a href={resolve('/app/settings')}>{m.after.split}</a></p>{/if}{/each}
					<p class="muted small">{m.contest}</p>
					<p class="small">{m.upload} <a href={resolve('/app/documents')}>„{t.docs.tab}“</a>.</p>
					{#if canEdit}<div><button class="btn small" onclick={() => reopen(a)}>{m.reopen}</button></div>{/if}
				{/if}
			</section>
		{/if}
	{:else}
		<p class="muted">{m.lead}</p>
		{#each list as x (x.id)}
			<a class="card spread one" href={link(x.id)}>
				<span><strong>{when(x)}</strong><br /><span class="muted small">{x.items.map((i) => i.title).join(', ')}</span></span>
				<span class={['badge', ['closed', 'cancelled'].includes(phase(x)) && 'grey']}>{m.phase[phase(x)]}</span>
			</a>
		{:else}<p class="muted">{m.empty}</p>{/each}
	{/if}
</div>
{#if printing && a}<div hidden><div bind:this={sheet}><MeetPaper {book} {a} doc={printing} /></div></div>{/if}

<style>
	h2 {
		margin: 0;
		font-size: 1.125rem;
	}
	p {
		margin: 0;
	}
	ol {
		display: grid;
		gap: 6px;
		margin: 0;
		padding-left: 22px;
	}
	.one {
		color: inherit;
		text-decoration: none;
	}
	.one:hover {
		border-color: var(--tone-line);
	}
	details {
		border-top: 1px solid var(--line);
		padding-top: 10px;
	}
	.bare {
		border: 0;
		padding: 0;
	}
	summary h2 {
		display: inline;
		margin-right: 8px;
	}
	summary {
		padding: 6px 0;
		cursor: pointer;
	}
	summary .badge {
		margin-left: 8px;
	}
	.body {
		padding: 8px 0 6px;
	}
</style>
