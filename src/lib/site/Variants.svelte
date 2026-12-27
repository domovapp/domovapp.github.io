<script lang="ts">
	import { asset } from '$app/paths';
	import { site } from '#lib/texts/index.ts';
	import Icon from './Icon.svelte';

	/** Personal, Server и Cloud един до друг. */
	const w = site.download.which;
	const variants = [
		{ id: 'personal', name: 'Personal', x: w.personal, icons: ['folder-open', 'users-three', 'browser', 'hand-coins'], art: 'brand/spot-personal.svg' },
		{ id: 'server', name: 'Server', x: w.server, icons: ['hard-drives', 'device-mobile', 'plug', 'hand-coins'], art: 'brand/spot-server.svg' },
		{ id: 'cloud', name: 'Cloud', x: w.cloud, icons: ['cloud', 'device-mobile', 'browser', 'wallet'], art: 'brand/spot-cloud.svg' }
	] as const;
</script>

<div class="vars">
	{#each variants as v (v.id)}
		<article class={v.id}>
			<img src={asset(v.art)} alt="" width="280" height="170" loading="lazy" />
			<div class="who"><h3>{v.name}{#if v.id === 'cloud'} <span class="soon">{v.x.soon}</span>{/if}</h3><p class="soft">{v.x.who}</p></div>
			{#each [[w.data, v.x.data], [w.neighbors, v.x.neighbors], [w.need, v.x.need], [w.price, v.x.price]] as [k, val], i (k)}
				<div class="fact"><Icon name={v.icons[i]} /><p><span class="soft">{k}</span><br />{val}</p></div>
			{/each}
		</article>
	{/each}
</div>

<style>
	.vars {
		display: grid;
		margin-top: 30px;
		border: 1px solid var(--edge);
		border-radius: 24px;
		background: #fff;
		overflow: hidden;
	}
	article {
		padding: 28px;
	}
	article + article {
		border-top: 1px solid var(--edge);
	}
	article.personal {
		background: var(--tone-tint);
	}
	article > img {
		display: block;
		width: 100%;
		max-width: 230px;
		height: auto;
		margin: 0 auto 12px;
	}
	.who {
		padding-bottom: 16px;
	}
	.who h3 {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px 12px;
		margin: 0;
		font-size: 1.6875rem;
		line-height: 1.2;
		letter-spacing: -0.01em;
	}
	.who p {
		margin: 2px 0 0;
	}
	.soon {
		padding: 3px 12px;
		border-radius: 999px;
		background: #e9eeef;
		color: var(--soft);
		font-size: 0.9375rem;
		font-weight: 600;
		letter-spacing: 0;
	}
	.fact {
		display: flex;
		gap: 12px;
		padding: 12px 0;
		border-top: 1px solid var(--line);
		font-weight: 500;
	}
	.personal .fact {
		border-color: #bfdfe0;
	}
	.fact p {
		margin: 0;
		min-width: 0;
	}
	.fact .soft {
		font-size: 0.9375rem;
		font-weight: 400;
	}
	@media (min-width: 900px) {
		.vars {
			grid-template-columns: repeat(3, minmax(0, 1fr));
			grid-template-rows: repeat(6, auto);
		}
		article {
			display: grid;
			grid-row: 1 / -1;
			grid-template-rows: subgrid;
		}
		article + article {
			border-top: 0;
			border-left: 1px solid var(--edge);
		}
	}
	/* На телефон е списък за сравняване: без картинките, по един ред на въпрос. */
	@media (max-width: 640px) {
		article {
			padding: 20px;
		}
		article > img {
			display: none;
		}
		.who {
			padding-bottom: 10px;
		}
		.fact {
			padding: 8px 0;
		}
		.fact p {
			display: flex;
			flex: 1;
			flex-wrap: wrap;
			justify-content: space-between;
			gap: 0 12px;
		}
		.fact br {
			display: none;
		}
	}
</style>
