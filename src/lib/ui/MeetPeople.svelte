<script lang="ts">
	import { overProxied, pct, quorum, sameOwner, sharesNow, votable } from '../core/assembly.ts';
	import { hourLater, nextWorkday } from '../core/days.ts';
	import type { Assembly, Attend, Book, Choice } from '../core/types.ts';
	import { t } from '../texts/index.ts';
	import { unitLabel } from './labels.ts';
	import { day, pc, secondDay } from './meet.ts';

	/** Кой е дошъл и има ли кворум (RG-92, RG-93). Ползва се от телефона, на самото събрание. */
	let { book, a, dirty = $bindable(false), onsave }: { book: Book; a: Assembly; dirty?: boolean; onsave: (a: Assembly) => void } = $props();
	const m = t.meet;
	// svelte-ignore state_referenced_locally
	let start = $state(a.start ?? 'first');
	// svelte-ignore state_referenced_locally
	let here = $state<Record<string, Attend>>(Object.fromEntries((a.present ?? []).map((p) => [p.unitId, { ...p }])));
	const s = $derived(sharesNow(book).shares);
	const units = $derived(book.units.filter((u) => s?.parts[u.id]));
	const present = $derived(units.filter((u) => here[u.id]).map((u) => $state.snapshot(here[u.id]) as Attend));
	const q = $derived(quorum(book, { ...a, start, present }));
	const have = $derived(pct(q.have, q.total));
	const free = $derived(q.ok ? [] : a.items.flatMap((i, n) => (votable(book, { ...a, start, present }, i) ? [m.item(n + 1).toLowerCase()] : [])));
	const over = $derived(new Set(overProxied(book, present)));
	/** Един собственик с няколко имота се отбелязва наведнъж. */
	function mark(id: string, how: Attend['how']) {
		dirty = true;
		const off = here[id]?.how === how;
		for (const u of sameOwner(book, id)) {
			if (off) delete here[u];
			else if (s?.parts[u]) here[u] = { unitId: u, how };
		}
	}
	function by(id: string, unit: string) {
		dirty = true;
		for (const u of sameOwner(book, id)) if (here[u]?.how === 'proxy') here[u] = { unitId: u, how: 'proxy', ...(unit ? { byUnit: unit } : {}) };
	}
	function named(id: string, name: string) {
		dirty = true;
		for (const u of sameOwner(book, id)) if (here[u]?.how === 'proxy') here[u].name = name;
	}
	function save() {
		const ids = new Set(present.map((p) => p.unitId));
		// Който вече не е в списъка, няма и глас.
		const only = (v?: Record<string, Choice>, on = true) => (v ? Object.fromEntries(Object.entries(v).filter(([id]) => ids.has(id) === on)) : undefined);
		onsave({ ...a, start, present: present.length ? present : undefined, items: a.items.map((i) => ({ ...i, votes: only(i.votes), late: only(i.late, false) })) });
	}
</script>

<label class="field narrow">{m.start}
	<select bind:value={start} onchange={() => (dirty = true)}>
		<option value="first">{m.starts.first(a.at)}</option>
		<option value="hour">{m.starts.hour(hourLater(a.at))}</option>
		<option value="next">{m.starts.next(day(nextWorkday(a.on)), a.at)}</option>
	</select>
</label>
<div class={['bar', q.ok && 'ok']} role="status">
	<div class="track" aria-hidden="true"><span style:width="{Math.min(100, have)}%"></span>{#if q.need}<i style:left="{q.need}%"></i>{/if}</div>
	<p><strong>{m.have(pc(have))}.</strong> {q.ok ? m.enough : q.need ? m.lack(q.need, pc(Math.max(0, q.need - have))) : m.lackAny}</p>
	{#if !q.ok && q.need === 51 && start === 'first' && present.length}<p class="small">{m.lackHour(hourLater(a.at))}</p>{:else if !q.ok && start === 'hour' && q.need === 26}<p class="small">{m.lackNext(secondDay(a))}</p>{/if}
	{#if free.length}<p class="small">{m.freeItems(free.join(', '))}</p>{/if}
</div>
{#if over.size}<p class="notice err" role="alert">{m.tooMany}</p>{/if}
<ul>
	{#each units as u (u.id)}
		<li class={[here[u.id] && 'on', over.has(u.id) && 'bad']}>
			<div class="who"><strong>{unitLabel(book, u)}</strong> <span class="muted small">{pc(pct(s!.parts[u.id], s!.total))} %{u.contact?.name ? `, ${u.contact.name}` : ''}</span></div>
			<div class="how" role="group" aria-label={unitLabel(book, u)}>{#each ['self', 'proxy', 'online'] as const as h (h)}<button type="button" class={['btn', 'small', here[u.id]?.how === h && 'primary']} aria-pressed={here[u.id]?.how === h} onclick={() => mark(u.id, h)}>{m.how[h]}</button>{/each}</div>
			{#if here[u.id]?.how === 'proxy'}
				<div class="row proxy">
					<select class="inp" value={here[u.id].byUnit ?? ''} onchange={(e) => by(u.id, e.currentTarget.value)} aria-label="{m.who}, {unitLabel(book, u)}"><option value="">{m.other}</option>{#each book.units.filter((x) => !sameOwner(book, u.id).includes(x.id)) as x (x.id)}<option value={x.id}>{unitLabel(book, x)}{x.contact?.name ? `, ${x.contact.name}` : ''}</option>{/each}</select>
					{#if !here[u.id].byUnit}<input class="inp" value={here[u.id].name ?? ''} oninput={(e) => named(u.id, e.currentTarget.value)} maxlength="120" placeholder={m.otherName} aria-label="{m.otherName}, {unitLabel(book, u)}" />{/if}
				</div>
			{/if}
		</li>
	{/each}
</ul>
{#if present.some((p) => p.how === 'proxy' && !p.byUnit)}<p class="muted small">{m.otherHint}</p>{/if}
{#if present.some((p) => p.how === 'online')}<p class="muted small">{m.onlineHint}</p>{/if}
<div><button class={['btn', dirty && 'primary']} disabled={!!over.size} onclick={save}>{m.savePeople}</button></div>

<style>
	p {
		margin: 0;
	}
	.narrow {
		max-width: 420px;
	}
	.bar {
		position: sticky;
		z-index: 5;
		top: 0;
		display: grid;
		gap: 6px;
		padding: 12px 14px;
		border: 1px solid var(--line);
		border-radius: var(--radius-md);
		background: var(--card);
	}
	.bar.ok {
		border-color: var(--paid-line);
		background: var(--paid-tint);
	}
	.track {
		position: relative;
		height: 12px;
		border-radius: 6px;
		background: var(--off);
	}
	.track span {
		display: block;
		height: 100%;
		border-radius: 6px;
		background: var(--primary);
	}
	.track i {
		position: absolute;
		top: -3px;
		bottom: -3px;
		width: 2px;
		background: var(--ink);
	}
	ul {
		display: grid;
		gap: 8px;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	li {
		display: grid;
		grid-template-columns: 1fr auto;
		align-items: center;
		gap: 8px 12px;
		padding: 8px 12px;
		border: 1px solid var(--line);
		border-radius: var(--radius-md);
	}
	li.on {
		border-color: var(--paid-line);
		background: var(--paid-tint);
	}
	li.bad {
		border-color: var(--due);
	}
	.how {
		display: flex;
		gap: 6px;
	}
	.how .btn {
		min-height: 40px;
	}
	.proxy {
		grid-column: 1 / -1;
	}
	@media (max-width: 560px) {
		li {
			grid-template-columns: 1fr;
		}
		.how {
			display: grid;
			grid-template-columns: 2fr 3fr 2fr;
		}
		.how .btn {
			min-height: 44px;
		}
		.proxy .inp {
			width: 100%;
		}
	}
</style>
