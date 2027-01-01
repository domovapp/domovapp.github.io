<script lang="ts">
	import { onMount } from 'svelte';
	import { pushBind, pushOn, pushState } from '../store/push.ts';
	import { api } from '../store/remote.ts';
	import { t } from '../texts/index.ts';
	import { install } from './install.svelte.ts';

	/** Пита на първия екран, защото в „Профил“ никой не търси известия (RG-177). icon: само в приложението от иконата. */
	let { key = '', lead, icon = false }: { key?: string; lead: string; icon?: boolean } = $props();
	const a = t.ask.push;
	const KEY = 'domovapp.push';
	const REST = 30 * 864e5;
	let step = $state<'' | 'ask' | 'busy' | 'on' | 'denied'>('');
	let err = $state('');

	onMount(async () => {
		const now = await pushState().catch(() => 'none' as const);
		if (now === 'on') return void pushBind().catch(() => undefined);
		if (now !== 'off' || (icon ? install.way !== 'installed' : install.offered)) return;
		try {
			if (Date.now() - Number(localStorage.getItem(KEY) ?? 0) < REST) return;
		} catch {
			// Без място или частен режим: просто се пита.
		}
		step = 'ask';
	});
	async function yes() {
		err = '';
		step = 'busy';
		try {
			step = (await pushOn(key || (await api<{ push: string }>('GET', 'home')).push)) === 'on' ? 'on' : 'denied';
		} catch (e) {
			err = (e as Error).message;
			step = 'ask';
		}
	}
	function later() {
		step = '';
		try {
			localStorage.setItem(KEY, String(Date.now()));
		} catch {
			// виж горе
		}
	}
</script>

{#if step === 'on'}
	<p class="notice" role="status">{t.home.me.pushDone}</p>
{:else if step === 'denied'}
	<p class="notice warn" role="alert">{t.home.me.pushDenied}</p>
{:else if step}
	<section class="card ask" aria-label={a.title}>
		<svg viewBox="0 0 24 24" width="40" height="40" aria-hidden="true"><path d="M6 17V11a6 6 0 0 1 12 0v6l2 2H4zM10 21.5h4" /></svg>
		<div class="say">
			<h2>{a.title}</h2>
			<p class="muted">{lead}</p>
		</div>
		{#if err}<p class="notice err wide" role="alert">{err}</p>{/if}
		<div class="row wide"><button class="btn primary" disabled={step === 'busy'} onclick={yes}>{a.yes}</button><button class="btn" onclick={later}>{a.later}</button></div>
	</section>
{/if}

<style>
	.ask {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		gap: 14px 16px;
		align-items: center;
	}
	svg {
		fill: none;
		stroke: var(--primary);
		stroke-width: 1.7;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	h2,
	p {
		margin: 0;
	}
	h2 {
		font-size: 1.125rem;
		line-height: 1.3;
	}
	.wide {
		grid-column: 1 / -1;
	}
</style>
