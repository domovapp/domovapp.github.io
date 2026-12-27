<script lang="ts">
	import Frame from '#lib/site/Frame.svelte';
	import Icon from '#lib/site/Icon.svelte';
	import type { IconName } from '#lib/site/icons.ts';
	import { REPO } from '#lib/site/pages.ts';
	import { site } from '#lib/texts/index.ts';

	/** „Помощ от нас“: програмата е безплатна, плаща се за свършена работа. */
	const o = site.offer;
	const packs: Array<[IconName, typeof o.packs.move]> = [
		['table', o.packs.move],
		['sliders-horizontal', o.packs.setup],
		['headset', o.packs.care],
		['wrench', o.packs.custom]
	];
	const CONTACT = `${REPO}/issues`;
</script>

<Frame here="/services">
	<section class="top">
		<div class="in">
			<h1 class="big">{o.title}</h1>
			<p class="lead">{o.lead}</p>
		</div>
	</section>
	<section class="in packs">
		{#each packs as [icon, p] (p.title)}
			<article>
				<div class="tile"><Icon name={icon} size={32} /></div>
				<h2>{p.title}</h2>
				<p class="soft">{p.text}</p>
				<ul>{#each p.points as x (x)}<li><Icon name="check-circle" size={24} tone="deep" />{x}</li>{/each}</ul>
				<p class="price"><strong>{p.price}</strong> {p.per}</p>
				<a class="go soft-line" href={CONTACT}>{o.contact}</a>
			</article>
		{/each}
	</section>
	<section class="in gap">
		<h2 class="head">{o.how.title}</h2>
		<ol>{#each o.how.steps as x, i (x[0])}<li><span class="no" aria-hidden="true">{i + 1}</span><div><h3>{x[0]}</h3><p class="soft">{x[1]}</p></div></li>{/each}</ol>
		<p class="self"><Icon name="lightbulb" size={32} /><span><strong>{o.free[0]}.</strong> {o.free[1]}</span></p>
	</section>
</Frame>

<style>
	.top {
		padding: 60px 0 132px;
		background: var(--night);
		color: #fff;
	}
	.top .lead {
		color: #ddeff0;
	}
	.packs {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(460px, 100%), 1fr));
		gap: 20px;
		margin-top: -84px;
	}
	article {
		display: grid;
		grid-template-rows: auto auto auto 1fr auto auto;
		justify-items: start;
		padding: 30px 32px 32px;
		border: 1px solid var(--edge);
		border-radius: 26px;
		background: #fff;
	}
	h2 {
		margin: 18px 0 4px;
		font-size: 1.5rem;
		line-height: 1.2;
		letter-spacing: -0.015em;
	}
	article p {
		margin: 0;
	}
	ul {
		list-style: none;
		display: grid;
		align-content: start;
		gap: 9px;
		margin: 18px 0 22px;
		padding: 0;
	}
	ul li {
		display: flex;
		gap: 10px;
		font-weight: 600;
		line-height: 1.4;
	}
	article .price {
		width: 100%;
		margin-bottom: 18px;
		padding-top: 18px;
		border-top: 1px solid var(--edge);
	}
	.price strong {
		font-size: 1.75rem;
		letter-spacing: -0.02em;
	}
	ol {
		list-style: none;
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(300px, 100%), 1fr));
		gap: 24px 32px;
		margin: 28px 0 36px;
		padding: 0;
	}
	ol li {
		display: flex;
		gap: 16px;
	}
	ol h3 {
		margin: 2px 0;
		font-size: 1.25rem;
		line-height: 1.3;
	}
	ol p {
		margin: 0;
	}
	.self {
		display: flex;
		align-items: center;
		gap: 16px;
		margin: 0;
		padding: 22px 26px;
		border-radius: 22px;
		background: var(--tone-tint);
	}
	@media (max-width: 640px) {
		article {
			padding: 24px 20px;
		}
		article .go {
			width: 100%;
		}
	}
</style>
