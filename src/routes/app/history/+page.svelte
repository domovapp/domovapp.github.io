<script lang="ts">
	import { store } from '#lib/store/book.svelte.ts';

	let q = $state('');
	let limit = $state(200);
	/** Сумите са с неделим интервал, а човек пише обикновен. */
	const plain = (s: string) => s.toLowerCase().replaceAll('\u00a0', ' ');
	const entries = $derived([...(store.rec?.entries ?? [])].reverse().filter((e) => !q || plain(e.text).includes(plain(q))));
	const fmt = (iso: string) => new Date(iso).toLocaleString('bg-BG', { dateStyle: 'short', timeStyle: 'short' });
</script>

<svelte:head><title>История — Domovapp</title></svelte:head>

<section class="card stack">
	<div class="spread">
		<h1 class="title">История <span class="muted">({store.rec?.entries.length ?? 0})</span></h1>
		<input class="inp" type="search" placeholder="Търси" bind:value={q} aria-label="Търсене в историята" />
	</div>
	<p class="muted small">Всяка промяна остава тук. Записите не се трият и не се променят.</p>
	<div class="tbl-wrap">
		<table class="tbl">
			<thead><tr><th>№</th><th>Кога</th><th>Какво</th></tr></thead>
			<tbody>
				{#each entries.slice(0, limit) as e (e.n)}
					<tr><td class="muted">{e.n}</td><td class="nowrap">{fmt(e.at)}</td><td>{#if e.by}<span class="badge">Администратор</span>{' '}{/if}{e.text}{#if e.who}<span class="muted small"> — {e.who}</span>{/if}</td></tr>
				{/each}
			</tbody>
		</table>
	</div>
	{#if entries.length > limit}<div><button class="btn small" onclick={() => (limit += 500)}>Покажи още</button></div>{/if}
</section>

<style>
	.nowrap {
		white-space: nowrap;
	}
</style>
