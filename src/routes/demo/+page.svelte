<script lang="ts">
	import { asset, resolve } from '$app/paths';
	import Device from '#lib/site/Device.svelte';
	import Frame from '#lib/site/Frame.svelte';
	import Icon from '#lib/site/Icon.svelte';
	import { site } from '#lib/texts/index.ts';

	/** Двата входа към демото (RG-168): като домоуправител и като съсед. */
	const d = site.demo;
</script>

{#snippet list(items: string[][])}
	<ol>{#each items as x, i (x[0])}<li><span class="nr" aria-hidden="true">{i + 1}</span><div><h4>{x[0]}</h4><p class="soft">{x[1]}</p></div></li>{/each}</ol>
{/snippet}

<Frame here="/demo">
	<section class="top">
		<div class="in">
			<h1 class="big">{d.title}</h1>
			<p class="lead">{d.lead}</p>
			<div class="doors">
				<a class="door" href="{resolve('/app')}?demo">
					<div class="pic wide"><Device kind="tablet"><img src={asset('brand/screen-tablet.webp')} alt={d.doors.manager.shot} width="1640" height="1186" /></Device></div>
					<h2>{d.doors.manager.title}</h2>
					<p>{d.doors.manager.text}</p>
					<span class="go white"><Icon name="play-circle" size={24} tone="deep" />{d.doors.manager.go}</span>
				</a>
				<a class="door" href={resolve('/demo/neighbor')}>
					<div class="pic"><div class="slim"><Device><img src={asset('brand/screen-demo-phone.webp')} alt={d.doors.neighbor.shot} width="780" height="1652" /></Device></div></div>
					<h2>{d.doors.neighbor.title}</h2>
					<p>{d.doors.neighbor.text}</p>
					<span class="go white"><Icon name="play-circle" size={24} tone="deep" />{d.doors.neighbor.go}</span>
				</a>
			</div>
		</div>
	</section>

	<section class="in gap">
		<h2 class="head">{d.try}</h2>
		<div class="tries">
			<div><h3><Icon name="user-circle" size={30} />{d.doors.manager.title}</h3>{@render list(d.manager)}</div>
			<div><h3><Icon name="device-mobile" size={30} />{d.doors.neighbor.title}</h3>{@render list(d.mate)}</div>
		</div>
	</section>

	<section class="in gap own">
		<div><h2 class="head">{d.own.title}</h2><p class="lead soft">{d.own.text}</p></div>
		<a class="go" href={resolve('/download')}><Icon name="download-simple" size={22} tone="light" />{site.nav.download}</a>
	</section>
</Frame>

<style>
	.top {
		padding: 56px 0 64px;
		background: var(--night);
		color: #fff;
	}
	.top .lead {
		color: #ddeff0;
	}
	.doors {
		display: grid;
		grid-template-columns: minmax(0, 1.75fr) minmax(0, 1fr);
		gap: 24px;
		margin-top: 36px;
	}
	.door {
		display: grid;
		grid-template-rows: auto auto 1fr auto;
		justify-items: start;
		gap: 6px;
		padding: 0 32px 32px;
		border-radius: 28px;
		background: #11525a;
		text-decoration: none;
		overflow: hidden;
		transition: background 0.15s ease;
	}
	:global(.site) .door {
		color: #fff;
	}
	.door:hover {
		background: #15626b;
	}
	/* Двете картинки са еднакво високи: долната част на устройството остава под ръба. */
	.pic {
		width: 100%;
		height: 390px;
		margin-bottom: 26px;
		padding-top: 34px;
		border-bottom: 1px solid rgb(133 206 209 / 0.4);
		overflow: clip;
	}
	.pic.wide {
		display: grid;
		justify-items: center;
	}
	.pic.wide > :global(.device) {
		max-width: 610px;
	}
	.slim {
		max-width: 250px;
		margin: 0 auto;
	}
	.door h2 {
		margin: 0;
		font-size: 1.625rem;
		line-height: 1.2;
		letter-spacing: -0.015em;
	}
	.door p {
		margin: 0 0 20px;
		color: #ddeff0;
	}
	.tries {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(380px, 100%), 1fr));
		gap: 40px 64px;
		margin-top: 28px;
	}
	.tries h3 {
		display: flex;
		align-items: center;
		gap: 12px;
		margin: 0 0 18px;
		font-size: 1.375rem;
	}
	ol {
		list-style: none;
		display: grid;
		gap: 18px;
		margin: 0;
		padding: 0;
	}
	li {
		display: flex;
		gap: 16px;
	}
	.nr {
		flex: none;
		display: grid;
		place-items: center;
		width: 36px;
		height: 36px;
		border-radius: 50%;
		background: var(--tone-tint);
		color: var(--deep);
		font-weight: 800;
	}
	h4 {
		margin: 4px 0 2px;
		font-size: 1.125rem;
	}
	li p {
		margin: 0;
	}
	.own {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 20px 40px;
	}
	.own .head {
		margin-bottom: 4px;
	}
	@media (max-width: 900px) {
		.doors {
			grid-template-columns: minmax(0, 1fr);
		}
		.pic {
			height: 300px;
		}
	}
	@media (max-width: 640px) {
		.top {
			padding: 36px 0 44px;
		}
		.door {
			padding: 0 20px 22px;
			border-radius: 24px;
		}
		.pic {
			height: 230px;
			padding-top: 24px;
			margin-bottom: 18px;
		}
		.door .go {
			width: 100%;
			padding: 8px 14px;
			text-align: center;
		}
	}
</style>
