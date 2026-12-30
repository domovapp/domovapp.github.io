<script lang="ts">
	import { asset, resolve } from '$app/paths';
	import { site } from '#lib/texts/index.ts';
	import Band from './Band.svelte';
	import Icon from './Icon.svelte';
	import type { IconName } from './icons.ts';

	/** Третата част на „Изтегляне“. Стъпките са затворени: вижда се редът, а се отваря тази, до която е стигнал човек. */
	let { mode = $bindable(), opened = $bindable() }: { mode: 'personal' | 'server'; opened: Record<string, boolean> } = $props();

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

<section class="part" id="setup">
	<span class="mark" id="setup-personal"></span>
	<Band photo={asset('brand/photo-transfer.webp')} alt={s.photo} position="50% 60%">
		<h2 class="big">{s.title}</h2>
		<p class="lead">{s.lead}</p>
	</Band>

	<div class="need">
		<div class="in">
			<h3>{s.prepare}</h3>
			<ul>
				{#each NEED as [icon, text] (icon)}
					<li><span class="tile white"><Icon name={icon} size={28} /></span><span>{text}</span></li>
				{/each}
			</ul>
		</div>
	</div>

	<div class="in work">
		<aside>
			<div class="modes" role="group" aria-label={s.mode}>
				{#each MODES as m (m.id)}
					<button class="pick" type="button" aria-pressed={mode === m.id} onclick={() => (mode = m.id)}><Icon name={m.icon} size={24} tone={mode === m.id ? 'light' : ''} />{m.name}</button>
				{/each}
			</div>
			<p class="display" aria-live="polite">{s.count(count)}<Icon name="elevator" size={28} /></p>
			<p class="soft note">{mode === 'server' ? s.noteServer : s.notePersonal}</p>
		</aside>

		<div class="main">
			{#each groups as g (g.name)}
				<div class="group">
					<h3>{g.name}</h3>
					{#each g.steps as x (x.id)}
						<details class="step" id={x.id} bind:open={opened[x.id]}>
							<summary class="top"><span class="no">{x.no}</span><h4>{x.x.t}</h4><Icon name={x.icon} size={40} /></summary>
							<div class="body">
								<div class="ind">
									<p>{x.x.d}</p>
									<p class="with hint"><Icon name="map-pin" tone="deep" /><span><strong>{s.where}</strong> {x.x.where}</span></p>
									{#if x.x.tip}<p class="with soft"><Icon name="lightbulb" /><span>{x.x.tip}</span></p>{/if}
								</div>
								{#if x.photo}<img src={asset('brand/photo-note.webp')} alt={site.home.life.note[2]} width="1200" height="900" loading="lazy" />{/if}
							</div>
						</details>
					{/each}
				</div>
			{/each}
			<div class="btns">
				{#if mode === 'personal'}<a class="go" href={resolve('/start')}><Icon name="arrow-right" size={22} tone="light" />{s.open}</a>{/if}
				<a class="go soft-line" href={resolve('/demo')}><Icon name="play-circle" size={22} tone="deep" />{s.demo}</a>
			</div>
		</div>
	</div>
</section>

<style>
	.lead {
		color: var(--on);
	}
	.need {
		padding: 44px 0;
		background: var(--tone-tint);
	}
	.need h3 {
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
	.note {
		margin: 16px 0 0;
		font-size: 1rem;
	}
	.main {
		flex: 2.1 1 520px;
		min-width: 0;
	}
	.group {
		margin-bottom: 36px;
	}
	.group > h3 {
		margin: 0 0 14px;
		font-size: 1.6875rem;
		line-height: 1.18;
		letter-spacing: -0.018em;
	}
	details {
		margin-bottom: 10px;
		scroll-margin-top: 80px;
	}
	summary {
		padding: 14px 20px;
		cursor: pointer;
		list-style: none;
	}
	summary::-webkit-details-marker {
		display: none;
	}
	summary::after {
		content: '+';
		flex: none;
		width: 0.7em;
		color: var(--primary);
		font-size: 1.625rem;
		font-weight: 600;
		line-height: 1;
		text-align: center;
	}
	details[open] summary::after {
		content: '−';
	}
	summary:hover h4 {
		color: var(--primary);
	}
	/* Копчетата са като на таблото в асансьора: светва отвореното. */
	details:not([open]) .no {
		border: 3px solid var(--tone);
		background: #fff;
		color: var(--primary);
	}
	:global(.site) .step .body {
		padding: 0 20px 22px;
	}
	.body img {
		display: block;
		width: 100%;
		height: 220px;
		margin-top: 18px;
		border-radius: 14px;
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
		summary {
			padding: 12px 14px;
		}
		/* Името на стъпката е по-важно от картинката. */
		summary :global(.icon) {
			display: none;
		}
	}
	@media (min-width: 960px) {
		aside {
			position: sticky;
			top: 86px;
		}
	}
</style>
