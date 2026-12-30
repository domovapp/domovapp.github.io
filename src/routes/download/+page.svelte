<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { asset, resolve } from '$app/paths';
	import Frame from '#lib/site/Frame.svelte';
	import Get from '#lib/site/Get.svelte';
	import Icon from '#lib/site/Icon.svelte';
	import type { IconName } from '#lib/site/icons.ts';
	import Install from '#lib/site/Install.svelte';
	import { REPO, SETUP, SUMS, YAML } from '#lib/site/pages.ts';
	import Parts from '#lib/site/Parts.svelte';
	import Setup from '#lib/site/Setup.svelte';
	import Systems from '#lib/site/Systems.svelte';
	import Variants from '#lib/site/Variants.svelte';
	import { kindFor, mySystem, SYSTEMS, type Kind, type System } from '#lib/site/system.ts';
	import { site } from '#lib/texts/index.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const d = site.download;

	const systems = SYSTEMS.map((s) => ({ ...s, name: s.id === 'phone' ? d.phone : s.id }));
	let system = $state<System>('Windows');

	/** Изборът горе стига и до стъпките надолу; там може да се смени поотделно. */
	let kind = $state<Kind>('server');
	let mode = $derived<'personal' | 'server'>(kind === 'personal' ? 'personal' : 'server');
	let opened = $state<Record<string, boolean>>({ have: true });

	/** Връзка като #mac, #phone или #close отваря това, което трябва. Връща дали има къде да се отиде. */
	function show(want: string): boolean {
		const os = SYSTEMS.find((s) => s.id.toLowerCase() === want && s.id !== 'phone');
		if (os) [system, kind] = [os.id, kindFor(os.id)];
		else if (want === 'personal' || want === 'server' || want === 'docker' || want === 'phone') kind = want;
		else if (want === 'setup-personal') mode = 'personal';
		else if (document.getElementById(want) instanceof HTMLDetailsElement) opened[want] = true;
		return !!want;
	}
	/** Отваря направо системата на човека. Без JavaScript остава Windows. */
	onMount(async () => {
		system = mySystem();
		kind = kindFor(system);
		const want = location.hash.slice(1);
		if (!show(want)) return;
		// Изборът сменя височината на горното, затова се отива още веднъж.
		await tick();
		document.getElementById(want)?.scrollIntoView();
	});

	const [win, mac, linux, nas, phone] = systems;
	const files: Array<{ icon: IconName; name: string; for: Array<{ name: string; icon: IconName }>; links?: Array<[string, string]>; note?: string }> = [
		{ icon: 'browser', name: d.web.title, for: [win, mac, linux, phone], links: [[resolve('/start'), 'domovapp.github.io/start']] },
		{ icon: 'app-window', name: d.app.title, for: [{ ...win, name: 'Windows .exe' }, { ...mac, name: 'Mac .dmg' }, { ...linux, name: 'Linux .AppImage' }], note: d.app.where },
		{ icon: 'desktop', name: d.server.all, for: SETUP.Mac ? [win, mac, linux] : [win, linux], links: ([[SETUP.Windows, 'Windows .exe'], [SETUP.Mac, 'Mac .pkg'], [SETUP.Linux, 'Linux .deb'], [SETUP.arm, 'Linux ARM .deb']] as Array<[string, string]>).filter((x) => x[0]), note: d.server.where },
		{ icon: 'hard-drives', name: d.docker.title, for: [linux, nas, win, mac], links: [[YAML, 'compose.yaml']], note: d.docker.where },
		{ icon: 'file-code', name: d.node.title, for: [win, mac, linux], links: [[`${REPO}/archive/refs/heads/main.zip`, d.node.file]], note: d.node.where }
	];
	const help = $derived([
		{ text: d.help.empty, img: 'brand/sheet-empty.svg', file: 'shablon/domovapp-shablon.xlsx', label: `Excel, ${data.sizes.empty}` },
		{ text: d.help.filled, img: 'brand/sheet-filled.svg', file: 'shablon/domovapp-primer-popalnen.xlsx', label: `Excel, ${data.sizes.filled}` },
		{ text: d.help.notice, img: 'brand/obyava-a4-preview.webp', file: 'brand/obyava-a4.pdf', label: `PDF, ${data.sizes.notice}` }
	] as const);
</script>

{#snippet changes(list: string[])}
	{#if list.length > 1}<ul>{#each list as c (c)}<li>{c}</li>{/each}</ul>{:else}<p>{list[0]}</p>{/if}
{/snippet}

<svelte:window onhashchange={() => show(location.hash.slice(1))} />

<Frame here="/download">
	<Parts />
	<section class="hero" id="vzemi">
		<div class="in cols">
			<div class="say">
				<h1 class="big">{d.title}</h1>
				<p class="lead">{d.lead(data.releases[0].version, data.releases[0].date)}</p>
				<div class="choice"><Systems bind:system onpick={() => (kind = kindFor(system))} /></div>
			</div>
			<img class="art" src={asset('brand/banner-devices.svg')} alt={d.devices} width="672" height="256" />
		</div>
	</section>

	<section class="in results" aria-live="polite">
		<Get {system} onhow={show} />
	</section>

	<section class="in gap">
		<h2 class="head">{d.which.title}</h2>
		<p class="lead soft">{d.which.lead}</p>
		<Variants />
	</section>

	<Install {system} bind:kind />
	<Setup bind:mode bind:opened />

	<section class="in gap" id="files">
		<h2 class="head">{d.help.title}</h2>
		<div class="help">
			{#each help as x (x.file)}
				<article>
					<div class={['cover', { sheet: x.file.endsWith('.pdf') }]}><img src={asset(x.img)} alt="" width="210" height="150" loading="lazy" /></div>
					<div class="body">
						<h3>{x.text[0]}</h3>
						<p class="soft">{x.text[1]}</p>
						<a class="go soft-line" href={asset(x.file)} download><Icon name="download-simple" size={22} tone="deep" />{x.label}</a>
					</div>
				</article>
			{/each}
		</div>
	</section>

	<section class="in gap">
		<h2 class="head">{d.all.title}</h2>
		<p class="lead soft">{d.all.lead}</p>
		<table>
			<thead><tr><th scope="col">{d.all.what}</th><th scope="col">{d.all.system}</th><th scope="col">{d.all.from}</th><th scope="col">{d.all.state}</th></tr></thead>
			<tbody>
				{#each files as f (f.name)}
					<tr>
						<th scope="row"><span class="name"><span class="tile small"><Icon name={f.icon} size={25} /></span>{f.name}</span></th>
						<td data-l={d.all.system}><span class="for">{#each f.for as s (s.name)}<span><Icon name={s.icon} size={22} />{s.name}</span>{/each}</span></td>
						<td data-l={d.all.from}>{#if f.links}{#each f.links as l, i (l[0])}{i ? ', ' : ''}<a href={l[0]}>{l[1]}</a>{/each}{f.note ? `, ${f.note}` : ''}{:else}{f.note}{/if}</td>
						<td data-l={d.all.state}>
							{#if f.links}<span class="st ok"><Icon name="check-circle" size={24} tone="deep" />{d.ready}</span>{:else}<span class="st soft"><Icon name="wrench" size={24} tone="quiet" />{d.soon}</span>{/if}
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
		<p class="sums soft">{d.all.sums[0]} <a href={SUMS}>{d.all.sums[1]}</a>.</p>
	</section>

	<section class="in gap versions">
		<div class="about">
			<h2 class="head">{d.versions.title}</h2>
			<p class="soft">{d.versions.text}</p>
		</div>
		<div class="log">
			<ol>
				{#each data.releases as r, i (r.version)}
					<li class={{ last: i === 0 }}>
						{#if i === 0}
							<h3>{r.version} <span class="soft">{r.date}, {d.versions.last}</span></h3>
							{@render changes(r.changes)}
						{:else}
							<details>
								<summary><h3>{r.version} <span class="soft">{r.date}</span></h3></summary>
								{@render changes(r.changes)}
							</details>
						{/if}
					</li>
				{/each}
			</ol>
			<a class="all" href="{REPO}/blob/main/CHANGELOG.md">{d.versions.all}</a>
		</div>
	</section>
</Frame>

<style>
	.sums {
		margin: 14px 0 0;
		font-size: 0.9375rem;
	}
	.hero {
		scroll-margin-top: 200px;
		background: var(--primary);
		color: #fff;
	}
	.cols {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 28px 48px;
		padding-top: 40px;
		padding-bottom: 128px;
	}
	.say {
		flex: 1.25 1 480px;
		min-width: 0;
	}
	.say .lead {
		color: var(--on);
	}
	.art {
		flex: 1 1 360px;
		min-width: 0;
		max-width: 500px;
		width: 100%;
		height: auto;
	}
	.choice {
		max-width: 580px;
		margin-top: 28px;
	}
	.results {
		margin-top: -84px;
	}
	table {
		width: 100%;
		margin-top: 26px;
		border: 1px solid var(--edge);
		border-collapse: separate;
		border-spacing: 0;
		border-radius: 20px;
		background: #fff;
		text-align: left;
		overflow: clip;
	}
	th,
	td {
		padding: 17px 20px;
		border-bottom: 1px solid var(--line);
	}
	thead th {
		padding: 15px 20px;
		border-bottom: 2px solid var(--ink);
	}
	thead th:nth-child(1) {
		width: 29%;
	}
	thead th:nth-child(2) {
		width: 30%;
	}
	thead th:nth-child(3) {
		width: 23%;
	}
	tbody tr:last-child > * {
		border-bottom: 0;
	}
	tbody th {
		font-weight: 600;
	}
	.name {
		display: flex;
		align-items: center;
		gap: 14px;
	}
	.tile.small {
		width: 44px;
		height: 44px;
		border-radius: 13px;
	}
	.for {
		display: flex;
		flex-wrap: wrap;
		gap: 4px 16px;
	}
	.for > span,
	.st {
		display: inline-flex;
		align-items: center;
		gap: 7px;
	}
	.st.ok {
		font-weight: 600;
		color: var(--deep);
	}
	td a {
		overflow-wrap: anywhere;
	}
	@media (max-width: 760px) {
		thead {
			position: absolute;
			width: 1px;
			height: 1px;
			overflow: hidden;
			clip-path: inset(50%);
		}
		table,
		tbody,
		tr,
		tbody th,
		td {
			display: block;
		}
		tr {
			padding: 16px 20px;
			border-bottom: 1px solid var(--edge);
		}
		tbody tr:last-child {
			border-bottom: 0;
		}
		tbody th,
		td {
			padding: 4px 0;
			border: 0;
		}
		td::before {
			content: attr(data-l);
			display: block;
			font-size: 0.9375rem;
			color: var(--soft);
		}
	}
	.help {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(300px, 100%), 1fr));
		gap: 24px;
		margin-top: 26px;
	}
	article {
		display: flex;
		flex-direction: column;
		border: 1px solid var(--edge);
		border-radius: 20px;
		background: #fff;
		overflow: hidden;
	}
	.cover {
		height: 190px;
		display: flex;
		align-items: center;
		justify-content: center;
		background: var(--tone-tint);
		overflow: hidden;
	}
	.cover img {
		width: 210px;
		height: auto;
	}
	.cover.sheet {
		align-items: flex-start;
	}
	.cover.sheet img {
		margin-top: 22px;
		border: 1px solid #bfdfe0;
	}
	.body {
		flex: 1;
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		padding: 22px 24px 24px;
	}
	.body h3 {
		margin: 0 0 6px;
		font-size: 1.3125rem;
		line-height: 1.25;
	}
	.body p {
		flex: 1;
		margin: 0 0 18px;
	}
	.body .go {
		min-height: 48px;
		padding: 6px 20px;
		font-weight: 600;
	}
	.versions {
		display: flex;
		flex-wrap: wrap;
		gap: 32px 72px;
	}
	.about {
		flex: 1 1 280px;
		min-width: 0;
	}
	.about p {
		margin: 0;
	}
	summary {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 44px;
		cursor: pointer;
		list-style: none;
	}
	summary::-webkit-details-marker {
		display: none;
	}
	summary::after {
		content: '+';
		color: var(--primary);
		font-size: 1.375rem;
		font-weight: 600;
		line-height: 1;
	}
	details[open] summary::after {
		content: '−';
	}
	.log {
		flex: 2 1 480px;
		min-width: 0;
	}
	ol {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	ol > li {
		position: relative;
		padding: 0 0 26px 40px;
	}
	ol > li::before {
		content: '';
		position: absolute;
		left: 4px;
		top: 7px;
		width: 16px;
		height: 16px;
		border: 3px solid var(--primary);
		border-radius: 50%;
		background: #fff;
	}
	ol > li.last::before {
		background: var(--primary);
	}
	ol > li:not(:last-child)::after {
		content: '';
		position: absolute;
		left: 11px;
		top: 27px;
		bottom: -3px;
		width: 2px;
		background: #bfdfe0;
	}
	ol h3 {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 2px 14px;
		margin: 0 0 4px;
		font-size: 1.3125rem;
	}
	ol h3 span {
		font-size: 1rem;
		font-weight: 400;
	}
	ol p,
	ol ul {
		margin: 0;
		max-width: 40em;
	}
	ol ul {
		display: grid;
		gap: 4px;
		padding-left: 1.1em;
	}
	.all {
		display: inline-flex;
		align-items: center;
		min-height: 44px;
		margin-left: 40px;
		font-weight: 600;
	}
	@media (max-width: 640px) {
		.say,
		.art,
		.about,
		.log {
			flex-basis: 100%;
		}
	}
</style>
