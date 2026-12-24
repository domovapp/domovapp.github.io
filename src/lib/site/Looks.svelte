<script lang="ts">
	import { asset, resolve } from '$app/paths';
	import logo from '#lib/assets/favicon.svg';
	import { site } from '#lib/texts/index.ts';
	import Icon from './Icon.svelte';
	import { SYSTEMS, type System } from './system.ts';

	/** Екрани от самата програма, в прозорец като на избраната система. Прави ги scripts/make-screens.py. */
	const l = site.home.looks;
	const SHOT = {
		Windows: ['brand/screen-windows.webp', 1200],
		Mac: ['brand/screen-mac.webp', 1200],
		Linux: ['brand/screen-linux.webp', 1200],
		NAS: ['brand/screen-nas.webp', 1136]
	} as const;
	const PHONES = ['brand/screen-phone-1.webp', 'brand/screen-phone-2.webp', 'brand/screen-phone-3.webp'] as const;
	/** Общ е с избора най-горе на страницата. */
	let { system = $bindable() }: { system: System } = $props();
	const x = $derived(l[system]);

	/** Човек вижда първо своята система. Без JavaScript остава Windows. */
</script>

<section class="in gap">
	<h2 class="head">{l.title}</h2>
	<p class="lead soft">{l.lead}</p>
	<div class="systems" role="group" aria-label={site.download.system}>
		{#each SYSTEMS as s (s.id)}
			<button type="button" class="pick" aria-pressed={system === s.id} onclick={() => (system = s.id)}><Icon name={s.icon} size={26} tone={system === s.id ? 'light' : ''} />{s.id === 'phone' ? site.download.phone : s.id}</button>
		{/each}
	</div>
	<div class="stage" aria-live="polite">
		{#if system === 'phone'}
			<div class="phones" role="group" aria-label={l.phone.what}>
				{#each PHONES as src, i (src)}
					<figure>
						<div class="phone"><img src={asset(src)} alt={l.phones[i]} width="780" height="1688" loading="lazy" /></div>
						<figcaption>{l.phones[i]}</figcaption>
					</figure>
				{/each}
			</div>
		{:else}
			<div class={['window', system]}>
				<div class="bar" aria-hidden="true">
					{#if system === 'NAS'}
						<span class="tab"><img src={logo} alt="" width="18" height="18" />Domovapp</span>
						<span class="address"><Icon name="lock-key" size={18} />{l.address}</span>
					{:else}
						<span class="name"><img src={logo} alt="" width="18" height="18" />Domovapp</span>
						<span class="keys"><i></i><i></i><i></i></span>
					{/if}
				</div>
				<div class="view"><img src={asset(SHOT[system][0])} alt={x.what} width="1920" height={SHOT[system][1]} loading="lazy" /></div>
			</div>
		{/if}
	</div>
	<div class="under">
		<p><strong>{x.what}</strong> <span class="soft">{x.how}</span></p>
		<a class="go soft-line" href={resolve('/demo')}><Icon name="play-circle" size={22} tone="deep" />{l.demo}</a>
	</div>
</section>

<style>
	.systems {
		display: flex;
		flex-wrap: wrap;
		gap: 10px;
		margin: 26px 0 20px;
	}
	.systems button {
		display: inline-flex;
		align-items: center;
		gap: 9px;
		min-height: 50px;
		padding: 6px 20px 6px 16px;
		border-radius: 999px;
		font-weight: 600;
	}
	.stage {
		display: flex;
		justify-content: center;
		padding: 44px 44px 0;
		border-radius: 28px;
		background: var(--tone);
		overflow: hidden;
	}
	.window {
		width: 100%;
		max-width: 980px;
		border: 1px solid var(--ink);
		border-bottom: 0;
		border-radius: 10px 10px 0 0;
		background: #fff;
		overflow: hidden;
	}
	.bar {
		display: flex;
		align-items: center;
		height: 40px;
		padding-left: 14px;
		font-size: 0.875rem;
		color: var(--ink);
	}
	.name,
	.tab {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		font-weight: 600;
	}
	.bar img {
		display: block;
	}
	.keys {
		margin-left: auto;
		display: flex;
	}
	/* Windows: три знака вдясно. */
	.Windows .keys i {
		position: relative;
		width: 46px;
		height: 40px;
	}
	.Windows .keys i::before,
	.Windows .keys i::after {
		content: '';
		position: absolute;
		inset: 15px 18px;
	}
	.Windows .keys i:nth-child(1)::before {
		inset: 20px 18px 19px;
		background: var(--ink);
	}
	.Windows .keys i:nth-child(2)::before {
		border: 1px solid var(--ink);
	}
	.Windows .keys i:nth-child(3)::before,
	.Windows .keys i:nth-child(3)::after {
		inset: 19.5px 16px;
		background: var(--ink);
		transform: rotate(45deg);
	}
	.Windows .keys i:nth-child(3)::after {
		transform: rotate(-45deg);
	}
	/* Mac: три кръга вляво, името в средата. */
	.Mac {
		border-radius: 14px 14px 0 0;
	}
	.Mac .bar,
	.Linux .bar {
		position: relative;
		justify-content: center;
		padding: 0 14px;
		background: #e8edee;
	}
	.Mac .keys,
	.Linux .keys {
		position: absolute;
		top: 0;
		height: 100%;
		align-items: center;
		gap: 8px;
	}
	.Mac .keys {
		left: 16px;
	}
	.Mac .keys i {
		width: 13px;
		height: 13px;
		border-radius: 50%;
		background: #e8695f;
	}
	.Mac .keys i:nth-child(2) {
		background: #efbb50;
	}
	.Mac .keys i:nth-child(3) {
		background: #66bf5b;
	}
	/* Linux: едно кръгло копче вдясно. */
	.Linux {
		border-radius: 14px 14px 0 0;
	}
	.Linux .keys {
		right: 12px;
	}
	.Linux .keys i:not(:last-child) {
		display: none;
	}
	.Linux .keys i {
		position: relative;
		width: 24px;
		height: 24px;
		border-radius: 50%;
		background: #cfd8da;
	}
	.Linux .keys i::before,
	.Linux .keys i::after {
		content: '';
		position: absolute;
		inset: 11.25px 7px;
		background: var(--ink);
		transform: rotate(45deg);
	}
	.Linux .keys i::after {
		transform: rotate(-45deg);
	}
	/* NAS: отваря се в браузъра, затова се вижда адресът. */
	.NAS .bar {
		height: 48px;
		gap: 14px;
		padding: 0 14px;
		background: #e8edee;
	}
	.NAS .tab {
		align-self: flex-end;
		height: 38px;
		padding: 0 16px;
		border-radius: 10px 10px 0 0;
		background: #fff;
	}
	.address {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: center;
		gap: 8px;
		height: 32px;
		padding: 0 14px;
		border-radius: 999px;
		background: #fff;
		white-space: nowrap;
		overflow: hidden;
	}
	.view {
		border-top: 1px solid var(--edge);
		overflow: hidden;
	}
	.view img {
		display: block;
		width: 100%;
		height: auto;
	}
	.phones {
		display: flex;
		justify-content: center;
		gap: 36px;
		width: 100%;
		max-width: 940px;
	}
	figure {
		flex: 1 1 0;
		max-width: 270px;
		margin: 0;
		display: flex;
		flex-direction: column-reverse;
		justify-content: flex-end;
		gap: 14px;
	}
	figcaption {
		font-weight: 700;
		text-align: center;
	}
	.phone {
		aspect-ratio: 390 / 760;
		padding: 14px 0 0;
		border: 8px solid var(--ink);
		border-bottom: 0;
		border-radius: 36px 36px 0 0;
		background: var(--bg);
		overflow: hidden;
	}
	.phone img {
		display: block;
		width: 100%;
		height: auto;
	}
	.under {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 16px 32px;
		margin-top: 20px;
	}
	.under p {
		flex: 1 1 340px;
		margin: 0;
		max-width: 46em;
	}
	@media (max-width: 760px) {
		.stage {
			padding: 24px 0 0 20px;
			border-radius: 22px;
		}
		.window {
			border-right: 0;
			border-top-right-radius: 0;
		}
		/* Целият екран би станал нечетлив: вижда се лявата част в истинската ѝ големина. */
		.view {
			height: 420px;
		}
		.view img {
			width: 820px;
			max-width: none;
		}
		.window .keys {
			display: none;
		}
		.Mac .keys {
			display: flex;
		}
		.NAS .bar {
			gap: 8px;
			padding: 0 0 0 10px;
		}
		.NAS .tab {
			padding: 0 10px;
		}
		.address {
			padding: 0 10px;
			border-radius: 999px 0 0 999px;
		}
		.phones {
			justify-content: flex-start;
			gap: 16px;
			padding-right: 20px;
			overflow-x: auto;
			scroll-snap-type: x proximity;
			scrollbar-width: none;
		}
		figure {
			flex: 0 0 min(72%, 260px);
			scroll-snap-align: start;
		}
	}
</style>
