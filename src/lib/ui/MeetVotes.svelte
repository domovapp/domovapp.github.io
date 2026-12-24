<script lang="ts">
	import { barred, itemResult, lateBy, majority, pct, sameOwner, sharesOf } from '../core/assembly.ts';
	import { CHOICES } from '../core/polls.ts';
	import type { AgendaItem, Assembly, Book, Choice } from '../core/types.ts';
	import { t } from '../texts/index.ts';
	import { day, labelOf, needText, pc } from './meet.ts';

	/** Гласуването по една точка (RG-94). */
	let { book, a, item, n, canEdit, dirty = $bindable(false), onsave }: { book: Book; a: Assembly; item: AgendaItem; n: number; canEdit: boolean; dirty?: boolean; onsave: (i: AgendaItem) => void } = $props();
	const m = t.meet;
	// svelte-ignore state_referenced_locally
	let i = $state<AgendaItem>({ ...($state.snapshot(item) as AgendaItem), votes: { ...item.votes }, late: { ...item.late }, decision: item.decision ?? item.draft ?? '', said: item.said ?? '' });
	const rule = $derived(majority(item.kind, a.on));
	const s = $derived(sharesOf(book, a));
	const off = $derived(barred(book, item));
	const here = $derived((a.present ?? []).map((p) => p.unitId).filter((id) => !off.includes(id)));
	const away = $derived(rule?.remote && a.remote ? book.units.filter((u) => s?.parts[u.id] && !here.includes(u.id) && !off.includes(u.id)).map((u) => u.id) : []);
	const r = $derived(itemResult(book, a, i));
	const share = (c: Choice) => pc(pct(r!.parts[c], r!.rule.of === 'units' ? s!.total : r!.base));
	function vote(where: 'votes' | 'late', id: string, c: Choice, allowed: string[]) {
		dirty = true;
		const same = i[where]![id] === c;
		for (const u of sameOwner(book, id)) {
			if (!allowed.includes(u)) continue;
			if (same) delete i[where]![u];
			else i[where]![u] = c;
		}
	}
	function all() {
		dirty = true;
		i.votes = Object.fromEntries(here.map((id) => [id, 'yes' as const]));
	}
	function clear() {
		dirty = true;
		i.votes = {};
	}
	function save() {
		const x = $state.snapshot(i) as AgendaItem;
		const some = (v?: Record<string, Choice>) => (v && Object.keys(v).length ? v : undefined);
		onsave({ ...x, votes: some(x.votes), late: some(x.late), decision: x.decision?.trim() || undefined, said: x.said?.trim() || undefined });
	}
</script>

{#snippet rows(where: 'votes' | 'late', ids: string[])}
	<ul>
		{#each ids as id (id)}
			<li><strong>{labelOf(book, id)}</strong><div role="group" aria-label={labelOf(book, id)}>{#each CHOICES as c (c)}<button type="button" class={['btn', 'small', c, i[where]![id] === c && 'on']} aria-pressed={i[where]![id] === c} onclick={() => vote(where, id, c, ids)}>{m.short[c]}</button>{/each}</div></li>
		{/each}
	</ul>
{/snippet}

<div class="stack">
	<p class="small">{needText(item.kind, a.on)}</p>
	{#if rule && r}
		{#if canEdit}
			<p class="muted small">{m.votesHint}</p>
			<div class="row"><button type="button" class="btn small" onclick={all}>{m.allYes}</button><button type="button" class="btn small" onclick={clear}>{m.clear}</button></div>
			{@render rows('votes', here)}
			{#if away.length}
				<details><summary class="small">{m.late}</summary><p class="muted small pad">{m.lateHint(day(lateBy(a)))}</p>{@render rows('late', away)}</details>
			{/if}
		{/if}
		<p class={['res', r.voted && (r.passed ? 'yes' : 'no')]} role="status">
			{#if r.voted}<strong>{m[r.passed ? 'passed' : 'failed']}:</strong> {r.rule.of === 'units' ? `${m.resultUnits(r.units.yes.length, r.base)}; ` : ''}{m.result(share('yes'), share('no'), share('abstain'))}{:else}{m.noVotes}{/if}
		</p>
	{/if}
	{#if canEdit}
		{#if rule}<label class="field">{m.decision}<textarea rows="3" bind:value={i.decision} oninput={() => (dirty = true)} maxlength="4000"></textarea></label>{/if}
		<label class="field">{m.said}<textarea rows="2" bind:value={i.said} oninput={() => (dirty = true)} maxlength="8000"></textarea></label>
		<p class="muted small">{m.saidHint}</p>
		<div><button class={['btn', dirty && 'primary']} onclick={save}>{m.saveItem(n)}</button></div>
	{:else}
		{#if item.decision || item.draft}<p class="txt">{item.decision || item.draft}</p>{/if}
		{#if item.said}<p class="txt muted small">{item.said}</p>{/if}
	{/if}
</div>

<style>
	p {
		margin: 0;
	}
	.pad {
		margin: 8px 0;
	}
	.txt {
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	ul {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(290px, 1fr));
		gap: 6px 14px;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	li {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 4px 8px;
		padding: 4px 0;
		border-bottom: 1px solid var(--line);
	}
	li div {
		display: flex;
		gap: 5px;
	}
	li .btn {
		min-height: 40px;
	}
	.on {
		color: #fff;
	}
	.yes.on {
		background: var(--paid-ink);
		border-color: var(--paid-ink);
	}
	.no.on {
		background: var(--due);
		border-color: var(--due);
	}
	.abstain.on {
		background: var(--muted);
		border-color: var(--muted);
	}
	.res {
		padding: 10px 12px;
		border-radius: var(--radius-sm);
		background: var(--off);
	}
	.res.yes {
		background: var(--paid-tint);
	}
	.res.no {
		background: var(--due-tint);
	}
</style>
