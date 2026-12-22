<script lang="ts">
	import '@fontsource-variable/onest';
	import '../app.css';
	import favicon from '#lib/assets/favicon.svg';
	import type { LayoutProps } from './$types';

	import { onMount } from 'svelte';
	import { afterNavigate } from '$app/navigation';
	import { updated } from '$app/state';
	import { log, trimLog } from '#lib/store/log.ts';
	import { applyUpdate } from '#lib/ui/update.ts';

	let { children }: LayoutProps = $props();

	// Технически лог (RG-56): само пътят на страницата, без номера и имена в адреса.
	onMount(() => {
		log('app', `Отворено приложение, версия ${__VERSION__}, ${navigator.userAgent}`);
		trimLog();
	});
	afterNavigate(({ to }) => to && log('page', `Страница ${to.url.pathname}`));
	const onerror = (e: Event | string) => failed(e instanceof ErrorEvent ? (e.error ?? e.message) : String(e));
	const failed = (e: unknown) => log('error', e instanceof Error ? `${e.name}: ${e.message}\n${e.stack ?? ''}` : String(e));
</script>

<svelte:window onerror={onerror} onunhandledrejection={(e) => failed(e.reason)} />

<svelte:head>
	<link rel="icon" href={favicon} />
	<title>Domovapp — домова книга за всеки вход</title>
</svelte:head>

{#if updated.current}
	<p class="update"><span>Има нова версия на Domovapp.</span><button class="btn small" onclick={applyUpdate}>Обнови</button></p>
{/if}
{@render children()}

<style>
	.update {
		position: fixed;
		z-index: 20;
		inset: auto 16px 16px auto;
		display: flex;
		align-items: center;
		gap: 12px;
		margin: 0;
		padding: 10px 14px;
		border-radius: var(--radius-md);
		background: var(--ink);
		color: #fff;
		font-size: 14px;
	}
	.update .btn {
		color: var(--ink);
	}
</style>
