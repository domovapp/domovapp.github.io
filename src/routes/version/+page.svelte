<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { onMount } from 'svelte';
	import { api, ApiError, SERVER } from '#lib/store/remote.ts';
	import { session } from '#lib/store/session.svelte.ts';
	import { t } from '#lib/texts/index.ts';
	import Brand from '#lib/ui/Brand.svelte';
	import Avatar from '#lib/ui/Avatar.svelte';
	import CopyText from '#lib/ui/CopyText.svelte';
	import { news } from '#lib/ui/news.svelte.ts';
	import { applyUpdate, forceUpdate } from '#lib/ui/update.ts';
	import { parts, type View } from '#lib/ui/version.ts';

	/** Нова версия на сървъра (RG-112…RG-114). Докато сървърът се сменя, страницата пита и чака, а после се презарежда. */
	const v = t.version;
	const DOCKER = 'docker compose pull\ndocker compose up -d';
	let view = $state.raw<View | null>(null);
	let err = $state('');
	/** Отварянето на страницата само пита за нова версия (RG-167). */
	let checking = $state(true);
	/** Обновяването е почнало пред тази страница; от кога сървърът не отговаря. */
	let watching = $state(false);
	let gone = $state(0);
	let since = $state(0);
	let now = $state(Date.now());

	const busy = $derived(watching || !!view?.busy);
	const s = $derived(view?.state ?? null);
	const admin = $derived(!!session.me?.admin);
	const line = $derived(gone ? v.steps.gone : !s || s.step === 'asked' ? v.steps.asked : s.step === 'load' ? v.steps.load(s.percent) : s.step === 'back' ? v.steps.back : v.steps.install);
	const when = (iso: string) => new Date(iso).toLocaleString('bg-BG', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

	async function look(): Promise<void> {
		try {
			const x = await api<View>('GET', 'update');
			gone = 0;
			view = news.view = x;
			// Пред тази страница сървърът се смени: приложението минава на същата версия. Иначе опитва само веднъж.
			if (x.version !== __VERSION__ && !x.busy) return void (watching ? applyUpdate() : forceUpdate());
			watching = x.busy;
		} catch (e) {
			// Спрян сървър или прокси без сървър зад него е очакваното тук; друго се казва.
			const status = e instanceof ApiError ? e.status : 0;
			if (busy && (status === 0 || status >= 500)) gone ||= Date.now();
			else if (status !== 401) err = (e as Error).message;
		}
	}

	onMount(() => {
		if (!SERVER) return void goto(resolve('/start'));
		void look().then(opened);
		const timer = setInterval(() => {
			now = Date.now();
			if (busy && !document.hidden) void look();
		}, 2000);
		return () => clearInterval(timer);
	});

	async function act(path: string, body = {}) {
		err = '';
		try {
			view = news.view = { ...(await api<View>('POST', path, body)), admins: [] };
			return true;
		} catch (e) {
			err = (e as Error).message;
			return false;
		}
	}
	async function opened() {
		const x = await api<View>('POST', 'update/open').catch(() => null);
		if (x && !busy) view = news.view = x;
		checking = false;
	}
	async function check() {
		checking = true;
		await act('update/check');
		checking = false;
	}
	async function start() {
		watching = await act('update');
		since = Date.now();
	}
</script>

<svelte:head><title>{v.title} — Domovapp</title></svelte:head>

<div class="wrap narrow">
	<header class="spread top"><Brand /><a class="btn" href={resolve('/start')}>{v.back}</a><Avatar /></header>
	<h1 class="title">{v.title}</h1>
	{#if err}<p class="notice err" role="alert">{err}</p>{/if}
	{#if view}
		<div class="stack">
			{#if busy}
				<section class="card stack" aria-live="polite">
					<h2>{line}</h2>
					<progress max="100" value={!gone && s?.step === 'load' ? (s.percent ?? 0) : undefined} aria-label={line}></progress>
					<p class="muted">{v.stay}</p>
					{#if (gone && now - gone > 6 * 60_000) || (since && now - since > 25 * 60_000)}<p class="notice warn">{v.long}</p>{/if}
				</section>
			{:else}
				{#if s?.step === 'done'}<p class="notice" role="status">{v.done(s.to)}</p>{/if}
				{#if s?.step === 'failed'}
					<div class="notice err stack" role="alert">
						<p><strong>{v.failed}</strong> {s.error ?? ''}</p>
						<p>{v.kept(view.version)} {v.report}</p>
					</div>
				{/if}
				<section class="card stack">
					<h2>{view.next ? v.has(view.next.version) : v.now(view.version)}</h2>
					{#if view.next}<p class="muted">{v.now(view.version)}</p>{:else if view.checked && !view.offline}<p>{v.latest}</p>{/if}
					{#if view.next}
						{#if admin && view.way === 'installed'}
							<ul>{#each v.how as x (x)}<li>{x}</li>{/each}</ul>
							<p class="muted">{v.phones}</p>
							{#if view.trial}<p class="notice warn">{v.trial}</p>{/if}
							<div><button class="btn primary" onclick={start}>{s?.step === 'failed' ? v.again : v.go(view.next.version)}</button></div>
						{:else if admin && view.way === 'docker'}
							<p>{v.docker}</p>
							<pre>{DOCKER}</pre>
							<CopyText text={DOCKER} label={v.copy} />
							<p class="muted">{v.dockerNas}</p>
							<p class="muted">{v.phones}</p>
						{:else if admin}<p>{v.code}</p>
						{:else}<p>{v.admin(view.admins.join(', '))}</p>{/if}
					{/if}
					<p class="muted small" role="status">{#if checking}{v.checking}{:else}{view.offline ? v.offline : `${view.checked ? v.checked(when(view.checked)) : v.never} ${v.self}`}
						{#if admin && view.offline}<button class="btn small" onclick={check}>{v.check}</button>{/if}{/if}</p>
				</section>
			{/if}
			{#if view.next?.notes.length}
				<section class="card stack">
					<h2>{v.news}</h2>
					{#each view.next.notes as n (n.version)}
						<h3>{n.version} <span class="muted small">{n.date}</span></h3>
						<ul>{#each n.items as x (x)}<li>{#each parts(x) as y, i (i)}{#if y.bold}<strong>{y.text}</strong>{:else}{y.text}{/if}{/each}</li>{/each}</ul>
					{/each}
				</section>
			{/if}
			{#if admin && view.way === 'installed' && !busy}
				<section class="card stack">
					<label class="check"><input type="checkbox" checked={view.auto} onchange={(e) => void act('update/auto', { on: e.currentTarget.checked })} /> <strong>{v.auto}</strong></label>
					<p class="muted">{v.autoText}</p>
				</section>
			{/if}
		</div>
	{/if}
</div>

<style>
	.narrow {
		max-width: 760px;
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
	ul {
		margin: 0;
		padding-left: 22px;
		display: grid;
		gap: 8px;
	}
	progress {
		width: 100%;
		height: 10px;
		accent-color: var(--primary);
	}
	pre {
		margin: 0;
		padding: 10px 14px;
		overflow-x: auto;
		border-radius: var(--radius-md);
		background: var(--bg);
	}
	.check {
		display: flex;
		align-items: center;
		gap: 10px;
	}
</style>
