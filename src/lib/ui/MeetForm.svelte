<script lang="ts">
	import { FIRST_DAY, ITEM_KINDS, majority, warnings } from '../core/assembly.ts';
	import { addDays, isWorkday, nextWorkday } from '../core/days.ts';
	import { newId } from '../core/id.ts';
	import type { AgendaItem, Assembly, Book, ItemKind } from '../core/types.ts';
	import { t } from '../texts/index.ts';
	import { todayIso, unitLabel } from './labels.ts';
	import MeetWarnings from './MeetWarnings.svelte';
	import { needText } from './meet.ts';

	let { book, old, mail = '', onsave, oncancel }: { book: Book; old?: Assembly; mail?: string; onsave: (a: Assembly) => void; oncancel: () => void } = $props();
	const m = t.meet;
	const today = todayIso();
	/** Мястото и имейлът обикновено са като миналия път. */
	const last = () => [...book.assemblies].sort((a, b) => b.on.localeCompare(a.on))[0];
	const first = (): string => ((d) => (isWorkday(d) ? d : nextWorkday(d)))(addDays(today, 9));
	// svelte-ignore state_referenced_locally
	let a = $state<Assembly>(old ? structuredClone($state.snapshot(old) as Assembly) : { id: newId('a'), date: today, on: first(), at: '19:00', place: last()?.place ?? '', by: 'manager', email: last()?.email ?? mail, items: [] });
	const add = (kind: ItemKind = 'usual', title = '', draft = '') => a.items.push({ id: newId('n'), kind, title, draft });
	const drop = (i: AgendaItem) => (a.items = a.items.filter((x) => x.id !== i.id));
	const up = (n: number) => a.items.splice(n - 1, 2, a.items[n], a.items[n - 1]);
	const list = $derived(warnings(book, a, today).filter((w) => w !== 'email' || a.items.length));
	function submit(e: SubmitEvent) {
		e.preventDefault();
		const r = $state.snapshot(a) as Assembly;
		onsave({ ...r, place: r.place.trim(), email: r.email?.trim() || undefined, urgent: r.urgent || undefined, remote: r.remote || undefined, items: r.items.map((i) => ({ ...i, title: i.title.trim(), draft: i.draft?.trim() || undefined, unitId: i.kind === 'evict' ? i.unitId : undefined })) });
	}
</script>

<form class="card stack" onsubmit={submit}>
	<div class="fields">
		<label class="field">{m.on}<input type="date" bind:value={a.on} min={FIRST_DAY} required /></label>
		<label class="field">{m.at}<input type="time" bind:value={a.at} required /></label>
		<label class="field">{m.place}<input bind:value={a.place} maxlength="200" placeholder={m.placeHint} required /></label>
		<label class="field">{m.email}<input type="email" bind:value={a.email} maxlength="200" /></label>
		<label class="field">{m.by}<select bind:value={a.by}>{#each Object.entries(m.callers) as [k, l] (k)}<option value={k}>{l}</option>{/each}</select></label>
	</div>
	<label class="check"><input type="checkbox" bind:checked={a.urgent} /> {m.urgent}</label>

	<div><h2>{m.agenda}</h2><p class="muted small">{m.agendaHint}</p></div>
	{#each a.items as i, n (i.id)}
		<fieldset class="item stack">
			<legend>{m.item(n + 1)}</legend>
			<label class="field">{m.question}<input bind:value={i.title} maxlength="300" required /></label>
			<label class="field">{m.kindLabel}<select bind:value={i.kind}>{#each ITEM_KINDS as k (k)}<option value={k}>{m.kinds[k]}</option>{/each}</select></label>
			<p class="muted small">{needText(i.kind, a.on || today)}</p>
			{#if i.kind === 'evict'}<label class="field">{m.whose}<select bind:value={i.unitId} required><option value={undefined} disabled></option>{#each book.units as u (u.id)}<option value={u.id}>{unitLabel(book, u)}</option>{/each}</select></label>{/if}
			{#if i.kind !== 'talk'}<label class="field">{a.remote && majority(i.kind, a.on || today)?.remote ? m.draftMust : m.draft}<textarea rows="2" bind:value={i.draft} maxlength="2000"></textarea></label>{/if}
			<div class="row">{#if n}<button type="button" class="btn small" onclick={() => up(n)}>{m.up}</button>{/if}<button type="button" class="btn small" onclick={() => drop(i)}>{m.removeItem}</button></div>
		</fieldset>
	{/each}
	<div class="row">
		<span class="small muted">{m.quick}:</span>
		{#each m.ready as r (r.name)}<button type="button" class="btn small" onclick={() => add(r.kind as ItemKind, r.title, r.draft)}>{r.name}</button>{/each}
		<button type="button" class="btn small" onclick={() => add()}>{m.addItem}</button>
	</div>
	{#if a.remote || a.items.some((i) => majority(i.kind, a.on || today)?.remote)}
		<label class="check"><input type="checkbox" bind:checked={a.remote} /> {m.remote}</label>
		<p class="muted small">{m.remoteHint}</p>
	{/if}
	<MeetWarnings {book} {a} {list} />
	<div class="row"><button class="btn primary">{m.save}</button><button type="button" class="btn" onclick={oncancel}>{m.cancel}</button></div>
</form>

<style>
	h2 {
		margin: 0;
		font-size: 1.0625rem;
	}
	p {
		margin: 0;
	}
	.item {
		margin: 0;
		padding: 12px 14px 14px;
		border: 1px solid var(--line);
		border-radius: var(--radius-md);
		min-width: 0;
	}
	legend {
		padding: 0 6px;
		font-weight: 600;
		font-size: 0.875rem;
	}
	select {
		width: 100%;
	}
</style>
