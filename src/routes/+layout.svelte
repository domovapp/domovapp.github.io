<script lang="ts">
	import '@fontsource-variable/onest';
	import '../app.css';
	import favicon from '#lib/assets/favicon.svg';
	import { HOME, link, onSite } from '#lib/site/pages.ts';
	import type { LayoutProps } from './$types';

	import { onMount } from 'svelte';
	import { afterNavigate, beforeNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page, updated } from '$app/state';
	import { flushLog, log, trimLog } from '#lib/store/log.ts';
	import { SERVER, whenExpired, whenOther } from '#lib/store/remote.ts';
	import { session } from '#lib/store/session.svelte.ts';
	import { t } from '#lib/texts/index.ts';
	import '#lib/ui/install.svelte.ts';
	import { applyUpdate, forceUpdate } from '#lib/ui/update.ts';
	import Brand from '#lib/ui/Brand.svelte';
	import UserBar from '#lib/ui/UserBar.svelte';

	let { children }: LayoutProps = $props();

	// Технически лог (RG-56): само пътят на страницата, без номера и имена в адреса.
	const atLogin = $derived(page.url.pathname.startsWith(resolve('/login')));
	/** Страница на сайта, а не на приложението: там не се пише лог. */
	const site = (path: string) => !SERVER && onSite(path);
	const head = $derived(page.data.head);
	const address = $derived(HOME + (head?.at ? link(head.at) : page.url.pathname));
	const atHome = $derived(page.url.pathname.startsWith(resolve('/home')));
	$effect(() => {
		if (!SERVER || !session.ready || session.down) return;
		if (!session.me && !atLogin) goto(resolve('/login'));
		else if (session.me && atLogin && !location.hash && !session.opening) goto(resolve('/start'));
		// Съсед без друга роля отива направо при своята сметка, а сгради създава само който управлява (RG-109).
		else if (session.me && !session.me.manages) {
			const at = (p: '/' | '/start' | '/new' | '/import' | '/phone' | '/version') => (p === '/' || p === '/start' ? page.url.pathname === resolve(p) : page.url.pathname.startsWith(resolve(p)));
			const build = at('/new') || at('/import') || at('/phone') || at('/version');
			if (session.me.resident && (build || at('/') || at('/start'))) goto(resolve('/home'));
			else if (build) goto(resolve('/start'));
		}
	});
	/** Телефонът държи приложението заспало с часове и часовникът му спира: пита се и при всяко връщане в него (RG-115). */
	let asked = 0;
	function fresh(sure = false) {
		if (updated.current || (!sure && (document.hidden || Date.now() - asked < 10_000))) return;
		asked = Date.now();
		updated.check().catch(() => {});
	}
	onMount(async () => {
		// Приложението се отваря от запазеното и може да е старо: пита се веднага, а не чак след десет минути.
		fresh();
		if (SERVER) {
			whenOther((must) => (must ? forceUpdate() : fresh(true)));
			whenExpired(() => session.gone());
			await session.load();
			flushLog();
		}
	});
	// Спрян сървър: пита се, докато тръгне, и човекът остава там, където е искал да отиде.
	$effect(() => {
		if (!session.down) return;
		const timer = setInterval(() => void (document.hidden || session.load()), 3000);
		return () => clearInterval(timer);
	});
	// Сайтът е винаги от последната версия, а приложението — от запазената. От едното в другото се минава с ново зареждане, за да не се смесят.
	beforeNavigate(({ from, to, willUnload, cancel }) => {
		if (SERVER || willUnload || !from || !to || site(from.url.pathname) === site(to.url.pathname)) return;
		cancel();
		location.href = to.url.href;
	});
	let going = $state(false);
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

<svelte:document onvisibilitychange={() => fresh()} />
<svelte:window onerror={onerror} onunhandledrejection={(e) => failed(e.reason)} />

<svelte:head>
	<link rel="icon" href={favicon} />
	<title>{head?.title ?? 'Domovapp — домова книга за всеки вход'}</title>
	<meta name="description" content={head?.description ?? t.about} />
	<meta property="og:title" content={head?.title ?? 'Domovapp — домова книга за всеки вход'} />
	<meta property="og:description" content={head?.description ?? t.about} />
	{#if head}
		<link rel="canonical" href={address} />
		<meta property="og:url" content={address} />
	{/if}
</svelte:head>

{#if updated.current}
	<p class="update"><span>{t.version.banner}</span><button class="btn small" disabled={going} onclick={() => { going = true; void applyUpdate(); }}>{going ? t.version.bannerGo : t.version.bannerButton}</button></p>
{/if}
{#if !session.ready}
	<p class="wrap muted">{t.login.loading}</p>
{:else if session.down}
	<div class="wrap down"><Brand /><section class="card stack" role="status"><h1>{t.version.down}</h1><p>{t.version.downText}</p><p class="muted">{t.version.downWait}</p></section></div>
{:else if !SERVER || session.me || atLogin}
	{#if SERVER && !atLogin && !atHome}<UserBar />{/if}
	{@render children()}
{/if}

<style>
	.down {
		max-width: 560px;
	}
	.down section {
		margin-top: 18px;
	}
	.down h1 {
		margin: 0;
		font-size: 1.375rem;
	}
	.down p {
		margin: 0;
	}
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
