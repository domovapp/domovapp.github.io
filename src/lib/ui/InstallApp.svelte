<script lang="ts">
	import { asset } from '$app/paths';
	import { onMount } from 'svelte';
	import { t } from '../texts/index.ts';
	import { install, type Way } from './install.svelte.ts';

	/** always: на страницата за инсталиране не се скрива с „По-късно“ и казва и когато вече е сложено. */
	let { always = false }: { always?: boolean } = $props();
	const i = t.install;
	const KEY = 'domovapp.install';
	const REST = 30 * 864e5;

	let here = $state(false);
	let hidden = $state(false);
	const way = $derived<Way>(here ? install.way : 'none');
	const steps = $derived(way === 'iphone' ? i.iphone : way === 'android' ? i.android : null);
	const phone = $derived(way === 'iphone' || way === 'android' || (here && /Android/.test(navigator.userAgent)));

	onMount(() => {
		try {
			hidden = !always && Date.now() - Number(localStorage.getItem(KEY) ?? 0) < REST;
		} catch {
			// Без място или частен режим: просто се вижда.
		}
		here = true;
	});
	function later() {
		hidden = true;
		try {
			localStorage.setItem(KEY, String(Date.now()));
		} catch {
			// виж горе
		}
	}
</script>

{#if install.done}
	<p class="notice" role="status">{i.done}</p>
{:else if way === 'installed'}
	{#if always}<p class="notice">{i.has}</p>{/if}
{:else if way === 'inapp'}
	<p class="notice warn">{i.inapp}</p>
{:else if way === 'insecure'}
	<p class="notice warn">{i.insecure}</p>
{:else if way !== 'none' && !hidden && (phone || always)}
	<section class="card app" aria-label={i.title}>
		<img src={asset('brand/icon-192.png')} alt="" width="56" height="56" />
		<div class="say">
			<h2>{phone ? i.title : i.desk}</h2>
			<p class="muted">{i.lead}</p>
		</div>
		{#if steps}
			<ol>
				{#each steps as s, n (s)}
					<li><span class="no" aria-hidden="true">{n + 1}</span><span>{s}</span>
						{#if way === 'iphone' && n === 0}<svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true"><path d="M8 9H6.5A1.5 1.5 0 0 0 5 10.5v9A1.5 1.5 0 0 0 6.500 21h11a1.500 1.500 0 0 0 1.500-1.500v-9A1.500 1.500 0 0 0 17.500 9H16M12 15V3.500M8.500 6.500 12 3l3.500 3.500" /></svg>{/if}
					</li>
				{/each}
			</ol>
		{/if}
		<div class="row acts">
			{#if way === 'button'}<button class="btn primary" onclick={() => install.ask()}>{i.go}</button>{/if}
			{#if !always}<button class="btn" onclick={later}>{i.later}</button>{/if}
		</div>
	</section>
{/if}

<style>
	.app {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		gap: 14px 16px;
		align-items: center;
		text-align: left;
	}
	img {
		border-radius: 14px;
	}
	h2,
	p {
		margin: 0;
	}
	h2 {
		font-size: 1.125rem;
		line-height: 1.3;
	}
	ol,
	.acts {
		grid-column: 1 / -1;
	}
	ol {
		list-style: none;
		display: grid;
		gap: 10px;
		margin: 0;
		padding: 0;
	}
	li {
		display: flex;
		align-items: center;
		gap: 12px;
	}
	li > span:nth-child(2) {
		flex: 1;
		min-width: 0;
	}
	.no {
		flex: none;
		width: 30px;
		height: 30px;
		display: grid;
		place-items: center;
		border-radius: 50%;
		background: var(--tone-tint);
		color: var(--primary);
		font-weight: 700;
	}
	svg {
		flex: none;
		fill: none;
		stroke: var(--primary);
		stroke-width: 1.8;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.acts:empty {
		display: none;
	}
</style>
