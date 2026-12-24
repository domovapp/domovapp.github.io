<script lang="ts">
	import '@fontsource-variable/onest';
	import '../app.css';
	import favicon from '#lib/assets/favicon.svg';
	import { HOME, link, PAGES } from '#lib/site/pages.ts';
	import type { LayoutProps } from './$types';

	import { onMount } from 'svelte';
	import { afterNavigate, beforeNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page, updated } from '$app/state';
	import { flushLog, log, trimLog } from '#lib/store/log.ts';
	import { SERVER, whenExpired } from '#lib/store/remote.ts';
	import { session } from '#lib/store/session.svelte.ts';
	import { t } from '#lib/texts/index.ts';
	import '#lib/ui/install.svelte.ts';
	import { applyUpdate } from '#lib/ui/update.ts';
	import UserBar from '#lib/ui/UserBar.svelte';

	let { children }: LayoutProps = $props();

	// Технически лог (RG-56): само пътят на страницата, без номера и имена в адреса.
	const atLogin = $derived(page.url.pathname.startsWith(resolve('/login')));
	/** Страница на сайта, а не на приложението: там не се пише лог. */
	const site = (path: string) => !SERVER && PAGES.some((p) => link(p) === path);
	const head = $derived(page.data.head);
	const atHome = $derived(page.url.pathname.startsWith(resolve('/home')));
	$effect(() => {
		if (!SERVER || !session.ready) return;
		if (!session.me && !atLogin) goto(resolve('/login'));
		else if (session.me && atLogin && !location.hash && !session.opening) goto(resolve('/start'));
		// Съсед без друга роля отива направо при своята сметка, а сгради създава само който управлява (RG-109).
		else if (session.me && !session.me.manages) {
			const at = (p: '/' | '/start' | '/new' | '/import' | '/phone') => (p === '/' || p === '/start' ? page.url.pathname === resolve(p) : page.url.pathname.startsWith(resolve(p)));
			const build = at('/new') || at('/import') || at('/phone');
			if (session.me.resident && (build || at('/') || at('/start'))) goto(resolve('/home'));
			else if (build) goto(resolve('/start'));
		}
	});
	onMount(async () => {
		// Приложението се отваря от запазеното и може да е старо: пита се веднага, а не чак след десет минути.
		updated.check().catch(() => {});
		if (SERVER) {
			whenExpired(() => session.gone());
			await session.load();
			flushLog();
		}
	});
	// Сайтът е винаги от последната версия, а приложението — от запазената. От едното в другото се минава с ново зареждане, за да не се смесят.
	beforeNavigate(({ from, to, willUnload, cancel }) => {
		if (SERVER || willUnload || !from || !to || site(from.url.pathname) === site(to.url.pathname)) return;
		cancel();
		location.href = to.url.href;
	});
	let opened = false;
	afterNavigate(({ to }) => {
		if (!to || site(to.url.pathname)) return;
		if (!opened) {
			opened = true;
			log('app', `Отворено приложение, версия ${__VERSION__}, ${navigator.userAgent}`);
			trimLog();
		}
		log('page', `Страница ${to.url.pathname}`);
	});
	const onerror = (e: Event | string) => failed(e instanceof ErrorEvent ? (e.error ?? e.message) : String(e));
	const failed = (e: unknown) => log('error', e instanceof Error ? `${e.name}: ${e.message}\n${e.stack ?? ''}` : String(e));
</script>

<svelte:window onerror={onerror} onunhandledrejection={(e) => failed(e.reason)} />

<svelte:head>
	<link rel="icon" href={favicon} />
	<title>{head?.title ?? 'Domovapp — домова книга за всеки вход'}</title>
	<meta name="description" content={head?.description ?? t.about} />
	<meta property="og:title" content={head?.title ?? 'Domovapp — домова книга за всеки вход'} />
	<meta property="og:description" content={head?.description ?? t.about} />
	{#if head}
		<link rel="canonical" href="{HOME}{page.url.pathname}" />
		<meta property="og:url" content="{HOME}{page.url.pathname}" />
	{/if}
</svelte:head>

{#if updated.current}
	<p class="update"><span>Има нова версия на Domovapp.</span><button class="btn small" onclick={applyUpdate}>Обнови</button></p>
{/if}
{#if !session.ready}
	<p class="wrap muted">{t.login.loading}</p>
{:else if !SERVER || session.me || atLogin}
	{#if SERVER && !atLogin && !atHome}<UserBar />{/if}
	{@render children()}
{/if}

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
		font-size: 0.875rem;
	}
	.update .btn {
		color: var(--ink);
	}
</style>
