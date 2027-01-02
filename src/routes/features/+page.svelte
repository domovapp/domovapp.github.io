<script lang="ts">
	import { asset, resolve } from '$app/paths';
	import Device from '#lib/site/Device.svelte';
	import Frame from '#lib/site/Frame.svelte';
	import Icon from '#lib/site/Icon.svelte';
	import type { IconName } from '#lib/site/icons.ts';
	import { link } from '#lib/site/pages.ts';
	import { site } from '#lib/texts/index.ts';

	const c = site.can;
	type Shot = 'cash' | 'report' | 'poll' | 'phone-1' | 'phone-4' | 'pins';
	interface Pic {
		src: `brand/screen-${Shot}.webp`;
		alt: string;
		w: number;
		h: number;
	}
	/** Икона, текст и дали е само в Server. */
	type Item = [IconName, string[], boolean?];
	const shot = (name: Shot, alt: string, h = 1200, w = 1920): Pic => ({ src: `brand/screen-${name}.webp`, alt, w, h });
	const { money: m, papers: p, meet: e, folk: f, calm: q } = c;
	const PARTS: Array<{ id: string; nav: string; title: string; lead: string; server?: boolean; pics: Pic[]; phones?: boolean; items: Item[] }> = [
		{
			id: 'money', nav: m.nav, title: m.title, lead: m.lead, pics: [shot('cash', m.screen, 854, 818)],
			items: [['calculator', m.items.split], ['garage', m.items.only], ['vault', m.items.cash], ['wrench', m.items.fund], ['receipt', m.items.pay], ['calendar-check', m.items.ahead], ['bank', m.items.bank], ['user-switch', m.items.free], ['envelope-open', m.items.mail, true]]
		},
		{
			id: 'papers', nav: p.nav, title: p.title, lead: p.lead, pics: [shot('report', p.screen, 992, 1216)],
			items: [['chart-bar', p.items.month], ['file-text', p.items.unit], ['table', p.items.year], ['folder-open', p.items.docs], ['envelope-open', p.items.send, true]]
		},
		{
			id: 'meet', nav: e.nav, title: e.title, lead: e.lead, pics: [shot('poll', e.screen, 701, 1088)],
			items: [['scroll', e.items.assembly], ['check-square', e.items.poll], ['megaphone', e.items.post], ['calendar-plus', e.items.day], ['gavel', e.items.ruling]]
		},
		{
			id: 'folk', nav: f.nav, title: f.title, lead: f.lead, server: true, phones: true, pics: [shot('phone-1', f.screens[0], 1652, 780), shot('phone-4', f.screens[1], 1652, 780)],
			items: [['qr-code', f.items.note], ['receipt', f.items.sum], ['hand-coins', f.items.pay], ['folder-open', f.items.docs], ['bell', f.items.news], ['camera', f.items.fault], ['phone-call', f.items.phones], ['pencil-simple-line', f.items.change], ['eye-slash', f.items.hidden]]
		},
		{
			id: 'calm', nav: q.nav, title: q.title, lead: q.lead, pics: [shot('pins', q.screen, 752, 928)],
			items: [['bell', q.items.todo], ['clock-counter-clockwise', q.items.log], ['archive', q.items.archive], ['device-tablet', q.items.devices], ['palette', q.items.look], ['wifi-slash', q.items.offline], ['users', q.items.roles, true], ['handshake', q.items.hand, true], ['shield-check', q.items.second, true], ['arrows-clockwise', q.items.update, true]]
		}
	];
</script>

{#snippet server()}<span class="srv">{c.server}</span>{/snippet}

<Frame here="/features">
	<section class="hero">
		<div class="in">
			<h1 class="big">{c.title}</h1>
			<p class="lead">{c.lead}</p>
			<nav aria-label={c.jump}>
				{#each PARTS as x (x.id)}<a href="#{x.id}">{x.nav}</a>{/each}
			</nav>
		</div>
	</section>

	{#each PARTS as x, i (x.id)}
		<section class={['part', { tint: i % 2 === 1 }]} id={x.id}>
			<div class="in cols">
				<div class="say">
					<h2 class="head">{x.title}</h2>
					<p class="lead soft">{x.lead}</p>
					{#if x.server}<p class="all">{@render server()}</p>{/if}
					<div class={x.phones ? 'phones' : ['window', { inset: x.id === 'money' || x.id === 'meet' }]}>
						{#each x.pics as pic (pic.src)}{#if x.phones}<div><Device><img src={asset(pic.src)} alt={pic.alt} width={pic.w} height={pic.h} loading="lazy" /></Device></div>{:else}<img src={asset(pic.src)} alt={pic.alt} width={pic.w} height={pic.h} loading={i ? 'lazy' : 'eager'} />{/if}{/each}
					</div>
					{#if x.id === 'money'}
						<figure>
							<img src={asset('brand/screen-house.webp')} alt={c.house[1]} width="738" height="950" loading="lazy" />
							<figcaption><strong>{c.house[0]}</strong><span class="soft">{c.house[1]}</span></figcaption>
						</figure>
					{/if}
				</div>
				<ul>
					{#each x.items as [icon, text, only] (text[0])}
						<li>
							<Icon name={icon} size={32} />
							<div>
								<h3>{text[0]}{#if only} {@render server()}{/if}</h3>
								<p class="soft">{text[1]}</p>
							</div>
						</li>
					{/each}
				</ul>
			</div>
		</section>
	{/each}

	<section class="in end">
		<h2 class="head">{c.go.title}</h2>
		<p class="lead soft">{c.go.text}</p>
		<div class="btns">
			<a class="go" href={resolve('/demo')}><Icon name="play-circle" size={22} tone="light" />{c.go.demo}</a>
			<a class="go soft-line" href={link('/download')}><Icon name="download-simple" size={22} tone="deep" />{c.go.get}</a>
		</div>
	</section>
</Frame>

<style>
	.hero {
		padding: 52px 0 44px;
		background: var(--primary);
		color: #fff;
	}
	.hero .lead {
		color: var(--on);
	}
	nav {
		display: flex;
		flex-wrap: wrap;
		gap: 10px;
		margin-top: 28px;
	}
	:global(.site) nav a {
		display: inline-flex;
		align-items: center;
		min-height: 46px;
		padding: 0 20px;
		border: 2px solid var(--tone);
		border-radius: 999px;
		color: #fff;
		font-weight: 600;
		text-decoration: none;
	}
	nav a:hover {
		background: rgba(133, 206, 209, 0.16);
	}
	.part {
		padding: 76px 0;
		scroll-margin-top: 0;
	}
	.part.tint {
		background: var(--tone-tint);
	}
	.cols {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		gap: 36px 72px;
	}
	.say {
		flex: 1 1 400px;
		min-width: 0;
	}
	.all {
		margin: 14px 0 0;
	}
	.srv {
		display: inline-block;
		padding: 2px 11px;
		border-radius: 999px;
		background: var(--night);
		color: #fff;
		font-size: 0.875rem;
		font-weight: 600;
		letter-spacing: 0;
		line-height: 1.5;
		vertical-align: 0.1em;
	}
	.window {
		margin-top: 26px;
		border: 1px solid var(--ink);
		border-radius: 12px;
		background: #f3f5f5;
		overflow: hidden;
	}
	/* Парче от екрана: малко въздух около картите, както е в самата програма. */
	.window.inset {
		padding: 14px;
	}
	.window img,
	figure img {
		display: block;
		width: 100%;
		height: auto;
	}
	.phones {
		display: flex;
		gap: 26px;
		padding: 0 4px 40px;
		margin-top: 26px;
	}
	.phones > div {
		flex: 1 1 0;
		min-width: 0;
		max-width: 250px;
	}
	figure {
		display: flex;
		align-items: center;
		gap: 20px;
		margin: 24px 0 0;
	}
	figure img {
		flex: none;
		width: 54%;
		max-width: 270px;
		padding: 12px;
		border-radius: 16px;
		background: #fff;
	}
	figcaption span {
		display: block;
	}
	ul {
		flex: 1.15 1 440px;
		min-width: 0;
		list-style: none;
		margin: 0;
		padding: 0;
	}
	li {
		display: flex;
		gap: 18px;
		padding: 18px 0;
		border-top: 1px solid var(--edge);
	}
	.tint li {
		border-color: #bfdfe0;
	}
	li:first-child {
		padding-top: 6px;
		border-top: 0;
	}
	li > div {
		min-width: 0;
	}
	h3 {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 2px 10px;
		margin: 0 0 2px;
		font-size: 1.1875rem;
		line-height: 1.35;
	}
	li p {
		margin: 0;
		max-width: 36em;
	}
	.end {
		padding-top: 80px;
	}
	.btns {
		display: flex;
		flex-wrap: wrap;
		gap: 12px;
		margin-top: 24px;
	}
	@media (max-width: 640px) {
		.hero {
			padding: 34px 0 32px;
		}
		nav {
			gap: 8px;
			margin-top: 22px;
		}
		:global(.site) nav a {
			min-height: 44px;
			padding: 0 16px;
			font-size: 1rem;
		}
		.part {
			padding: 52px 0;
		}
		.say,
		ul {
			flex-basis: 100%;
		}
		li {
			gap: 14px;
			padding: 14px 0;
		}
	}
</style>
