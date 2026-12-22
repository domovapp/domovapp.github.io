<script lang="ts">
	import { asset, resolve } from '$app/paths';
	import Frame from '#lib/site/Frame.svelte';
	import Icon from '#lib/site/Icon.svelte';
	import type { IconName } from '#lib/site/icons.ts';
	import { REPO } from '#lib/site/pages.ts';
	import { site } from '#lib/texts/index.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const d = site.download;
	const YAML = 'https://raw.githubusercontent.com/domovapp/domovapp.github.io/main/compose.yaml';

	const SYSTEMS = [
		{ id: 'Windows', name: 'Windows', icon: 'desktop' },
		{ id: 'Mac', name: 'Mac', icon: 'laptop' },
		{ id: 'Linux', name: 'Linux', icon: 'terminal-window' },
		{ id: 'NAS', name: 'NAS', icon: 'hard-drives' },
		{ id: 'phone', name: d.phone, icon: 'device-mobile' }
	] as const;
	type System = (typeof SYSTEMS)[number]['id'];
	interface Row {
		icon: IconName;
		title: string;
		text: string;
		/** Без href още го няма. */
		href?: string;
		go?: string;
		goIcon?: IconName;
	}
	const web = (text: string): Row => ({ icon: 'browser', title: d.web.title, text, href: resolve('/start'), go: d.web.go, goIcon: 'arrow-right' });
	const app = (name: string, ext: string): Row => ({ icon: 'app-window', title: d.app.title, text: d.app.text(name, ext) });
	const docker = (text: string): Row => ({ icon: 'hard-drives', title: d.docker.title, text, href: YAML, go: d.docker.go, goIcon: 'download-simple' });
	const ROWS: Record<System, Row[]> = {
		Windows: [web(d.web.Windows), app('Windows', '.exe'), docker(d.docker.desktop)],
		Mac: [web(d.web.Mac), app('Mac', '.dmg'), docker(d.docker.desktop)],
		Linux: [docker(d.docker.Linux), web(d.web.Linux), app('Linux', '.AppImage')],
		NAS: [docker(d.docker.nas)],
		phone: [web(d.web.phone), { icon: 'user-circle', title: d.mine.title, text: d.mine.text, href: `${resolve('/install')}#phone`, go: d.mine.go, goIcon: 'arrow-right' }]
	};
	let system = $state<System>('Windows');

	/** Отваря направо системата на човека. Без JavaScript остава Windows. */
	$effect(() => {
		const a = navigator.userAgent;
		if (/Android|iPhone|iPad/.test(a) || (/Mac/.test(a) && navigator.maxTouchPoints > 1)) system = 'phone';
		else if (/Mac/.test(a)) system = 'Mac';
		else if (/Linux|X11|CrOS/.test(a)) system = 'Linux';
	});

	const [win, mac, linux, nas, phone] = SYSTEMS;
	const files: Array<{ icon: IconName; name: string; for: Array<{ name: string; icon: IconName }>; link?: [string, string]; note?: string }> = [
		{ icon: 'browser', name: d.web.title, for: [win, mac, linux, phone], link: [resolve('/start'), 'domovapp.github.io/start'] },
		{ icon: 'app-window', name: d.app.title, for: [{ ...win, name: 'Windows .exe' }, { ...mac, name: 'Mac .dmg' }, { ...linux, name: 'Linux .AppImage' }], note: d.app.where },
		{ icon: 'hard-drives', name: d.docker.title, for: [linux, nas, win, mac], link: [YAML, 'compose.yaml'], note: d.docker.where },
		{ icon: 'file-code', name: d.node.title, for: [win, mac, linux], link: [`${REPO}/archive/refs/heads/main.zip`, d.node.file], note: d.node.where }
	];
	const help = $derived([
		{ text: d.help.empty, img: 'brand/sheet-empty.svg', file: 'shablon/domovapp-shablon.xlsx', label: `Excel, ${data.sizes.empty}` },
		{ text: d.help.filled, img: 'brand/sheet-filled.svg', file: 'shablon/domovapp-primer-popalnen.xlsx', label: `Excel, ${data.sizes.filled}` },
		{ text: d.help.notice, img: 'brand/obyava-a4-preview.webp', file: 'brand/obyava-a4.pdf', label: `PDF, ${data.sizes.notice}` }
	] as const);
</script>

<Frame here="/download">
	<section class="hero">
		<div class="in cols">
			<div class="say">
				<h1 class="big">{d.title}</h1>
				<p class="lead">{d.lead(data.releases[0].version, data.releases[0].date)}</p>
				<div class="systems" role="group" aria-label={d.system}>
					{#each SYSTEMS as s (s.id)}
						<button type="button" aria-pressed={system === s.id} onclick={() => (system = s.id)}><Icon name={s.icon} size={38} tone={system === s.id ? '' : 'light'} />{s.name}</button>
					{/each}
				</div>
			</div>
			<img class="art" src={asset('brand/banner-devices.svg')} alt={d.devices} width="520" height="256" />
		</div>
	</section>

	<section class="in results" aria-live="polite">
		<div class="panel">
			{#each ROWS[system] as r (r.title)}
				<div class="result">
					<span class={['pic', { off: !r.href }]}><Icon name={r.icon} size={42} /></span>
					<div class="what">
						<h2>{r.title} <span class={['state', { off: !r.href }]}>{r.href ? d.ready : d.soon}</span></h2>
						<p class="soft">{r.text}</p>
					</div>
					{#if r.href && r.goIcon}
						<div class="act">
							<a class="go" href={r.href}><Icon name={r.goIcon} size={22} tone="light" />{r.go}</a>
							{#if r.title !== d.mine.title}<a class="how" href={resolve('/install')}>{d.how}</a>{/if}
						</div>
					{/if}
				</div>
			{/each}
			<p class="tip"><Icon name="lightbulb" size={28} /><span>{d.hint}</span></p>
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
						<td data-l={d.all.from}>{#if f.link}<a href={f.link[0]}>{f.link[1]}</a>{f.note ? `, ${f.note}` : ''}{:else}{f.note}{/if}</td>
						<td data-l={d.all.state}>
							{#if f.link}<span class="st ok"><Icon name="check-circle" size={24} tone="deep" />{d.ready}</span>{:else}<span class="st soft"><Icon name="wrench" size={24} tone="quiet" />{d.soon}</span>{/if}
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</section>

	<section class="in gap">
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

	<section class="in gap versions">
		<div class="about">
			<h2 class="head">{d.versions.title}</h2>
			<p class="soft">{d.versions.text}</p>
		</div>
		<div class="log">
			<ol>
				{#each data.releases as r, i (r.version)}
					<li class={{ last: i === 0 }}>
						<h3>{r.version} <span class="soft">{r.date}{i === 0 ? `, ${d.versions.last}` : ''}</span></h3>
						{#if r.changes.length > 1}<ul>{#each r.changes as c (c)}<li>{c}</li>{/each}</ul>{:else}<p>{r.changes[0]}</p>{/if}
					</li>
				{/each}
			</ol>
			<a class="all" href="{REPO}/blob/main/CHANGELOG.md">{d.versions.all}</a>
		</div>
	</section>
</Frame>

<style>
	.hero {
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
	.systems {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(6.125rem, 1fr));
		gap: 10px;
		max-width: 580px;
		margin-top: 28px;
	}
	.systems button {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 6px;
		min-height: 98px;
		padding: 12px 4px;
		border: 2px solid var(--tone);
		border-radius: 18px;
		background: none;
		color: #fff;
		font-weight: 600;
		cursor: pointer;
		transition: background 0.15s ease;
	}
	.systems button:hover {
		background: rgba(133, 206, 209, 0.16);
	}
	.systems button[aria-pressed='true'] {
		border-color: #fff;
		background: #fff;
		color: var(--primary);
	}
	.results {
		margin-top: -84px;
	}
	.panel {
		border: 1px solid var(--edge);
		border-radius: 24px;
		background: #fff;
		overflow: hidden;
	}
	.result {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 18px 24px;
		padding: 28px;
		border-bottom: 1px solid var(--edge);
	}
	.pic {
		flex: none;
		width: 72px;
		height: 72px;
		border-radius: 20px;
		background: var(--tone-tint);
		display: flex;
		align-items: center;
		justify-content: center;
	}
	.pic.off,
	.state.off {
		background: #e9eeef;
		color: var(--soft);
	}
	.what {
		flex: 1 1 380px;
		min-width: 0;
	}
	.what h2 {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px 14px;
		margin: 0 0 4px;
		font-size: 1.5625rem;
		line-height: 1.2;
		letter-spacing: -0.01em;
	}
	.what p {
		margin: 0;
		max-width: 38em;
	}
	.state {
		padding: 3px 12px;
		border-radius: 999px;
		background: var(--tone-tint);
		color: var(--deep);
		font-size: 0.9375rem;
		font-weight: 600;
		letter-spacing: 0;
	}
	.act {
		flex: 0 1 292px;
		display: flex;
		flex-direction: column;
		gap: 4px;
	}
	.how {
		display: flex;
		align-items: center;
		justify-content: center;
		min-height: 44px;
		font-size: 1rem;
		font-weight: 600;
	}
	.tip {
		display: flex;
		align-items: center;
		gap: 12px;
		margin: 0;
		padding: 18px 28px;
		background: var(--bg);
		color: var(--soft);
		font-size: 1rem;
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
		.what,
		.act,
		.about,
		.log {
			flex-basis: 100%;
		}
		.result {
			padding: 24px 20px;
		}
	}
</style>
