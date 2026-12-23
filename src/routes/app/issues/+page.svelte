<script lang="ts">
	import { newId, type Op } from '#lib/core/ops.ts';
	import type { Issue, IssueState } from '#lib/core/types.ts';
	import { store } from '#lib/store/book.svelte.ts';
	import { addFile } from '#lib/store/files.ts';
	import { SERVER } from '#lib/store/remote.ts';
	import { t } from '#lib/texts/index.ts';
	import FileLinks from '#lib/ui/FileLinks.svelte';
	import FilePicker from '#lib/ui/FilePicker.svelte';
	import IssueSteps from '#lib/ui/IssueSteps.svelte';
	import { dateBg, low, todayIso, unitLabel } from '#lib/ui/labels.ts';
	import PushToggle from '#lib/ui/PushToggle.svelte';

	const n = t.issues;
	const book = $derived(store.book!);
	const id = $derived(store.rec!.id);
	const canEdit = $derived(store.rec?.role !== 'auditor');
	const today = todayIso();
	const newest = $derived([...book.issues].reverse().sort((a, b) => b.date.localeCompare(a.date)));
	const live = $derived(newest.filter((i) => i.state !== 'done').sort((a, b) => Number(b.state === 'new') - Number(a.state === 'new')));
	const done = $derived(newest.filter((i) => i.state === 'done'));
	const label = (i: Issue) => {
		const u = book.units.find((x) => x.id === i.unitId);
		return u ? low(unitLabel(book, u)) : '';
	};

	let err = $state('');
	let busy = $state(false);
	const run = async (op: Op, text: string) => !(err = (await store.run([{ op, text }])) ?? '');

	let open = $state(false);
	let title = $state('');
	let text = $state('');
	let unitId = $state('');
	let files = $state.raw<File[]>([]);
	async function save(e: SubmitEvent) {
		e.preventDefault();
		if (busy) return;
		busy = true;
		err = '';
		try {
			const refs: Issue['files'] = [];
			for (const f of files) refs.push(await addFile(id, f, { imagesOnly: true }));
			const r: Issue = { id: newId('i'), date: today, title: title.trim(), text: text.trim() || undefined, unitId: unitId || undefined, files: refs, state: 'new', steps: [] };
			if (await run({ t: 'put', c: 'issues', r }, n.log.add(r.title))) {
				open = false;
				title = text = unitId = '';
				files = [];
			}
		} catch (x) {
			err = (x as Error).message;
		}
		busy = false;
	}

	/** Кой сигнал се премества и накъде. */
	let moving = $state('');
	let to = $state<IssueState>('work');
	let answer = $state('');
	function begin(i: Issue, s: IssueState) {
		moving = i.id;
		to = s;
		answer = '';
	}
	async function move(e: SubmitEvent, i: Issue) {
		e.preventDefault();
		const r: Issue = { ...i, state: to, steps: [...i.steps, { date: today, state: to, text: answer.trim() || undefined }] };
		if (await run({ t: 'put', c: 'issues', r }, n.log.state(i.title, n.state[to]))) moving = '';
	}
	const share = (i: Issue) => run({ t: 'put', c: 'issues', r: { ...i, shared: !i.shared || undefined } }, n.log.share(i.title, !i.shared));
	const remove = (i: Issue) => confirm(n.removeAsk(i.title)) && run({ t: 'del', c: 'issues', id: i.id }, n.log.gone(i.title));
</script>

<svelte:head><title>{n.tab} — Domovapp</title></svelte:head>

{#snippet card(i: Issue)}
	<article class="card stack">
		<div class="spread top">
			<div><h3>{i.title}</h3><p class="muted small">{[dateBg(i.date), label(i), i.shared ? n.visible : ''].filter(Boolean).join(', ')}</p></div>
			<span class={['badge', i.state === 'done' && 'grey', i.state === 'new' && 'fresh']}>{n.state[i.state]}</span>
		</div>
		{#if i.text}<p class="txt">{i.text}</p>{/if}
		<FileLinks book={id} files={i.files} title={i.title} />
		<IssueSteps steps={i.steps} />
		{#if canEdit}
			{#if moving === i.id}
				<form class="stack" onsubmit={(e) => move(e, i)}>
					<label class="field">{n.answer}<textarea rows="2" bind:value={answer} maxlength="1000"></textarea></label>
					{#if i.from}<p class="muted small">{n.answerTo}</p>{/if}
					<div class="row"><button class="btn small primary">{n.state[to]}</button><button type="button" class="btn small" onclick={() => (moving = '')}>{t.user.cancel}</button></div>
				</form>
			{:else}
				<div class="row">
					{#if i.state === 'new'}<button class="btn small" onclick={() => begin(i, 'work')}>{n.toWork}</button>{/if}
					{#if i.state !== 'done'}<button class="btn small" onclick={() => begin(i, 'done')}>{n.toDone}</button>{:else}<button class="btn small" onclick={() => begin(i, 'work')}>{n.again}</button>{/if}
					{#if SERVER}<button class="btn small" onclick={() => share(i)}>{i.shared ? n.hide : n.show}</button>{/if}
					<button class="btn small" onclick={() => remove(i)}>{n.remove}</button>
				</div>
			{/if}
		{/if}
	</article>
{/snippet}

<div class="stack">
	<div class="spread"><h1 class="title">{n.title}</h1>{#if canEdit && !open}<button class="btn primary" onclick={() => (open = true)}>{n.add}</button>{/if}</div>
	<p class="muted">{n.lead}{SERVER ? ` ${n.server}` : ''}</p>
	{#if err}<p class="notice err" role="alert">{err}</p>{/if}
	{#if open}
		<form class="card stack" onsubmit={save}>
			<label class="field">{n.what}<input bind:value={title} maxlength="200" placeholder={n.whatHint} required /></label>
			<label class="field">{n.text}<textarea rows="3" bind:value={text} maxlength="2000"></textarea></label>
			<label class="field">{n.unit}<select bind:value={unitId}><option value="">{t.docs.none}</option>{#each book.units as u (u.id)}<option value={u.id}>{unitLabel(book, u)}</option>{/each}</select></label>
			<FilePicker bind:files images max={5} />
			<div class="row"><button class="btn primary" disabled={busy}>{busy ? t.files.saving : n.save}</button><button type="button" class="btn" onclick={() => (open = false)}>{t.user.cancel}</button></div>
		</form>
	{/if}
	<h2>{n.open(live.length)}</h2>
	{#each live as i (i.id)}{@render card(i)}{:else}<p class="muted">{n.empty}</p>{/each}
	{#if done.length}<details><summary>{n.done(done.length)}</summary><div class="stack pad">{#each done as i (i.id)}{@render card(i)}{/each}</div></details>{/if}
	{#if SERVER && canEdit}<section class="card"><PushToggle /></section>{/if}
</div>

<style>
	h2 {
		margin: 0;
		font-size: 1.125rem;
	}
	h3 {
		margin: 0;
		font-size: 1.0625rem;
		overflow-wrap: anywhere;
	}
	p {
		margin: 0;
	}
	.top {
		align-items: flex-start;
	}
	.fresh {
		background: var(--accent);
		color: #13212b;
	}
	.txt {
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	.pad {
		margin-top: 12px;
	}
	select {
		max-width: 260px;
	}
</style>
