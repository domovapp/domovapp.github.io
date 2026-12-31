<script lang="ts">
	import { waitingFor } from '../store/waiting.svelte.ts';
	import { onMount } from 'svelte';
	import { monthOf } from '../core/months.ts';
	import type { Ask } from '../core/resident.ts';
	import { unitAt } from '../core/timeline.ts';
	import type { Book } from '../core/types.ts';
	import { store } from '../store/book.svelte.ts';
	import { api } from '../store/remote.ts';
	import { t } from '../texts/index.ts';
	import { dateBg, todayIso, unitLabel } from './labels.ts';
	import { askText } from './ask.ts';

	/** Исканията на съседите за промяна на данните (RG-135): какво е било и какво става. */
	let { book, id, canEdit }: { book: Book; id: string; canEdit: boolean } = $props();
	const f = t.folk;
	const at = $derived(`books/${encodeURIComponent(id)}`);
	let list = $state.raw<Ask[]>([]);
	let err = $state('');
	let busy = $state(false);
	let loaded = $state(false);
	// Значката в менюто намалява веднага, а не чак при следващата страница.
	$effect(() => void (loaded && (waitingFor.asks = list.length)));
	onMount(() => void api<Ask[]>('GET', `${at}/asks`).then((l) => ((list = l), (loaded = true)), () => undefined));
	const rows = (a: Ask): Array<[string, string]> => {
		const unit = book.units.find((u) => u.id === a.unit);
		if (!unit) return [];
		const u = unitAt(unit, monthOf(todayIso()));
		const d = t.home.details;
		const out: Array<[string, string]> = [];
		if (a.data.residents !== undefined) out.push([d.residents, f.askTo(u.residents, a.data.residents)]);
		if (a.data.kidsUnder6 !== undefined) out.push([d.kids, f.askTo(u.kidsUnder6, a.data.kidsUnder6)]);
		if (a.data.pets !== undefined) out.push([d.pets, f.askTo(u.pets, a.data.pets)]);
		if (a.data.phone) out.push([t.home.me.phone, f.askTo(unit.contact?.phone ?? f.askWas, a.data.phone)]);
		if (a.data.email) out.push([t.home.me.email, f.askTo(unit.contact?.email ?? f.askWas, a.data.email)]);
		return out;
	};
	async function decide(a: Ask, ok: boolean) {
		let reason = '';
		if (!ok) {
			const x = await askText(f.askWhy);
			if (x === null) return;
			reason = x.trim();
		}
		busy = true;
		err = '';
		try {
			list = await api<Ask[]>('POST', `${at}/ask`, { id: a.id, ok, reason });
			await store.refresh(id);
		} catch (e) {
			err = (e as Error).message;
		}
		busy = false;
	}
</script>

{#if list.length || err}
	<section class="card stack" id="iskania">
		<h2>{f.asks(list.length)}</h2>
		{#if err}<p class="notice err" role="alert">{err}</p>{/if}
		{#each list as a (a.id)}
			<article class="stack">
				<p><strong>{unitLabel(book, book.units.find((u) => u.id === a.unit)!)}</strong> <span class="muted small">{a.name && !a.name.startsWith(unitLabel(book, book.units.find((u) => u.id === a.unit)!)) ? `${a.name}, ` : ''}{dateBg(a.at)}</span></p>
				<dl>{#each rows(a) as [k, x] (k)}<dt>{k}</dt><dd>{x}</dd>{/each}</dl>
				{#if a.data.note}<p class="small">„{a.data.note}“</p>{/if}
				{#if canEdit}<div class="row"><button class="btn small primary" disabled={busy} onclick={() => decide(a, true)}>{f.askYes}</button><button class="btn small" disabled={busy} onclick={() => decide(a, false)}>{f.askNo}</button></div>{/if}
			</article>
		{/each}
		<p class="muted small">{f.asksFrom}</p>
	</section>
{/if}

<style>
	h2,
	p {
		margin: 0;
	}
	h2 {
		font-size: 1.125rem;
	}
	article {
		gap: 8px;
		padding-top: 12px;
		border-top: 1px solid var(--line);
	}
	dl {
		display: grid;
		grid-template-columns: auto 1fr;
		gap: 4px 14px;
		margin: 0;
	}
	dt {
		color: var(--muted);
	}
	dd {
		margin: 0;
		font-weight: 600;
		overflow-wrap: anywhere;
	}
</style>
