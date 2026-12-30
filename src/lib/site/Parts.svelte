<script lang="ts">
	import { onMount } from 'svelte';
	import { site } from '#lib/texts/index.ts';

	/** Трите части на „Изтегляне“: лентата остава горе, докато се слиза надолу. */
	const PARTS = [
		{ id: 'vzemi', name: site.nav.download },
		{ id: 'install', name: site.nav.install },
		{ id: 'setup', name: site.nav.setup }
	] as const;
	/** Коя част се чете. Под трите има само файлове и версии: там не свети нито една. */
	let at = $state<string>('vzemi');
	function look() {
		const past = [...PARTS.map((p) => p.id), 'files'].filter((id) => (document.getElementById(id)?.getBoundingClientRect().top ?? Infinity) < 160);
		at = past.at(-1) ?? 'vzemi';
	}
	onMount(look);
</script>

<svelte:window onscroll={look} />

<nav class="parts" aria-label={site.download.parts}>
	<ol class="in">
		{#each PARTS as p, i (p.id)}
			<li><a href="#{p.id}" aria-current={at === p.id ? 'location' : undefined}><span class="n" aria-hidden="true">{i + 1}</span>{p.name}</a></li>
		{/each}
	</ol>
</nav>

<style>
	.parts {
		position: sticky;
		top: 0;
		z-index: 5;
		background: var(--primary);
		border-top: 1px solid rgba(133, 206, 209, 0.35);
		border-bottom: 1px solid rgba(133, 206, 209, 0.35);
	}
	ol {
		list-style: none;
		display: flex;
		padding-top: 8px;
		padding-bottom: 8px;
	}
	li {
		display: flex;
		align-items: center;
		min-width: 0;
	}
	/* Чертата между стъпките: едно след друго, а не три отделни неща. */
	li:not(:first-child)::before {
		content: '';
		flex: none;
		width: 36px;
		height: 2px;
		margin: 0 6px;
		background: var(--tone);
		opacity: 0.6;
	}
	:global(.site) .parts a {
		display: flex;
		align-items: center;
		gap: 10px;
		min-height: 44px;
		padding: 0 18px 0 8px;
		border-radius: 999px;
		color: #fff;
		font-size: 1rem;
		font-weight: 600;
		text-decoration: none;
	}
	li:first-child a {
		margin-left: -8px;
	}
	a:hover {
		background: rgba(10, 83, 87, 0.55);
	}
	:global(.site) .parts a[aria-current] {
		background: #fff;
		color: var(--primary);
	}
	.n {
		flex: none;
		width: 28px;
		height: 28px;
		border: 2px solid var(--tone);
		border-radius: 50%;
		font-size: 0.9375rem;
		display: flex;
		align-items: center;
		justify-content: center;
	}
	[aria-current] .n {
		border-color: var(--primary);
		background: var(--primary);
		color: #fff;
	}
	@media (max-width: 640px) {
		ol.in {
			justify-content: space-between;
			gap: 4px;
			padding-left: 12px;
			padding-right: 12px;
		}
		li:not(:first-child)::before {
			display: none;
		}
		:global(.site) .parts a,
		li:first-child a {
			margin: 0;
			gap: 6px;
			padding: 0 10px 0 6px;
			font-size: 0.875rem;
		}
		.n {
			width: 22px;
			height: 22px;
			font-size: 0.8125rem;
		}
	}
	/* На най-тесните телефони и при едър шрифт остават само думите. */
	@media (max-width: 23.5rem) {
		.n {
			display: none;
		}
		:global(.site) .parts a {
			padding: 0 9px;
		}
	}
</style>
