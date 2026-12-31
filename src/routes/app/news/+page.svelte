<script lang="ts">
	import { tick } from 'svelte';
	import { resolve } from '$app/paths';
	import { phase } from '#lib/core/assembly.ts';
	import { formatEur, parseEur } from '#lib/core/money.ts';
	import { newId, type Op } from '#lib/core/ops.ts';
	import { CHOICES, nextRuling, pollState, tally, voteId, voters } from '#lib/core/polls.ts';
	import type { Choice, DecisionKind, Poll, Post, Ruling, UnitKind } from '#lib/core/types.ts';
	import { store } from '#lib/store/book.svelte.ts';
	import { SERVER } from '#lib/store/remote.ts';
	import { t } from '#lib/texts/index.ts';
	import { dateBg, kindsIn, low, todayIso, unitLabel } from '#lib/ui/labels.ts';
	import { when } from '#lib/ui/meet.ts';
	import PollBoard from '#lib/ui/PollBoard.svelte';
	import PollResult from '#lib/ui/PollResult.svelte';
	import PollSheet from '#lib/ui/PollSheet.svelte';
	import { printNode } from '#lib/ui/print.ts';
	import CalendarAdd from '#lib/ui/CalendarAdd.svelte';
	import ShareButtons from '#lib/ui/ShareButtons.svelte';
	import { askText } from '#lib/ui/ask.ts';

	const n = t.news;
	const book = $derived(store.book!);
	const today = todayIso();
	const canEdit = $derived(store.rec?.role !== 'auditor');
	const newest = <T extends { date: string }>(l: T[]) => [...l].reverse().sort((a, b) => b.date.localeCompare(a.date));
	const posts = $derived(newest(book.posts));
	const polls = $derived(newest(book.polls).map((p) => ({ p, st: pollState(p, today), r: tally(book, p), ruling: book.rulings.find((x) => x.pollId === p.id) })));
	/** Предстоящите и тези, чийто протокол още не е готов. */
	const meetings = $derived(book.assemblies.filter((a) => !['closed', 'cancelled'].includes(phase(a))).sort((a, b) => a.on.localeCompare(b.on)));
	const rulings = $derived([...book.rulings].sort((a, b) => b.no - a.no));

	let err = $state('');
	let msg = $state('');
	let form = $state<'' | 'post' | 'poll' | 'ruling'>('');
	const run = async (op: Op, text: string): Promise<boolean> => {
		msg = '';
		err = (await store.run([{ op, text }])) ?? '';
		return !err;
	};

	let title = $state('');
	let text = $state('');
	let until = $state('');
	let amount = $state('');
	let everyone = $state(false);
	let urgent = $state(false);
	/** Денят и часът на самото събитие (RG-137). */
	let when_ = $state('');
	let at = $state('');
	let kind = $state<DecisionKind>('assembly');
	let date = $state(today);
	let no = $state(1);
	let pollId = $state<string | undefined>();
	const inDays = (d: number) => todayIso(new Date(Date.now() + d * 864e5));
	function open(f: typeof form, p?: Poll) {
		err = msg = title = text = amount = when_ = at = '';
		everyone = urgent = false;
		until = f === 'poll' ? inDays(7) : '';
		kind = p ? 'poll' : 'assembly';
		date = today;
		no = nextRuling(book);
		pollId = p?.id;
		if (p) title = p.title;
		form = f;
	}
	const extraKinds = $derived(kindsIn(book.units).some((k) => ['garage', 'parking', 'storage', 'other'].includes(k)));

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		err = '';
		let done = false;
		if (form === 'post') {
			const r: Post = { id: newId('o'), date: today, title: title.trim(), text: text.trim() || undefined, until: until || undefined, urgent: urgent || undefined, ...(when_ ? { when: when_, ...(at ? { at } : {}) } : {}) };
			done = await run({ t: 'put', c: 'posts', r }, n.log.post(r.title, urgent));
		} else if (form === 'poll') {
			let sum: number | undefined;
			try {
				sum = amount.trim() ? parseEur(amount) : undefined;
			} catch (x) {
				return void (err = (x as Error).message);
			}
			const r: Poll = { id: newId('q'), date: today, until, title: title.trim(), text: text.trim() || undefined, amount: sum, onlyKinds: everyone ? (kindsIn(book.units) as UnitKind[]) : undefined };
			done = await run({ t: 'put', c: 'polls', r }, n.log.poll(r.title, dateBg(r.until)));
		} else {
			const r: Ruling = { id: newId('r'), no: Number(no), date, kind, title: title.trim(), text: text.trim() || undefined, pollId };
			done = await run({ t: 'put', c: 'rulings', r }, n.log.ruling(r.no, r.title));
		}
		if (done) form = '';
	}

	const delPost = (p: Post) => confirm(n.removeAsk) && run({ t: 'del', c: 'posts', id: p.id }, n.log.postGone(p.title));
	async function stop(p: Poll) {
		const reason = (await askText(n.stopAsk))?.trim();
		if (reason) run({ t: 'put', c: 'polls', r: { ...($state.snapshot(p) as Poll), stopped: { at: today, reason } } }, n.log.stopped(p.title, reason));
	}
	let longer = $state('');
	let moving = $state('');
	async function extend(e: SubmitEvent, p: Poll) {
		e.preventDefault();
		if (await run({ t: 'put', c: 'polls', r: { ...($state.snapshot(p) as Poll), until: longer } }, n.log.extended(p.title, dateBg(longer)))) moving = '';
	}
	async function delRuling(r: Ruling) {
		const reason = (await askText(n.removeRuling))?.trim();
		if (reason) run({ t: 'del', c: 'rulings', id: r.id, reason }, n.log.rulingGone(r.no, reason));
	}

	let paperUnit = $state('');
	let paperChoice = $state<Choice>('yes');
	async function paper(e: SubmitEvent, p: Poll) {
		e.preventDefault();
		const u = book.units.find((x) => x.id === paperUnit);
		if (!u) return;
		if (await run({ t: 'put', c: 'votes', r: { id: voteId(p.id, u.id), pollId: p.id, unitId: u.id, choice: paperChoice, date: today, paper: true } }, n.log.paper(p.title, low(unitLabel(book, u))))) paperUnit = '';
	}

	const pollText = (p: Poll) => {
		const r = tally(book, p);
		return pollState(p, today) === 'open' ? n.sharePoll(p.title, dateBg(p.until), p.text, p.amount ? formatEur(p.amount) : undefined) : n.shareResult(p.title, r.count.yes, r.count.no, r.count.abstain, r.voted, r.total);
	};
	const postText = (p: Post) => n.sharePost(p.when ? `${p.title}, ${n.on(dateBg(p.when), p.at)}` : p.title, p.text, p.urgent);
	const said = (s: string) => {
		msg = s;
		if (s) scrollTo({ top: 0, behavior: 'smooth' });
	};

	let printing = $state<Poll | null>(null);
	/** Протокол или лист за таблото. */
	let board = $state(false);
	let sheet = $state<HTMLElement>();
	async function print(p: Poll, forBoard = false) {
		printing = p;
		board = forBoard;
		await tick();
		if (sheet) printNode(sheet);
		printing = null;
	}
	const spent = (r: Ruling) => book.expenses.filter((e) => e.decision === r.id).reduce((s, e) => s + e.amount, 0);

	// svelte-ignore state_referenced_locally
	let group = $state(book.settings.group ?? '');
	async function saveGroup(e: SubmitEvent) {
		e.preventDefault();
		if (await run({ t: 'settings', settings: { group: group.trim() || undefined } }, n.groupLog(!!group.trim()))) msg = t.pay.saved;
	}
</script>

<svelte:head><title>{n.tab} — Domovapp</title></svelte:head>

<div class="stack">
	<div class="spread">
		<h1 class="title">{n.title}</h1>
		{#if canEdit && !form}<div class="row"><button class="btn primary" onclick={() => open('poll')}>{n.newPoll}</button><button class="btn" onclick={() => open('post')}>{n.newPost}</button><button class="btn" onclick={() => open('ruling')}>{n.newRuling}</button><a class="btn" href={resolve('/app/assembly')}>{t.meet.tab}</a></div>{/if}
	</div>
	{#if err}<p class="notice err" role="alert">{err}</p>{:else if msg}<p class="notice" role="status">{msg}</p>{/if}

	{#if form}
		<form class="card stack" onsubmit={submit}>
			{#if form === 'ruling'}
				<div class="fields">
					<label class="field">{n.no}<input type="number" min="1" bind:value={no} required /></label>
					<label class="field">{n.date}<input type="date" bind:value={date} max={today} required /></label>
					<label class="field">{n.kindLabel}<select bind:value={kind}>{#each Object.entries(n.kind) as [k, l] (k)}<option value={k}>{l}</option>{/each}</select></label>
				</div>
			{/if}
			<label class="field">{form === 'post' ? n.postTitle : form === 'poll' ? n.question : n.what}<input bind:value={title} maxlength="200" placeholder={form === 'post' ? n.postHint : form === 'poll' ? n.questionHint : ''} required /></label>
			<label class="field">{form === 'poll' ? n.details : n.text}<textarea rows="4" bind:value={text} maxlength="4000"></textarea></label>
			{#if form === 'post'}
				<label class="check"><input type="checkbox" bind:checked={urgent} onchange={() => urgent && !until && (until = today)} /> {n.urgent}</label>
				<label class="field narrow">{urgent ? n.urgentUntil : n.showUntil}<input type="date" bind:value={until} min={today} required={urgent} /></label>
				{#if urgent}<p class="muted small">{n.urgentHint}</p>{/if}
				<div class="row ends"><label class="field narrow">{n.when}<input type="date" bind:value={when_} min={today} onchange={() => when_ && until < when_ && (until = when_)} /></label>{#if when_}<label class="field narrow">{n.at}<input type="time" bind:value={at} /></label>{/if}</div>
				<p class="muted small">{n.whenHint}</p>
			{/if}
			{#if form === 'poll'}
				<div class="fields">
					<label class="field">{n.until}<input type="date" bind:value={until} min={today} required /></label>
					<label class="field">{n.amount}<input inputmode="decimal" bind:value={amount} /></label>
				</div>
				{#if extraKinds}
					<label class="check"><input type="radio" name="who" value={false} bind:group={everyone} /> {n.whoLiving}</label>
					<label class="check"><input type="radio" name="who" value={true} bind:group={everyone} /> {n.whoAll}</label>
				{:else}<p class="muted small">{n.whoLiving}.</p>{/if}
				<p class="muted small">{n.notAssembly}</p>
			{/if}
			{#if form !== 'ruling' || SERVER}<p class="muted small">{SERVER ? n.notified : n.personal}</p>{/if}
			<div class="row"><button class="btn primary">{form === 'poll' ? n.send : form === 'post' ? n.publish : n.save}</button><button type="button" class="btn" onclick={() => (form = '')}>{n.cancel}</button></div>
		</form>
	{/if}

	{#if meetings.length}
		<section class="stack">
			<h2>{n.meetings}</h2>
			{#each meetings as a (a.id)}<a class="card spread meet" href="{resolve('/app/assembly')}?id={a.id}"><span><strong>{when(a)}</strong><br /><span class="muted small">{a.place}</span></span><span class="badge">{t.meet.phase[phase(a)]}</span></a>{/each}
		</section>
	{/if}

	<section class="stack">
		<h2>{n.polls}</h2>
		{#each polls as { p, st, r, ruling } (p.id)}
			<article class="card stack poll">
				<div class="spread">
					<h3>{p.title}</h3>
					<span class={['badge', st !== 'open' && 'grey']}>{n.state[st]}{st === 'open' ? ` ${n.openUntil(dateBg(p.until))}` : ''}</span>
				</div>
				{#if p.text}<p class="txt">{p.text}</p>{/if}
				{#if p.amount}<p class="small">{n.sheetCost(formatEur(p.amount))}</p>{/if}
				{#if p.stopped}<p class="muted small">{p.stopped.reason}</p>{/if}
				<PollResult count={r.count} ideal={r.ideal} total={r.total} />
				<p class="small"><strong>{n.voted(r.voted, r.total)}.</strong> {st === 'open' ? '' : n.outcome[r.outcome]}{#if ruling}{' '}{n.shareRuling(ruling.no, ruling.title)}.{/if}</p>
				<details>
					<summary class="small">{n.votes}</summary>
					<ul class="votes small">
						{#each voters(book, p).map((u) => ({ u, v: r.byUnit.get(u.id) })) as { u, v } (u.id)}
							<li class={v?.choice ?? 'missing'}><strong>{unitLabel(book, u)}</strong> {v ? `${n.sign[v.choice]} ${n.choice[v.choice].toLowerCase()}${v.paper ? ` (${n.byPaper})` : ''}` : n.noVote}</li>
						{/each}
					</ul>
				</details>
				{#if canEdit && st !== 'stopped' && !ruling}
					<details>
						<summary class="small">{n.paper}</summary>
						<form class="row pad" onsubmit={(e) => paper(e, p)}>
							<select class="inp" bind:value={paperUnit} aria-label={n.sheetUnit} required><option value="" disabled>{n.sheetUnit}</option>{#each voters(book, p) as u (u.id)}<option value={u.id}>{unitLabel(book, u)}{r.byUnit.has(u.id) ? ` (${n.choice[r.byUnit.get(u.id)!.choice].toLowerCase()})` : ''}</option>{/each}</select>
							<select class="inp" bind:value={paperChoice} aria-label={n.sheetVote}>{#each CHOICES as c (c)}<option value={c}>{n.choice[c]}</option>{/each}</select>
							<button class="btn small">{n.enter}</button>
						</form>
					</details>
				{/if}
				{#if moving === p.id}
					<form class="row" onsubmit={(e) => extend(e, p)}><input class="inp" type="date" bind:value={longer} min={today} aria-label={n.until} required /><button class="btn small primary">{n.extend}</button><button type="button" class="btn small" onclick={() => (moving = '')}>{n.cancel}</button></form>
				{/if}
				<div class="row">
					<ShareButtons text={pollText(p)} group={book.settings.group} onmsg={said} />
					<button class="btn small" onclick={() => print(p)}>{n.sheet}</button>
					{#if st === 'open'}<button class="btn small" onclick={() => print(p, true)}>{n.sheetBoard}</button>{/if}
					{#if canEdit && st !== 'stopped' && !ruling}
						<button class="btn small" onclick={() => open('ruling', p)}>{n.toRuling}</button>
						<button class="btn small" onclick={() => { moving = p.id; longer = p.until < today ? inDays(7) : p.until; }}>{n.extend}</button>
						{#if st === 'open'}<button class="btn small" onclick={() => stop(p)}>{n.stop}</button>{/if}
					{/if}
				</div>
			</article>
		{:else}<p class="muted">{n.empty.polls}</p>{/each}
	</section>

	<section class="stack">
		<h2>{n.posts}</h2>
		{#each posts as p (p.id)}
			<article class="card stack">
				<div class="spread"><h3>{#if p.urgent}<span class="badge urgent">{n.urgentBadge}</span>{' '}{/if}{p.title}</h3><span class="muted small">{dateBg(p.date)}{p.until ? `, ${n.openUntil(dateBg(p.until))}` : ''}</span></div>
				{#if p.text}<p class="txt">{p.text}</p>{/if}
				{#if p.when}<p class="small"><strong>{n.on(dateBg(p.when), p.at)}</strong></p>{#if p.when >= today}<CalendarAdd event={{ uid: p.id, title: `${p.title} (${book.settings.name})`, day: p.when, at: p.at, text: p.text }} />{/if}{/if}
				<div class="row"><ShareButtons text={postText(p)} group={book.settings.group} onmsg={said} />{#if canEdit}<button class="btn small" onclick={() => delPost(p)}>{n.remove}</button>{/if}</div>
			</article>
		{:else}<p class="muted">{n.empty.posts}</p>{/each}
	</section>

	<section class="stack">
		<h2>{n.rulings}</h2>
		{#each rulings as r (r.id)}
			<article class="card stack">
				<div class="spread"><h3>№ {r.no}. {r.title}</h3><span class="muted small">{dateBg(r.date)}, {#if r.assemblyId}<a href="{resolve('/app/assembly')}?id={r.assemblyId}">{n.kind[r.kind].toLowerCase()}</a>{:else}{n.kind[r.kind].toLowerCase()}{/if}</span></div>
				{#if r.text}<p class="txt">{r.text}</p>{/if}
				{#if spent(r)}<p class="small">{n.spent(formatEur(spent(r)))}</p>{/if}
				<div class="row"><ShareButtons text={n.shareRuling(r.no, r.title, r.text)} group={book.settings.group} path="/home?t=docs" onmsg={said} />{#if canEdit}<button class="btn small" onclick={() => delRuling(r)}>{n.remove}</button>{/if}</div>
			</article>
		{:else}<p class="muted">{n.empty.rulings}</p>{/each}
	</section>

	{#if canEdit}
		<form class="card stack" onsubmit={saveGroup}>
			<h2>{n.group}</h2>
			<p class="muted small">{n.groupLead}</p>
			<label class="field">{n.groupUrl}<input type="url" bind:value={group} placeholder="https://www.facebook.com/groups/…" /></label>
			<div><button class="btn">{n.groupSave}</button></div>
		</form>
	{/if}
</div>
{#if printing}<div hidden><div bind:this={sheet}>{#if board}<PollBoard {book} poll={printing} />{:else}<PollSheet {book} poll={printing} />{/if}</div></div>{/if}

<style>
	h2 {
		margin: 0;
		font-size: 1.125rem;
	}
	h3 {
		margin: 0;
		font-size: 1.0625rem;
	}
	.txt {
		margin: 0;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	.urgent {
		background: var(--accent);
		color: #13212b;
	}
	.meet {
		color: inherit;
		text-decoration: none;
	}
	.ends {
		align-items: end;
	}
	.narrow {
		max-width: 260px;
	}
	.votes {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
		gap: 4px 14px;
		margin: 10px 0 0;
		padding: 0;
		list-style: none;
	}
	.votes .no {
		color: var(--due);
	}
	.votes .yes {
		color: var(--paid-ink);
	}
	.votes .missing {
		color: var(--muted);
	}
	.pad {
		margin-top: 10px;
	}
	.poll p {
		margin: 0;
	}
</style>
