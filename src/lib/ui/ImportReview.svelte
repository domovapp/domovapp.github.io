<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import { formatEur } from '../core/money.ts';
	import { newId } from '../core/ops.ts';
	import { toEntries } from '../core/setup.ts';
	import { isFresh } from '../import/merge.ts';
	import { downloadBackup } from '../store/backup.ts';
	import { createBook, store } from '../store/book.svelte.ts';
	import { currentId, listBooks, type StoredBook } from '../store/db.ts';
	import { log } from '../store/log.ts';
	import { SERVER } from '../store/remote.ts';
	import { t } from '../texts/index.ts';
	import Build from './review/Build.svelte';
	import Changes from './review/Changes.svelte';
	import Check from './review/Check.svelte';
	import { Review } from './review/state.svelte.ts';

	interface Props {
		r: Review;
		/** Затваря файла: друг файл или отказ. */
		onclose: () => void;
		/** Друг надпис, когато поправките остават и няма какво да се губи. */
		close?: string;
	}
	let { r, onclose, close }: Props = $props();

	let error = $state('');
	let busy = $state(false);
	/** Докато не се знае кои сгради ги има, не се продължава: иначе данните биха влезли в нова сграда вместо в отворената. */
	let loading = $state(true);
	let screen = $state<ReturnType<typeof Check>>();

	// ── Къде влизат данните (RG-104) ──
	let books = $state.raw<StoredBook[]>([]);
	async function choose(id: string | null) {
		error = '';
		if (!id) return r.aim(null, null);
		loading = true;
		try {
			if (store.rec?.id !== id) await store.load(id);
			r.aim(id, store.book);
		} catch (e) {
			error = (e as Error).message;
			r.aim(null, null);
		}
		loading = false;
	}
	onMount(() => void begin().finally(() => (loading = false)));
	async function begin() {
		if (r.example) return;
		const all = await listBooks().catch((e: Error) => (log('error', `Списъкът със сгради не се отвори: ${e.message}`), []));
		const now = currentId();
		books = all.filter((b) => b.role !== 'auditor').sort((a, b) => Number(b.id === now) - Number(a.id === now) || b.updatedAt.localeCompare(a.updatedAt));
		if (r.into !== undefined) return void (r.into && (books.some((b) => b.id === r.into) ? await choose(r.into) : r.aim(null, null)));
		if (!books.some((b) => b.id === now)) return;
		// Току-що създадена сграда без сметки: почти сигурно данните са за нея.
		await choose(now);
		if (store.book && !page.url.searchParams.has('into') && !isFresh(store.book)) r.aim(null, null);
	}

	const errors = $derived(r.flags.filter((f) => f.level === 'error'));
	/** Грешките в настройките се поправят в следващата стъпка и не спират „Продължи“. */
	const blocking = $derived(errors.filter((f) => !['Сграда', 'Входове', 'Категории'].includes(f.sheet)));
	const units = $derived(r.view.result.book?.units.length ?? 0);
	const title = $derived(r.stage === 'check' ? t.review.steps.check : r.merged ? t.review.steps.change : t.review.steps.build);

	function leave() {
		if (!close && r.dirty && !confirm(t.review.leave)) return;
		Review.forget(r.kind);
		onclose();
	}
	async function save() {
		if (busy || errors.length) return;
		busy = true;
		error = '';
		try {
			if (r.merged) {
				// На сървъра в една заявка влизат до 5000 записа.
				for (let i = 0; i < r.merged.items.length; i += 4000) {
					const failed = await store.run(r.merged.items.slice(i, i + 4000));
					if (failed) throw new Error(failed);
				}
			} else {
				const { items, book } = r.view.result;
				const theme = r.draft.theme === 'aqua' ? undefined : r.draft.theme;
				await createBook(newId('es'), book!.settings.name, toEntries(items.map((x) => (x.op.t === 'init' ? { ...x, op: { ...x.op, settings: { ...x.op.settings, theme, ...r.draft.sees } } } : x))));
			}
			Review.forget(r.kind);
			goto(resolve('/app'));
		} catch (e) {
			error = SERVER || r.merged ? (e as Error).message : 'Записът не успя. Браузърът може да е в частен режим или без свободно място.';
			busy = false;
		}
	}
</script>

<div class="stack review">
	<div class="spread">
		<div class="names">
			<p class="muted small">{t.review.step(r.stage === 'check' ? 1 : 2)} · {t.review.file(r.name)}</p>
			<h2>{title}</h2>
		</div>
		<button type="button" class="btn" onclick={leave}>{close ?? t.review.other}</button>
	</div>
	{#if r.restored && r.dirty}<p class="notice" role="status">{t.review.again}</p>{/if}
	<p class="muted">{r.stage === 'check' ? t.review.lead : r.merged ? '' : t.review.buildLead}</p>

	{#if books.length && r.stage === 'check'}
		<section class="card stack">
			<h3>{t.into.title}</h3>
			<p class="muted small">{t.into.lead}</p>
			<div class="places">
				{#each books as b (b.id)}
					<label class={['place', r.into === b.id && 'on']}>
						<input type="radio" name="into" checked={r.into === b.id} onchange={() => choose(b.id)} />
						<span><strong>{t.into.existing(b.name)}</strong>{#if r.into === b.id}<small class="muted">{loading ? t.into.loading : r.target ? (isFresh(r.target) ? t.into.fresh : t.into.full) : ''}</small>{/if}</span>
					</label>
				{/each}
				<label class={['place', !r.into && 'on']}>
					<input type="radio" name="into" checked={!r.into} onchange={() => choose(null)} />
					<span><strong>{t.into.new}</strong>{#if !r.into}<small class="muted">{t.into.newText(r.view.result.book?.settings.name ?? r.name)}</small>{/if}</span>
				</label>
			</div>
		</section>
	{/if}
	{#if error}<p class="notice err" role="alert">{error}</p>{/if}

	{#if r.stage === 'check'}<Check bind:this={screen} {r} />
	{:else if r.merged}
		<Changes {r} merged={r.merged} />
		<details class="card" open={errors.length > 0}><summary><strong>{t.review.fromFile}</strong></summary><div class="stack inner"><Build {r} settingsOnly /></div></details>
	{:else}<Build {r} />{/if}

	<div class="bar">
		<span class="small" role="status">
			{#if r.after}<span class="num">{t.review.bar(formatEur(r.after.cash), formatEur(r.after.owes))}</span>{/if}
			{#if r.past.length}<button type="button" class="btn small" onclick={() => r.undo()}>{t.review.undo}</button>{/if}
		</span>
		<span class="row">
			{#if r.stage === 'check'}
				{#if blocking.length}<button type="button" class="btn" onclick={() => screen?.reveal(blocking[0])}>{t.review.toError(blocking.length)}</button>{/if}
				<button type="button" class="btn primary" disabled={blocking.length > 0 || !units || loading} onclick={() => r.go('build')}>{t.review.go}</button>
			{:else}
				<button type="button" class="btn" onclick={() => r.go('check')}>{t.review.toData}</button>
				{#if r.merged}
					{#if r.target && !isFresh(r.target)}<button type="button" class="btn" onclick={() => store.rec && downloadBackup(store.rec)}>{t.into.backup}</button>{/if}
					<button type="button" class="btn primary" onclick={save} disabled={busy || errors.length > 0 || !r.merged.items.length}>{t.into.go(r.merged.book.settings.name)}</button>
				{:else}<button type="button" class="btn primary" onclick={save} disabled={busy || errors.length > 0}>{t.review.create(units)}</button>{/if}
			{/if}
		</span>
	</div>
</div>

<style>
	/* Лентата долу не бива да закрива полето, до което се стига с клавиатурата. */
	:global(html:has(.review)) {
		scroll-padding-bottom: 110px;
	}
	h2 {
		margin: 2px 0 0;
		font-size: 1.375rem;
	}
	h3 {
		margin: 0;
		font-size: 1.0625rem;
	}
	p {
		margin: 0;
	}
	p:empty {
		display: none;
	}
	.names {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.places {
		display: grid;
		gap: 8px;
	}
	.place {
		display: flex;
		align-items: flex-start;
		gap: 12px;
		padding: 12px 14px;
		border: 1px solid var(--line);
		border-radius: var(--radius-sm);
		cursor: pointer;
	}
	.place.on {
		border-color: var(--primary);
		background: var(--tone-tint);
	}
	.place input {
		margin-top: 4px;
	}
	.place span {
		display: grid;
		gap: 2px;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	summary {
		cursor: pointer;
	}
	.inner {
		margin-top: 14px;
	}
	.bar {
		position: sticky;
		bottom: 0;
		z-index: 5;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 8px 14px;
		margin: 0 -8px;
		padding: 10px 14px calc(10px + env(safe-area-inset-bottom));
		border: 1px solid var(--line);
		border-radius: var(--radius-md) var(--radius-md) 0 0;
		background: var(--card);
		box-shadow: 0 -6px 18px rgb(19 33 43 / 0.08);
	}
	.bar > span:first-child {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px 12px;
	}
	@media (max-width: 520px) {
		.bar .row {
			width: 100%;
		}
		.bar .row .btn {
			flex: 1 1 auto;
		}
	}
</style>
