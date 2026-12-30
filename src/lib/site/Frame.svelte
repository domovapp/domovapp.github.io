<script lang="ts">
	import type { Snippet } from 'svelte';
	import { asset, resolve } from '$app/paths';
	import logo from '#lib/assets/logo.svg';
	import { site } from '#lib/texts/index.ts';
	import Icon from './Icon.svelte';
	import type { IconName } from './icons.ts';
	import { link, OFFER, REPO, type Page } from './pages.ts';
	import './site.css';

	let { here, children }: { here: Page; children: Snippet } = $props();

	const nav: Array<[Page, string, IconName]> = [
		['/', site.nav.home, 'house-line'],
		['/features', site.nav.can, 'list-checks'],
		['/download', site.nav.download, 'download-simple'],
		...(OFFER ? [['/services', site.nav.help, 'headset'] as [Page, string, IconName]] : []),
		['/demo', site.nav.demo, 'play-circle']
	];
</script>

<div class="site">
	<header>
		<div class="in bar">
			<a class="brand" href={resolve('/')}><img src={logo} alt="" width="40" height="40" /> Domovapp</a>
			<nav aria-label={site.nav.label}>
				{#each nav as [path, name, icon] (path)}
					<a href={link(path)} aria-current={path === here ? 'page' : undefined} class={{ home: path === '/', demo: path === '/demo' }}><Icon name={icon} size={path === '/demo' ? 24 : 20} tone={path === '/demo' ? '' : 'light'} />{name}</a>
				{/each}
			</nav>
		</div>
	</header>

	<main>{@render children()}</main>

	<img class="street" src={asset('brand/street.svg')} alt="" width="1600" height="180" loading="lazy" />
	<footer>
		<div class="in cols">
			<div class="about">
				<p class="brand"><img src={logo} alt="" width="36" height="36" /> Domovapp</p>
				<p>{site.foot.about}</p>
				<p class="people">{site.foot.people}</p>
			</div>
			<div>
				<h2>{site.foot.start}</h2>
				<ul>
					<li><a href={resolve('/features')}>{site.nav.can}</a></li>
					<li><a href={resolve('/download')}>{site.nav.download}</a></li>
					<li><a href="{resolve('/download')}#install">{site.nav.install}</a></li>
					<li><a href="{resolve('/download')}#setup">{site.nav.setup}</a></li>
					<li><a href={resolve('/demo')}>{site.nav.demo}</a></li>
				</ul>
			</div>
			<div>
				<h2>{site.foot.help}</h2>
				<ul>
					{#if OFFER}<li><a href={resolve('/services')}>{site.nav.help}</a></li>{/if}
					<li><a href="{REPO}/issues">{site.foot.ask}</a></li>
					<li><a href="{REPO}/blob/main/CHANGELOG.md">{site.foot.news}</a></li>
					<li><a href={REPO}>{site.foot.code}</a></li>
				</ul>
			</div>
		</div>
	</footer>
</div>

<style>
	header {
		background: var(--primary);
	}
	.bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 10px 24px;
		padding-top: 14px;
		padding-bottom: 14px;
	}
	.brand,
	.site .brand {
		display: flex;
		align-items: center;
		gap: 12px;
		margin: 0;
		color: #fff;
		font-size: 1.3125rem;
		font-weight: 700;
		text-decoration: none;
	}
	.brand img {
		border-radius: 11px;
	}
	nav {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
		margin: 0 -14px;
		font-size: 1rem;
	}
	.site nav a {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 44px;
		padding: 0 14px;
		border-radius: 999px;
		color: #fff;
		font-weight: 500;
		text-decoration: none;
	}
	nav a:hover {
		background: rgba(10, 83, 87, 0.55);
	}
	nav a[aria-current] {
		background: var(--deep);
		font-weight: 600;
	}
	/* Демото не е страница за четене, а нещо за пробване: затова е бутон, а не име в менюто. */
	.site nav a.demo {
		margin-left: 10px;
		padding: 0 20px 0 14px;
		background: var(--tone);
		color: var(--ink);
		font-weight: 700;
		--i-tone: #ffffff;
	}
	.site nav a.demo:hover,
	.site nav a.demo[aria-current] {
		background: #fff;
	}
	.street {
		display: block;
		width: 100%;
		height: 170px;
		margin: 64px 0 -1px;
		object-fit: cover;
		object-position: 50% 100%;
	}
	footer {
		background: var(--ink);
		color: #d5dee0;
		font-size: 1rem;
	}
	.cols {
		display: flex;
		flex-wrap: wrap;
		gap: 36px 56px;
		padding-top: 48px;
		padding-bottom: 40px;
	}
	.cols > div {
		flex: 1 1 170px;
	}
	.cols > .about {
		flex: 2 1 320px;
		max-width: 27em;
	}
	.about p {
		margin: 12px 0 0;
	}
	.about .people {
		font-size: 0.9375rem;
		color: #a9b6bc;
	}
	footer h2 {
		margin: 0 0 10px;
		font-size: 1rem;
		color: #fff;
	}
	footer ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.site footer li a {
		display: inline-flex;
		align-items: center;
		min-height: 38px;
		color: #a9dddf;
		text-decoration: none;
	}
	.site footer li a:hover {
		text-decoration: underline;
	}
	@media (max-width: 640px) {
		/* Демото е горе до логото, а под тях остава един ред. До началото води и логото. */
		.bar {
			gap: 8px;
		}
		nav {
			display: contents;
		}
		.site nav a {
			order: 2;
			flex: 1 1 40%;
			padding: 0 10px;
			gap: 6px;
			font-size: 0.9375rem;
		}
		.site nav a:not(.demo) {
			margin: 0 -10px;
		}
		.site nav a.home {
			display: none;
		}
		.site nav a.demo {
			order: 1;
			flex: none;
			margin-left: auto;
			padding: 0 16px 0 10px;
		}
	}
</style>
