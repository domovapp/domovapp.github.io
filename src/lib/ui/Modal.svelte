<script lang="ts">
	import type { Snippet } from 'svelte';
	import { t } from '../texts/index.ts';

	/** Прозорче върху страницата. locked: не се затваря с Esc, защото вътре има нещо, което се вижда само веднъж. Второ Esc браузърът не дава да се спре, затова се отваря пак. */
	let { title, onclose, locked = false, children }: { title: string; onclose: () => void; locked?: boolean; children: Snippet } = $props();
	let box = $state<HTMLDialogElement>();
	$effect(() => {
		box?.showModal();
		// Каквото е отдолу, не се превърта.
		document.documentElement.style.overflow = 'hidden';
		return () => void (document.documentElement.style.overflow = '');
	});
</script>

<dialog bind:this={box} aria-label={title} oncancel={(e) => { e.preventDefault(); if (!locked) onclose(); }} onclose={() => (locked ? box?.showModal() : onclose())}>
	<div class="head"><h2>{title}</h2>{#if !locked}<button class="x" aria-label={t.user.close} onclick={onclose}><span aria-hidden="true">×</span></button>{/if}</div>
	{@render children()}
</dialog>

<style>
	dialog {
		width: min(560px, calc(100vw - 32px));
		max-width: none;
		max-height: calc(100dvh - 32px);
		padding: 24px;
		border: 0;
		border-radius: var(--radius-lg);
		background: var(--card);
		color: inherit;
		box-shadow: 0 24px 64px rgb(19 33 43 / 0.3);
	}
	dialog::backdrop {
		background: rgb(19 33 43 / 0.45);
	}
	.head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		margin-bottom: 14px;
	}
	h2 {
		margin: 0;
		font-size: 1.375rem;
		letter-spacing: -0.01em;
	}
	.x {
		flex: none;
		width: 44px;
		height: 44px;
		margin: -8px -10px -8px 0;
		border: 0;
		border-radius: 50%;
		background: none;
		color: var(--ink);
		font-size: 1.75rem;
		line-height: 1;
		cursor: pointer;
	}
	.x:hover {
		background: var(--tone-tint);
	}
</style>
