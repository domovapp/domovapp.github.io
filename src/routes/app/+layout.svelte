<script lang="ts">
	import { afterNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import { todos, total, type Section } from '#lib/core/todos.ts';
	import { archive } from '#lib/store/archive.svelte.ts';
	import { downloadBackup } from '#lib/store/backup.ts';
	import { store } from '#lib/store/book.svelte.ts';
	import { currentId, onOtherTab } from '#lib/store/db.ts';
	import { log } from '#lib/store/log.ts';
	import { ApiError, SERVER } from '#lib/store/remote.ts';
	import { role } from '#lib/store/role.svelte.ts';
	import { waitingFor } from '#lib/store/waiting.svelte.ts';
	import { t } from '#lib/texts/index.ts';
	import { showTheme } from '#lib/ui/theme.ts';
	import Brand from '#lib/ui/Brand.svelte';
	import { todayIso } from '#lib/ui/labels.ts';
	import { iconBadge } from '#lib/ui/install.svelte.ts';
	import { ALL, refused } from '#lib/ui/launch.ts';
	import Pin from '#lib/ui/Pin.svelte';

	let { children } = $props();

	onMount(() => {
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
		{ href: '/app/bank', label: t.pay.tab },
		{ href: '/app/assembly', label: t.meet.tab },
		{ href: '/app/documents', label: t.docs.tab },
		{ href: '/app/issues', label: t.issues.tab },
		{ href: '/app/neighbors', label: t.folk.tab },
		{ href: '/app/report', label: 'Отчети' },
		{ href: '/app/table', label: 'Таблица' },
		{ href: '/app/history', label: 'История' },
		{ href: '/app/settings', label: 'Настройки' }
	] as const;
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

{#if store.loading}
	<p class="wrap muted">Зареждане…</p>
{:else if store.book}
	<div class={['wrap', !store.canEdit && 'ro']}>
		<a class="skip" href="#sadarzhanie">{t.nav.skip}</a>
		<header class="spread top">
			<div class="where"><Brand sub={store.book.settings.name} /><a class="btn small" href="{resolve('/start')}{ALL}">{t.place.all}</a></div>
			<nav aria-label="Раздели">
				{#each main as x (x.href)}
					<a href={resolve(x.href)} class={[active(x.href) && 'on']} aria-current={active(x.href) ? 'page' : undefined}>{x.label}{@render pin(todo(x.href))}</a>
				{/each}
				<div class="more">
					<button class={[current && 'on']} aria-expanded={open} aria-haspopup="true" onclick={() => (open = !open)}>{current?.label ?? t.nav.more}{@render pin(inMore)} <span aria-hidden="true">▾</span></button>
					{#if open}
						<div class="menu">{#each more as x (x.href)}<a href={resolve(x.href)} class={[active(x.href) && 'on']} aria-current={active(x.href) ? 'page' : undefined}>{x.label}{@render pin(todo(x.href))}</a>{/each}</div>
					{/if}
				</div>
			</nav>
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
		margin-bottom: 18px;
	}
	.where {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 8px 16px;
	}
	nav {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
		background: #fff;
		border: 1px solid var(--line);
		border-radius: 999px;
		padding: 4px;
	}
	nav a {
		padding: 7px 14px;
		border-radius: 999px;
		color: var(--ink);
		text-decoration: none;
		font-size: 0.875rem;
		font-weight: 500;
	}
	nav a.on,
	.more button.on {
		background: var(--primary);
		color: #fff;
	}
	.more {
		position: relative;
	}
	.more button {
		padding: 7px 14px;
		border: 0;
		border-radius: 999px;
		background: none;
		font-size: 0.875rem;
		font-weight: 500;
		cursor: pointer;
	}
	.menu {
		position: absolute;
		z-index: 15;
		top: calc(100% + 8px);
		right: 0;
		display: grid;
		gap: 2px;
		min-width: 180px;
		padding: 8px;
		border: 1px solid var(--line);
		border-radius: var(--radius-md);
		background: #fff;
		box-shadow: 0 12px 32px rgb(19 33 43 / 0.16);
	}
	.menu a {
		padding: 10px 14px;
	}
	.bk {
		margin-bottom: 16px;
	}
	@media (max-width: 700px) {
		.where {
			width: 100%;
		}
		nav {
			border-radius: var(--radius-md);
			width: 100%;
		}
		nav a,
		.more button {
			padding: 8px 10px;
		}
	}
</style>
