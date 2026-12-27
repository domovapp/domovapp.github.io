<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { SEATS } from '#lib/sample/house.ts';
	import Device from '#lib/site/Device.svelte';
	import Icon from '#lib/site/Icon.svelte';
	import '#lib/site/site.css';
	import { demo, DEMO, markDemo } from '#lib/store/demo.ts';
	import { setCurrentId } from '#lib/store/db.ts';
	import { site } from '#lib/texts/index.ts';
	import Brand from '#lib/ui/Brand.svelte';

	/** Екранът на съседа в телефон (RG-168). Вътре е истинската страница; книгата е обща с „Виж като домоуправител“. */
	const d = site.demo;
	const s = d.seat;
	const people = [
		{ no: SEATS.owes, name: s.owes },
		{ no: SEATS.ahead, name: s.ahead },
		{ no: SEATS.tenant, name: s.tenant }
	];
	let who = $state<string>(SEATS.owes);
	/** Рамката тръгва, когато измисленият вход е готов: иначе тя би си направила свой. */
	let ready = $state(false);
	/** На телефон рамка в рамка не трябва: програмата е на целия екран. */
	let small = $state(false);
	/** Целият телефон се вижда наведнъж: на нисък екран се смалява, без програмата в него да се стеснява. */
	const TALL = 906;
	let high = $state(TALL + 130);
	const k = $derived(Math.min(1, Math.max(0.66, (high - 130) / TALL)));
	onMount(() => {
		setCurrentId(DEMO);
		const q = matchMedia('(max-width: 760px)');
		const fit = () => (small = q.matches);
		fit();
		q.addEventListener('change', fit);
		void demo().then(() => (ready = true));
		return () => q.removeEventListener('change', fit);
	});
</script>

{#snippet live()}{#if ready}{#key who}<iframe src="{resolve('/home')}?demo={who}" title={s.frame}></iframe>{/key}{/if}{/snippet}

<svelte:window bind:innerHeight={high} />

<div class={['site', 'page', small && 'small']}>
	{#if small}
		<header class="slim">
			<a class="back" href={resolve('/demo')} aria-label={s.back} onclick={() => markDemo(false)}>‹</a>
			<select bind:value={who} aria-label={s.who}>{#each people as p (p.no)}<option value={p.no}>{p.name}</option>{/each}</select>
			<a class="other" href={resolve('/app')}>{s.brief}</a>
		</header>
		<main class="full"><h1 class="hide">{s.title}</h1>{@render live()}</main>
	{:else}
		<header class="in bar"><Brand href={resolve('/')} /><a class="go soft-line" href={resolve('/demo')} onclick={() => markDemo(false)}>{s.back}</a></header>
		<main class="in cols">
			<div class="say">
				<h1 class="big">{s.title}</h1>
				<p class="lead soft">{s.lead}</p>
				<h2>{s.who}</h2>
				<div class="who" role="group" aria-label={s.who}>{#each people as p (p.no)}<button class="pick" aria-pressed={who === p.no} onclick={() => (who = p.no)}>{p.name}</button>{/each}</div>
				<h2>{d.try}</h2>
				<ul>{#each d.mate as x (x[0])}<li><Icon name="check-circle" size={24} tone="deep" /><span><strong>{x[0]}.</strong> <span class="soft">{x[1]}</span></span></li>{/each}</ul>
				<a class="go" href={resolve('/app')}><Icon name="desktop" size={22} tone="light" />{s.manager}</a>
			</div>
			<div class="phone" style:width="{418 * k}px" style:height="{TALL * k}px"><div style:transform="scale({k})"><Device>{@render live()}</Device></div></div>
		</main>
	{/if}
</div>

<style>
	.page {
		min-height: 100dvh;
	}
	.bar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding-top: 18px;
		padding-bottom: 18px;
	}
	.cols {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: start;
		gap: 40px 72px;
		padding-top: 24px;
		padding-bottom: 72px;
	}
	.say h2 {
		margin: 32px 0 12px;
		font-size: 1.25rem;
	}
	.who {
		display: flex;
		flex-wrap: wrap;
		gap: 10px;
	}
	.pick {
		min-height: 48px;
		padding: 6px 20px;
		border-radius: 999px;
		font: inherit;
		font-weight: 600;
	}
	ul {
		list-style: none;
		display: grid;
		gap: 12px;
		margin: 0 0 30px;
		padding: 0;
	}
	li {
		display: flex;
		gap: 12px;
	}
	.phone > div {
		width: 418px;
		transform-origin: 0 0;
	}
	@media (max-width: 1000px) {
		.cols {
			gap: 32px;
		}
	}
	.small {
		display: flex;
		flex-direction: column;
		height: 100dvh;
	}
	.slim {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 6px 10px;
		background: var(--ink);
	}
	.slim a {
		display: grid;
		place-items: center;
		min-width: 44px;
		min-height: 44px;
		color: #fff;
		text-decoration: none;
	}
	.back {
		font-size: 2rem;
		line-height: 1;
	}
	.slim select {
		flex: 1;
		min-width: 0;
		min-height: 44px;
		padding: 0 12px;
		border: 1px solid var(--tone);
		border-radius: 12px;
		background: var(--ink);
		color: #fff;
		font: inherit;
		font-weight: 600;
	}
	.slim .other {
		padding: 0 8px;
		font-size: 0.9375rem;
		font-weight: 600;
	}
	.hide {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
	.full {
		flex: 1;
		min-height: 0;
	}
	.full iframe {
		display: block;
		width: 100%;
		height: 100%;
		border: 0;
	}
</style>
