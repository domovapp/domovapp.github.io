<script lang="ts">
	import { tick } from 'svelte';
	import type { AssemblyView } from '../core/resident.ts';
	import type { Assembly, Book } from '../core/types.ts';
	import { t } from '../texts/index.ts';
	import { day, needText, pc, when } from './meet.ts';
	import MeetPaper from './MeetPaper.svelte';
	import { printNode } from './print.ts';

	/** Общото събрание при съседа: поканата, а после какво е решено. */
	let { v, book, today }: { v: AssemblyView; book: Book; today: string } = $props();
	const m = t.meet;
	const soon = $derived(!v.held && !v.a.cancelled && v.a.on >= today);
	let printing = $state(false);
	let sheet = $state<HTMLElement>();
	async function proxy() {
		printing = true;
		await tick();
		if (sheet) printNode(sheet);
		printing = false;
	}
</script>

<article class="card stack">
	<div class="spread"><h2>{m.title}</h2><span class={['badge', !soon && 'grey']}>{v.a.cancelled ? m.phase.cancelled : v.held ? day(v.held.on) : m.phase.posted}</span></div>
	{#if v.held}<p>{m.home.held(day(v.held.on), pc(v.held.pct))}</p>
	{:else}<p class="when"><strong>{when(v.a)}</strong><br />{v.a.place}</p>{/if}
	{#if v.a.cancelled}<p class="muted">{v.a.cancelled.reason}</p>{/if}
	<ol>
		{#each v.items as i (i.id)}
			<li>
				<strong>{i.title}</strong>
				{#if i.result}<p class="small"><span class={['badge', !i.result.passed && 'owes']}>{m[i.result.passed ? 'passed' : 'failed']}</span> {m.result(pc(i.result.yes), pc(i.result.no), pc(i.result.abstain))}</p>{/if}
				{#if i.decision || i.draft}<p class="small txt">{i.decision || i.draft}</p>{/if}
				{#if soon && i.vote}<p class="muted small">{needText(i.kind, v.a.on)}</p>{/if}
			</li>
		{/each}
	</ol>
	{#if soon}
		{#each v.mine as x (x.unitId)}<p class="small">{m.home.mine(x.number, pc(x.pct))}</p>{/each}
		<p class="small">{m.home.cant}</p>
		<div><button class="btn small" onclick={proxy}>{m.home.proxy}</button></div>
	{:else if v.held}<p class="muted small">{m.home.copy}</p>{/if}
</article>
{#if printing}<div hidden><div bind:this={sheet}><MeetPaper {book} a={{ ...v.a, date: v.a.on, by: 'manager', items: v.items } as Assembly} doc="proxy" /></div></div>{/if}

<style>
	h2 {
		margin: 0;
		font-size: 1.125rem;
	}
	p {
		margin: 0;
	}
	.when {
		font-size: 1.0625rem;
	}
	ol {
		display: grid;
		gap: 10px;
		margin: 0;
		padding-left: 22px;
	}
	li p {
		margin-top: 4px;
	}
	.txt {
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
</style>
