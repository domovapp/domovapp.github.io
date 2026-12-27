<script lang="ts">
	import { afterNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import { todos, total, type Section } from '#lib/core/todos.ts';
	import { archive } from '#lib/store/archive.svelte.ts';
	import { downloadBackup } from '#lib/store/backup.ts';
	import { store } from '#lib/store/book.svelte.ts';
	import { currentId, onOtherTab, setCurrentId } from '#lib/store/db.ts';
	import { DEMO } from '#lib/store/demo.ts';
	import { log } from '#lib/store/log.ts';
	import { ApiError, SERVER } from '#lib/store/remote.ts';
	import { role } from '#lib/store/role.svelte.ts';
	import { waitingFor } from '#lib/store/waiting.svelte.ts';
	import { t } from '#lib/texts/index.ts';
	import { showTheme } from '#lib/ui/theme.ts';
	import Icon from '#lib/site/Icon.svelte';
	import type { IconName } from '#lib/site/icons.ts';
	import Brand from '#lib/ui/Brand.svelte';
	import Avatar from '#lib/ui/Avatar.svelte';
	import DemoBar from '#lib/ui/DemoBar.svelte';
	import { todayIso } from '#lib/ui/labels.ts';
	import { iconBadge } from '#lib/ui/install.svelte.ts';
	import { ALL, refused } from '#lib/ui/launch.ts';
	import Pin from '#lib/ui/Pin.svelte';

	let { children } = $props();

	onMount(() => {
		// Връзката „/app?demo“ отваря измисления вход и от чужд сайт или код (RG-168).
		if (!SERVER && page.url.searchParams.has('demo')) setCurrentId(DEMO);
		const id = currentId();
		// Към списъка, а не към „/start“: иначе същата сграда би се отваряла и отказвала безкрай.
		const back = (text: string) => {
			if (text) refused(text);
			void goto(resolve('/start') + ALL, { replaceState: true });
		};
		store.load(id).then(
			(found) => void (found || (id ? back(t.place.gone) : goto(resolve('/start'), { replaceState: true }))),
			// Изтекъл вход: страницата за вход го казва сама.
			(e: Error) => back(e instanceof ApiError && e.status === 401 ? '' : e.message)
		);
		return onOtherTab((id) => store.refresh(id));
	});

	$effect(() => showTheme(store.book?.settings.theme));
	$effect(() => () => showTheme());

	/** Докато се записва, второ натискане (двоен клик) не прави нищо. */
	function guard(e: Event) {
		if (!store.saving) return;
		e.preventDefault();
		e.stopPropagation();
	}

	const main = [
		{ href: '/app', label: 'Табло' },
		{ href: '/app/units', label: 'Имоти' },
		{ href: '/app/expenses', label: 'Сметки' },
		{ href: '/app/payments', label: 'Плащания' },
		{ href: '/app/news', label: t.news.tab }
	] as const;
	const rest = [
		{ href: '/app/bank', label: t.pay.tab, icon: 'bank' },
		{ href: '/app/assembly', label: t.meet.tab, icon: 'gavel' },
		{ href: '/app/documents', label: t.docs.tab, icon: 'folder-open' },
		{ href: '/app/issues', label: t.issues.tab, icon: 'wrench' },
		{ href: '/app/neighbors', label: t.folk.tab, icon: 'users-three' },
		{ href: '/app/report', label: 'Отчети', icon: 'chart-bar' },
		{ href: '/app/table', label: 'Таблица', icon: 'table' },
		{ href: '/app/history', label: 'История', icon: 'clock-counter-clockwise' },
		{ href: '/app/settings', label: 'Настройки', icon: 'sliders-horizontal' }
	] as const satisfies ReadonlyArray<{ href: string; label: string; icon: IconName }>;
	const more = $derived(rest.filter((x) => (x.href !== '/app/bank' || store.book?.settings.pay?.on) && (x.href !== '/app/neighbors' || SERVER)));
	/** Разделът от „Още“, който е отворен, се вижда и отвън. */
	const current = $derived(more.find((x) => active(x.href)));
	let open = $state(false);
	const look = () => void (store.canEdit && waitingFor.load(store.rec?.id));
	afterNavigate(() => {
		open = false;
		look();
	});
	$effect(look);
	/** Колко неща чакат във всеки раздел (RG-162). Само за който може да ги свърши. */
	const counts = $derived(store.book && store.canEdit ? todos(store.book, todayIso(), { asks: waitingFor.asks, bills: waitingFor.bills, handover: store.rec?.passing?.me === 'to' }) : null);
	const todo = (href: string) => counts?.[href.slice(5) as Section] ?? 0;
	$effect(() => iconBadge(counts ? total(counts) : 0));
	const inMore = $derived(more.reduce((s, x) => s + todo(x.href), 0));
	const active = (href: string) => {
		const p = page.url.pathname.replace(/\/$/, '');
		const h = resolve(href as '/app');
		return href === '/app' ? p === h : p.startsWith(h);
	};

	function leave() {
		log('role', 'Изход от режим „Администратор“');
		role.admin = false;
	}
	async function backup() {
		if (!store.rec) return;
		await downloadBackup(store.rec);
		await store.markBackup();
	}
</script>

<svelte:document onvisibilitychange={() => document.hidden || look()} />
<svelte:window onclickcapture={guard} onsubmitcapture={guard} onkeydown={(e) => e.key === 'Escape' && (open = false)} onclick={(e) => { if (open && !(e.target as Element).closest('.more')) open = false; }} />

{#snippet pin(n?: number)}{#if n}<Pin {n} text={t.pin.waits(n)} />{/if}{/snippet}

{#if store.demo}<DemoBar />{/if}
{#if store.loading}
	<p class="wrap muted">Зареждане…</p>
{:else if store.book}
	<div class={['wrap', !store.canEdit && 'ro']}>
		<a class="skip" href="#sadarzhanie">{t.nav.skip}</a>
		<header class="spread top">
			<div class="where"><Brand sub={store.book.settings.name} href={store.demo ? resolve('/app') : undefined} />{#if !store.demo}<a class="btn small all" href="{resolve('/start')}{ALL}" title={t.place.all}><Icon name="buildings" size={22} /><span>{t.place.all}</span></a>{/if}</div>
			<nav aria-label="Раздели">
				{#each main as x (x.href)}
					<a href={resolve(x.href)} class={[active(x.href) && 'on']} aria-current={active(x.href) ? 'page' : undefined}>{x.label}{@render pin(todo(x.href))}</a>
				{/each}
				<div class="more">
					<button class={['tab', current && 'on']} aria-expanded={open} aria-haspopup="true" onclick={() => (open = !open)}>{current?.label ?? t.nav.more}{@render pin(inMore)} <span aria-hidden="true">▾</span></button>
					{#if open}
						<button class="veil" aria-hidden="true" tabindex="-1" onclick={() => (open = false)}></button>
						<div class="menu">{#each more as x (x.href)}<a href={resolve(x.href)} class={[active(x.href) && 'on']} aria-current={active(x.href) ? 'page' : undefined}><Icon name={x.icon} size={26} />{x.label}{@render pin(todo(x.href))}</a>{/each}</div>
					{/if}
				</div>
			</nav>
			<Avatar />
		</header>
		{#if store.rec?.role === 'auditor'}<p class="notice bk">{t.sync.readOnly}</p>{/if}
		{#if store.rec?.passing?.me === 'to'}<div class="notice warn spread bk"><strong>{t.hand.banner}</strong><a class="btn small primary" href="{resolve('/app/settings')}#predavane">{t.hand.bannerGo}</a></div>{/if}
		{#if role.admin && !active('/app/table')}
			<div class="notice warn spread bk"><span>Режим „Администратор“: приключените месеци не са заключени за вас.</span><button class="btn small" onclick={leave}>Изход от режима</button></div>
		{/if}
		{#if archive.state === 'ask'}
			<div class="notice warn spread bk">
				<span>Автоматичният архив чака разрешение за папка „{archive.folderName}“. Браузърът пита пак след всяко затваряне.</span>
				<button class="btn small" onclick={() => store.rec && archive.resume(store.rec)}>Продължи архива</button>
			</div>
		{:else if archive.state === 'error'}
			<div class="notice err spread bk">
				<span>{archive.error}</span>
				<span class="row"><button class="btn small" onclick={() => store.rec && archive.choose(store.rec)}>Избери папка</button><button class="btn small" onclick={backup}>Изтегли архив</button></span>
			</div>
		{:else if store.needsBackup}
			<div class="notice warn spread bk">
				<span>Данните са само в този браузър. Изтеглете архив, за да не се загубят при почистване на браузъра.{#if archive.supported}{' '}Или <a href={resolve('/app/settings')}>включете автоматичен архив</a>.{/if}</span>
				<button class="btn small" onclick={backup}>Изтегли архив</button>
			</div>
		{/if}
		<main id="sadarzhanie" tabindex="-1">{@render children()}</main>
	</div>
{/if}

<style>
	/* Вижда се само с клавиатура: прескача менюто. */
	.skip {
		position: absolute;
		z-index: 30;
		top: -100px;
		left: 12px;
		padding: 10px 14px;
		border-radius: var(--radius-md);
		background: var(--ink);
		color: #fff;
	}
	.skip:focus {
		top: 12px;
	}
	main:focus {
		outline: none;
	}
	.top {
		gap: 12px 16px;
		margin-bottom: 18px;
	}
	.where {
		display: flex;
		align-items: center;
		gap: 8px 16px;
		min-width: 0;
	}
	.all {
		flex: none;
		min-height: 40px;
		padding: 6px 14px;
	}
	nav {
		display: flex;
		flex-wrap: wrap;
		gap: 2px;
		margin-left: auto;
		padding: 5px;
		border-radius: 999px;
		background: #fff;
		box-shadow: 0 1px 2px rgb(19 33 43 / 0.06), 0 6px 20px rgb(19 33 43 / 0.07);
	}
	nav a,
	.tab {
		display: inline-flex;
		align-items: center;
		min-height: 40px;
		padding: 6px 15px;
		border: 0;
		border-radius: 999px;
		background: none;
		color: var(--ink);
		font-size: 0.9375rem;
		font-weight: 600;
		text-decoration: none;
		cursor: pointer;
	}
	nav a:hover,
	.tab:hover {
		background: var(--tone-tint);
	}
	nav a.on,
	.tab.on {
		background: var(--primary);
		color: #fff;
	}
	.more {
		position: relative;
	}
	.tab {
		gap: 4px;
	}
	/* Същото като менюто зад кръгчето: едри редове с икона. */
	.menu {
		position: absolute;
		z-index: 25;
		top: calc(100% + 12px);
		right: 0;
		display: grid;
		gap: 2px;
		width: min(280px, calc(100vw - 40px));
		max-height: calc(100dvh - 120px);
		overflow: auto;
		padding: 8px;
		border: 1px solid var(--line);
		border-radius: var(--radius-lg);
		background: #fff;
		box-shadow: 0 18px 48px rgb(19 33 43 / 0.2);
	}
	.menu a {
		gap: 14px;
		min-height: 48px;
		padding: 8px 14px;
		border-radius: var(--radius-md);
		font-size: 1rem;
	}
	.menu a :global(.pin) {
		margin-left: auto;
	}
	.menu a.on {
		--i-line: #fff;
		--i-tone: var(--tone-line);
	}
	.bk {
		margin-bottom: 16px;
	}
	/* На телефон менюто идва отдолу, където е палецът, а останалото потъмнява. */
	.veil {
		display: none;
	}
	@media (max-width: 640px) {
		.veil {
			position: fixed;
			z-index: 24;
			inset: 0;
			display: block;
			padding: 0;
			border: 0;
			border-radius: 0;
			background: rgb(19 33 43 / 0.45);
		}
		.menu {
			position: fixed;
			inset: auto 0 0;
			width: auto;
			max-height: 86dvh;
			padding: 14px 14px max(14px, env(safe-area-inset-bottom));
			border: 0;
			border-radius: var(--radius-lg) var(--radius-lg) 0 0;
			transform-origin: 50% 100%;
		}
	}
	/* Менюто е на свой ред под логото и кръгчето. */
	@media (max-width: 1080px) {
		.where {
			flex: 1;
			justify-content: space-between;
		}
		nav {
			order: 3;
			width: 100%;
			margin-left: 0;
			border-radius: 26px;
		}
	}
	@media (max-width: 350px) {
		nav a,
		.tab {
			font-size: 0.8125rem;
		}
	}
	@media (max-width: 640px) {
		nav {
			display: grid;
			/* Три в ред, а при едър шрифт — два: имената на разделите не се режат. */
			grid-template-columns: repeat(auto-fit, minmax(max(5.4rem, 30%), 1fr));
			border-radius: var(--radius-lg);
		}
		nav a,
		.tab {
			justify-content: center;
			width: 100%;
			position: relative;
			min-height: 44px;
			padding: 6px 4px;
			border-radius: var(--radius-md);
		}
		/* Значката е в ъгъла на раздела, за да не измества името му. */
		nav > a :global(.pin),
		.tab :global(.pin) {
			position: absolute;
			top: 1px;
			right: 3px;
		}
		.menu a {
			justify-content: flex-start;
			min-height: 50px;
			padding: 8px 14px;
			font-size: 1.0625rem;
		}
		.all {
			width: 46px;
			height: 46px;
			padding: 0;
			border-radius: 50%;
		}
		.all span {
			position: absolute;
			width: 1px;
			height: 1px;
			overflow: hidden;
			clip-path: inset(50%);
		}
	}
</style>
