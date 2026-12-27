<script lang="ts">
	import { resolve } from '$app/paths';
	import { onMount } from 'svelte';
	import { SERVER } from '#lib/store/remote.ts';
	import { session } from '#lib/store/session.svelte.ts';
	import { t } from '#lib/texts/index.ts';
	import Brand from '#lib/ui/Brand.svelte';
	import Avatar from '#lib/ui/Avatar.svelte';
	import InstallApp from '#lib/ui/InstallApp.svelte';
	import Qr from '#lib/ui/Qr.svelte';

	const p = t.phone;
	const GUIDE = 'https://github.com/domovapp/domovapp.github.io/blob/main/docs/server.md#достъп-отвън';
	/** Адресът, до който телефонът стига и от който може да инсталира. */
	const url = $derived(session.url?.startsWith('https://') ? session.url : location.protocol === 'https:' ? location.origin : null);
	const temporary = $derived(!!url && new URL(url).hostname.endsWith('.trycloudflare.com'));
	const onPhone = /iPhone|iPad|Android/.test(navigator.userAgent);

	// Пробата рестартира сървъра с новия адрес: страницата го хваща сама.
	onMount(() => {
		if (!SERVER) return;
		const timer = setInterval(() => void (document.hidden || session.load()), 4000);
		return () => clearInterval(timer);
	});
</script>

<svelte:head><title>{p.title} — Domovapp</title></svelte:head>

<div class="wrap narrow">
	<header class="spread top"><Brand /><a class="btn" href={resolve('/start')}>{p.back}</a><Avatar /></header>
	<h1 class="title">{p.title}</h1>
	<div class="stack">
		{#if onPhone}<InstallApp always />{/if}
		{#if !SERVER}
			<section class="card stack">
				<p>{p.personal}</p>
				<p class="muted">{p.personalHow}</p>
				<div class="row"><a class="btn primary" href={resolve('/download')}>{p.get}</a></div>
			</section>
		{:else if url}
			<section class="card code">
				<Qr text="{url}/login#upravitel" label={p.scan} size={220} />
				<div class="stack">
					<h2>{p.scan}</h2>
					<ol>{#each p.steps as s (s)}<li>{s}</li>{/each}</ol>
					<p class="muted small addr">{url}</p>
				</div>
			</section>
			{#if temporary}<p class="notice warn">{p.temporary}</p>{/if}
			<p class="muted">{p.folk}</p>
		{:else}
			<section class="card stack">
				<h2>{p.none}</h2>
				<p>{p.why}</p>
				<h3>{p.how}</h3>
				<ol>{#each p.windows as s (s)}<li>{s}</li>{/each}</ol>
				<p class="muted small">{p.linux}</p>
				<p class="muted" role="status">{p.waiting}</p>
			</section>
			<section class="card stack">
				<h3>{p.steady}</h3>
				<p>{p.steadyText}</p>
				<div><a class="btn" href={GUIDE}>{p.steadyLink}</a></div>
			</section>
		{/if}
	</div>
</div>

<style>
	.narrow {
		max-width: 860px;
	}
	.top {
		margin-bottom: 18px;
	}
	h1 {
		margin-bottom: 16px;
	}
	h2,
	h3,
	p {
		margin: 0;
	}
	h2 {
		font-size: 1.25rem;
	}
	h3 {
		font-size: 1rem;
	}
	ol {
		margin: 0;
		padding-left: 22px;
		display: grid;
		gap: 8px;
	}
	.code {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		gap: 24px;
		align-items: center;
	}
	.addr {
		overflow-wrap: anywhere;
	}
	@media (max-width: 620px) {
		.code {
			grid-template-columns: 1fr;
			justify-items: center;
		}
	}
</style>
