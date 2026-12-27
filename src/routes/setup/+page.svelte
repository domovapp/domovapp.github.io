<script lang="ts">
	import { asset, resolve } from '$app/paths';
	import { onMount } from 'svelte';
	import Band from '#lib/site/Band.svelte';
	import Frame from '#lib/site/Frame.svelte';
	import Icon from '#lib/site/Icon.svelte';
	import type { IconName } from '#lib/site/icons.ts';
	import { site } from '#lib/texts/index.ts';

	const s = site.setup;
	interface Step {
		id: string;
		icon: IconName;
		x: { t: string; d: string; where: string; tip?: string };
		photo?: boolean;
	}
	const NEED: Array<[IconName, string]> = [
		['buildings', s.need.floors],
		['users-three', s.need.people],
		['percent', s.need.shares],
		['coins', s.need.cash],
		['receipt', s.need.debts],
		['scroll', s.need.rulings]
	];
	const MODES = [
		{ id: 'personal', name: 'Personal', icon: 'browser' },
		{ id: 'server', name: 'Server', icon: 'hard-drives' }
	] as const;
	let mode = $state<(typeof MODES)[number]['id']>('server');
	onMount(() => {
		if (location.hash === '#personal') mode = 'personal';
	});

	const HOUSE: Step[] = [
		{ id: 'have', icon: 'table', x: s.have },
		{ id: 'house', icon: 'buildings', x: s.house },
		{ id: 'split', icon: 'percent', x: s.split },
		{ id: 'sums', icon: 'coins', x: s.sums }
	];
	const ACCESS: Step[] = [
		{ id: 'archive', icon: 'archive', x: s.archiveServer },
		{ id: 'second', icon: 'shield-check', x: s.second },
		{ id: 'address', icon: 'globe-simple', x: s.address },
		{ id: 'mail', icon: 'envelope-open', x: s.mail },
		{ id: 'sees', icon: 'eye-slash', x: s.sees },
		{ id: 'invite', icon: 'qr-code', x: s.invite, photo: true }
	];
	const MONTH: Step[] = [
		{ id: 'bill', icon: 'receipt', x: s.bill },
		{ id: 'payment', icon: 'hand-coins', x: s.payment },
		{ id: 'close', icon: 'calendar-check', x: s.close }
	];
	const groups = $derived.by(() => {
		let no = 0;
		const list: Array<[string, Step[]]> = [
			[s.groups.house, HOUSE],
			mode === 'server' ? [s.groups.access, ACCESS] : [s.groups.archive, [{ id: 'archive', icon: 'archive', x: s.archivePersonal }]],
			[s.groups.month, MONTH]
		];
		return list.map(([name, steps]) => ({ name, steps: steps.map((x) => ({ ...x, no: ++no })) }));
	});
	const count = $derived(groups.reduce((a, g) => a + g.steps.length, 0));
</script>

<Frame here="/setup">
	<Band photo={asset('brand/photo-transfer.webp')} alt={s.photo} position="50% 60%" eager>
		<h1 class="big">{s.title}</h1>
		<p class="lead">{s.lead}</p>
	</Band>

	<section class="need">
		<div class="in">
			<h2>{s.prepare}</h2>
			<ul>
				{#each NEED as [icon, text] (icon)}
					<li><span class="tile white"><Icon name={icon} size={28} /></span><span>{text}</span></li>
				{/each}
			</ul>
		</div>
	</section>

	<div class="in work">
		<aside>
			<div class="modes" role="group" aria-label={s.mode}>
				{#each MODES as m (m.id)}
					<button class="pick" type="button" aria-pressed={mode === m.id} onclick={() => (mode = m.id)}><Icon name={m.icon} size={24} tone={mode === m.id ? 'light' : ''} />{m.name}</button>
				{/each}
			</div>
			<!-- Списъкът е като таблото в асансьора. -->
			<nav aria-label={s.steps}>
				<p class="display" aria-live="polite">{s.count(count)}<Icon name="elevator" size={28} /></p>
				{#each groups as g (g.name)}
					<h3>{g.name}</h3>
					<ol start={g.steps[0].no}>
						{#each g.steps as x (x.id)}
							<li><a href="#{x.id}"><span>{x.no}</span>{x.x.t}</a></li>
						{/each}
					</ol>
				{/each}
			</nav>
			<p class="soft note">{mode === 'server' ? s.noteServer : s.notePersonal}</p>
		</aside>

		<div class="main">
			{#each groups as g (g.name)}
				<section>
					<h2>{g.name}</h2>
					{#each g.steps as x (x.id)}
						<article class="step" id={x.id}>
							{#if x.photo}<img src={asset('brand/photo-note.webp')} alt={site.home.life.note[2]} width="1200" height="900" loading="lazy" />{/if}
							<div class="body">
								<div class="top"><span class="no">{x.no}</span><h3>{x.x.t}</h3><Icon name={x.icon} size={44} /></div>
								<div class="ind">
									<p>{x.x.d}</p>
									<p class="with hint"><Icon name="map-pin" tone="deep" /><span><strong>{s.where}</strong> {x.x.where}</span></p>
									{#if x.x.tip}<p class="with soft"><Icon name="lightbulb" /><span>{x.x.tip}</span></p>{/if}
								</div>
							</div>
						</article>
					{/each}
				</section>
			{/each}
			<div class="btns">
				<a class="go" href={mode === 'server' ? resolve('/install') : resolve('/start')}><Icon name="arrow-right" size={22} tone="light" />{mode === 'server' ? site.nav.install : s.open}</a>
				<a class="go soft-line" href={resolve('/demo')}><Icon name="play-circle" size={22} tone="deep" />{s.demo}</a>
			</div>
		</div>
	</div>
</Frame>

<style>
	.lead {
		color: var(--on);
	}
	.need {
		padding: 44px 0;
		background: var(--tone-tint);
	}
	.need h2 {
		margin: 0 0 22px;
		font-size: 1.6875rem;
		line-height: 1.2;
		letter-spacing: -0.012em;
	}
	.need ul {
		list-style: none;
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(320px, 100%), 1fr));
		gap: 18px 32px;
		margin: 0;
		padding: 0;
	}
	.need li {
		display: flex;
		align-items: center;
		gap: 14px;
		line-height: 1.35;
	}
	.work {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		gap: 40px 64px;
		padding-top: 60px;
	}
	aside {
		flex: 1 1 290px;
		min-width: 0;
	}
	.modes {
		display: flex;
		gap: 8px;
		margin-bottom: 20px;
	}
	.modes .pick {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 10px;
		min-height: 52px;
		border-radius: 999px;
		font-weight: 600;
	}
	nav {
		padding: 18px;
		border: 1px solid #bcc6c9;
		border-radius: 26px;
		background: #dde3e5;
	}
	.display {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin: 0 0 12px;
		padding: 12px 18px;
		border-radius: 14px;
		background: var(--ink);
		color: var(--tone);
		font-size: 1.25rem;
		font-weight: 700;
		--i-line: #85ced1;
		--i-tone: #2a3f4b;
	}
	nav h3 {
		margin: 14px 0 4px;
		font-size: 1rem;
		color: #3a4852;
	}
	nav ol {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	nav a {
		display: flex;
		align-items: center;
		gap: 14px;
		min-height: 52px;
		font-weight: 500;
		text-decoration: none;
	}
	:global(.site) nav a {
		color: var(--ink);
	}
	nav a span {
		flex: none;
		width: 44px;
		height: 44px;
		border: 3px solid var(--tone);
		border-radius: 50%;
		background: #fff;
		color: var(--primary);
		font-size: 1.125rem;
		font-weight: 700;
		display: flex;
		align-items: center;
		justify-content: center;
	}
	nav a:hover span {
		border-color: var(--accent);
	}
	.note {
		margin: 16px 0 0;
		font-size: 1rem;
	}
	.main {
		flex: 2.1 1 520px;
		min-width: 0;
	}
	.main section {
		margin-bottom: 44px;
	}
	.main h2 {
		margin: 0 0 18px;
		font-size: 1.9375rem;
		line-height: 1.18;
		letter-spacing: -0.018em;
	}
	article {
		margin-bottom: 16px;
		scroll-margin-top: 16px;
	}
	article > img {
		display: block;
		width: 100%;
		height: 250px;
		object-fit: cover;
		object-position: 50% 42%;
	}
	.btns {
		display: flex;
		flex-wrap: wrap;
		gap: 12px;
	}
	@media (max-width: 640px) {
		aside,
		.main {
			flex-basis: 100%;
		}
	}
</style>
