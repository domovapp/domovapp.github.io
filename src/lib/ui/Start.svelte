<script lang="ts">
	import { goto } from '$app/navigation';
	import { asset, resolve } from '$app/paths';
	import { onMount } from 'svelte';
	import { readBackup, type ParsedBackup } from '#lib/store/backup.ts';
	import { getBook, listBooks, saveBook, setCurrentId, type StoredBook } from '#lib/store/db.ts';
	import { restoreFiles } from '#lib/store/files.ts';
	import { log } from '#lib/store/log.ts';
	import { SERVER } from '#lib/store/remote.ts';
	import { session } from '#lib/store/session.svelte.ts';
	import { t } from '#lib/texts/index.ts';
	import Icon from '#lib/site/Icon.svelte';
	import Brand from '#lib/ui/Brand.svelte';
	import Door from '#lib/ui/Door.svelte';
	import InstallApp from '#lib/ui/InstallApp.svelte';
	import { savedHouse } from '#lib/ui/door.ts';
	import { dateBg } from '#lib/ui/labels.ts';

	let books = $state<StoredBook[]>([]);
	let ready = $state(false);
	let error = $state('');
	let pending = $state.raw<ParsedBackup | null>(null);
	let replaces = $state(false);
	/** Първият екран (RG-107): който още няма нищо тук, избира дали създава сграда, или влиза в създадена. */
	let house = $state<string | null>(null);
	let choice = $state<'create' | 'join' | null>(null);
	const asks = $derived(!SERVER && ready && !books.length && !house && !choice);
	const creates = $derived(SERVER ? !!session.me?.manages : ready && (choice === 'create' || (books.length > 0 && !choice)));
	const joins = $derived(!SERVER && ready && (choice === 'join' || (!!house && !choice)));

	onMount(async () => {
		if (!SERVER) house = savedHouse();
		try {
			books = (await listBooks()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
		} catch (e) {
			error = SERVER ? (e as Error).message : 'Браузърът не позволява запис на данни (напр. частен режим). Отворете страницата в нормален прозорец.';
		}
		ready = true;
	});

	function open(id: string) {
		setCurrentId(id);
		goto(resolve('/app'));
	}

	async function pick(e: Event) {
		error = '';
		const file = (e.currentTarget as HTMLInputElement).files?.[0];
		if (!file) return;
		try {
			pending = await readBackup(file);
			replaces = !!(await getBook(pending.id));
		} catch (err) {
			error = (err as Error).message;
		}
	}

	async function restore() {
		if (!pending) return;
		try {
			await saveBook({ id: pending.id, name: pending.name, entries: pending.entries, people: pending.people, updatedAt: new Date().toISOString(), lastBackup: pending.exportedAt, backupEntries: pending.entries.length });
			if (pending.wanted.size) await restoreFiles(pending.id, pending.files, pending.wanted);
		} catch (e) {
			return void (error = (e as Error).message);
		}
		log('book', `Възстановена от архив „${pending.name}“, ${pending.entries.length} записа, архив от ${pending.exportedAt}`);
		open(pending.id);
	}
</script>

<div class="wrap">
	<header class="spread top"><Brand sub="Домова книга за всеки вход" />{#if !SERVER}<a class="btn" href={resolve('/demo')}>Виж демо</a>{/if}</header>

	{#if asks}
		<section class="stack">
			<h1 class="title">{t.first.title}</h1>
			<div class="choice">
				<button class="card pick" onclick={() => (choice = 'join')}><Icon name="user-circle" size={56} /><strong>{t.first.join}</strong><span class="muted">{t.first.joinText}</span></button>
				<button class="card pick" onclick={() => (choice = 'create')}><Icon name="buildings" size={56} /><strong>{t.first.create}</strong><span class="muted">{t.first.createText}</span></button>
			</div>
		</section>
	{/if}
	{#if joins}<Door bind:mine={house} />{/if}
	{#if creates}
	<section class="hero card">
		<div class="txt">
			<h1>Касата и сметките на входа, ясни за всички</h1>
			<p class="muted">
				{t.place.pitch}
			</p>
			<div class="row">
				<a class="btn primary" href={resolve('/new')}>Нова етажна собственост</a>
				<a class="btn" href={resolve('/import')}>Внеси данни</a>
				<label class="btn">Отвори архив<input type="file" accept=".json,.zip,application/json,application/zip" onchange={pick} hidden /></label>
			</div>
			{#if !SERVER}<p class="alone small">{t.first.alone} {t.first.aloneMore} <a href={resolve('/download')}>{t.first.get}</a></p>{/if}
		</div>
		<img src={asset('brand/photo-entrance.webp')} alt="" width="520" height="347" />
	</section>
	{:else if SERVER && ready && !books.length}
		<p class="notice">{t.user.none}</p>
	{/if}
	{#if !SERVER && ready && !asks}
		<div class="row other">
			{#if !books.length && !house}<button class="btn small" onclick={() => (choice = null)}>{t.first.back}</button>
			{:else if joins}<button class="btn small" onclick={() => (choice = 'create')}>{t.first.create}</button>
			{:else}<button class="btn small" onclick={() => (choice = 'join')}>{t.first.join}</button>{/if}
		</div>
	{/if}

	{#if error}<p class="notice err">{error}</p>{/if}
	<div class="install"><InstallApp /></div>

	{#if pending}
		<section class="card stack">
			<h2>Възстановяване от архив</h2>
			<p>
				„{pending.name}“, архив от {dateBg(pending.exportedAt)}: {pending.units} имота, {pending.expenses} разхода, {pending.payments} плащания{pending.wanted.size ? `, ${t.files.inArchive(pending.files.length, pending.wanted.size)}` : ''}.
			</p>
			{#if replaces}<p class="notice warn">{t.place.replaces}</p>{/if}
			<div class="row"><button class="btn primary" onclick={restore}>{replaces ? 'Замени и отвори' : 'Възстанови и отвори'}</button><button class="btn" onclick={() => (pending = null)}>Отказ</button></div>
		</section>
	{/if}

	{#if ready && books.length}
		<section class="stack">
			<h2>{t.place.mine}</h2>
			<ul class="books">
				{#each books as b (b.id)}
					<li class="card spread">
						<span><strong>{b.name}</strong><br /><span class="muted small">Последна промяна: {dateBg(b.updatedAt)}</span></span>
						<button class="btn primary" onclick={() => open(b.id)}>Отвори</button>
					</li>
				{/each}
			</ul>
		</section>
	{/if}

	<footer class="muted small">{#if !SERVER}<a href={resolve('/')}>{t.place.site}</a><br />{/if}Отворен код под лиценз AGPL-3.0. <a href="https://github.com/domovapp/domovapp.github.io">Кодът в GitHub</a></footer>
</div>

<style>
	.install:not(:empty) {
		margin-top: 16px;
	}
	.top {
		margin-bottom: 20px;
	}
	.choice {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(280px, 100%), 1fr));
		gap: 16px;
	}
	.pick {
		display: grid;
		gap: 10px;
		align-content: start;
		justify-items: start;
		padding: 24px;
		text-align: left;
		font: inherit;
		line-height: 1.5;
		color: inherit;
		cursor: pointer;
	}
	.pick strong {
		font-size: 1.375rem;
		line-height: 1.2;
	}
	.pick:hover {
		border-color: var(--primary);
	}
	.other {
		margin-top: 12px;
	}
	.hero .alone {
		margin: 16px 0 0;
		font-size: 0.875rem;
		color: var(--muted);
	}
	.hero {
		display: grid;
		grid-template-columns: 1.1fr 1fr;
		gap: 24px;
		align-items: center;
		padding: 28px;
	}
	.hero h1 {
		margin: 0 0 12px;
		font-size: 2.25rem;
		line-height: 1.1;
		letter-spacing: -1px;
	}
	.hero p {
		font-size: 1.0625rem;
		line-height: 1.5;
		margin: 0 0 20px;
	}
	.hero img {
		width: 100%;
		height: auto;
		border-radius: var(--radius-md);
	}
	h2 {
		margin: 28px 0 4px;
		font-size: 1.25rem;
	}
	.books {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 10px;
	}
	footer {
		margin-top: 32px;
		text-align: center;
	}
	footer a {
		color: var(--primary);
	}
	@media (max-width: 800px) {
		.hero {
			grid-template-columns: 1fr;
			padding: 20px;
		}
		.hero h1 {
			font-size: 1.75rem;
		}
	}
</style>
