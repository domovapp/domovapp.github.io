<script lang="ts">
	import { asset, resolve } from '$app/paths';
	import { onMount } from 'svelte';
	import Band from '#lib/site/Band.svelte';
	import Frame from '#lib/site/Frame.svelte';
	import Icon from '#lib/site/Icon.svelte';
	import type { IconName } from '#lib/site/icons.ts';
	import { REPO, SETUP } from '#lib/site/pages.ts';
	import InstallApp from '#lib/ui/InstallApp.svelte';
	import Qr from '#lib/ui/Qr.svelte';
	import { site, t } from '#lib/texts/index.ts';

	const s = site.install;
	interface Step {
		icon: IconName;
		/** Заглавие, какво да се направи и какво трябва да се види. */
		text: string[];
		cmd?: string;
	}
	const KINDS = [
		{ id: 'personal', icon: 'browser', x: s.personal },
		{ id: 'server', icon: 'desktop', x: s.server },
		{ id: 'docker', icon: 'hard-drives', x: s.docker },
		{ id: 'phone', icon: 'device-mobile', x: s.phone }
	] as const;
	type Kind = (typeof KINDS)[number]['id'];
	const COMPUTERS = [
		{ name: 'Windows', icon: 'desktop' },
		{ name: 'Mac', icon: 'laptop' },
		{ name: 'Linux', icon: 'terminal-window' }
	] as const;
	const PHONES = [
		{ name: 'iPhone', icon: 'device-mobile' },
		{ name: 'Android', icon: 'device-mobile' }
	] as const;

	let kind = $state<Kind>('server');
	/** На компютър кодът води телефона до същото място. */
	let onPhone = $state(true);
	let computer = $state<(typeof COMPUTERS)[number]['name']>('Windows');
	let phone = $state<(typeof PHONES)[number]['name']>('iPhone');
	let copied = $state('');
	const now = $derived(KINDS.find((k) => k.id === kind)!.x);
	const warn = $derived(kind === 'server' ? s.server[computer].warn : KINDS.filter((k) => k.id !== 'server').find((k) => k.id === kind)!.x.warn);
	const linux = $derived(computer === 'Linux');

	const steps = $derived.by((): Step[] => {
		if (kind === 'personal')
			return [
				{ icon: 'globe-simple', text: s.personal.open, cmd: 'domovapp.github.io/start' },
				{ icon: 'push-pin', text: s.personal.pin },
				{ icon: 'folder-open', text: s.personal.folder }
			];
		if (kind === 'server') {
			const x = s.server[computer];
			if ('lan' in x)
				return [
					{ icon: 'download-simple', text: x.get, cmd: `curl -LO ${SETUP.Linux}\nsudo apt install ./Domovapp-Server-Linux-x64.deb` },
					{ icon: 'plug', text: x.lan, cmd: 'sudo domovapp mrezha da' },
					{ icon: 'user-circle', text: x.first, cmd: 'domovapp adres' },
					{ icon: 'device-mobile', text: x.trial, cmd: 'sudo domovapp proba' }
				];
			return [
				{ icon: 'download-simple', text: x.get },
				{ icon: 'arrow-right', text: x.next },
				{ icon: 'user-circle', text: s.server.first },
				{ icon: 'device-mobile', text: x.trial }
			];
		}
		if (kind === 'docker')
			return [
				{ icon: 'download-simple', text: linux ? s.docker.engine : s.docker.desktop },
				{ icon: 'folder-open', text: linux ? s.docker.fileLinux : s.docker.file, cmd: linux ? 'mkdir domovapp && cd domovapp\ncurl -LO https://raw.githubusercontent.com/domovapp/domovapp.github.io/main/compose.yaml' : undefined },
				{ icon: 'play-circle', text: linux ? s.docker.runLinux : s.docker.run, cmd: 'docker compose up -d' },
				{ icon: 'key', text: s.docker.code, cmd: 'docker compose logs domovapp' },
				{ icon: 'user-circle', text: s.docker.first, cmd: 'http://localhost:8080' }
			];
		const iphone = phone === 'iPhone';
		return [
			{ icon: 'globe-simple', text: [s.phone.open, s.phone.openText, iphone ? s.phone.safari : s.phone.chrome] },
			{ icon: 'house-line', text: [s.phone.icon, iphone ? s.phone.iconIphone : s.phone.iconAndroid, s.phone.iconSee] },
			{ icon: 'bell', text: s.phone.push }
		];
	});

	/** Връзка като /install#phone отваря направо това, което трябва. */
	onMount(() => {
		const a = navigator.userAgent;
		if (/Android/.test(a)) phone = 'Android';
		if (/Mac/.test(a)) computer = 'Mac';
		else if (/Linux|X11/.test(a) && !/Android/.test(a)) computer = 'Linux';
		const want = location.hash.slice(1);
		const hit = KINDS.find((k) => k.id === want);
		const os = COMPUTERS.find((c) => c.name.toLowerCase() === want);
		if (hit) kind = hit.id;
		if (os) [kind, computer] = ['server', os.name];
		if (kind === 'server' && !SETUP[computer]) kind = 'docker';
		onPhone = /Android|iPhone|iPad/.test(a) || (/Mac/.test(a) && navigator.maxTouchPoints > 1);
		if (onPhone && !want) kind = 'phone';
	});

	function choose(k: Kind) {
		kind = k;
		// Инсталаторът за Mac още го няма.
		if (k === 'server' && !SETUP[computer]) computer = 'Windows';
	}
	async function copy(cmd: string) {
		try {
			await navigator.clipboard.writeText(cmd);
			copied = cmd;
		} catch {
			// Няма достъп до буфера: командата се вижда и се маркира на ръка.
		}
	}
</script>

{#snippet option(name: string, icon: IconName, on: boolean, pick: () => void)}
	<button class="pick os" id={name.toLowerCase()} type="button" aria-pressed={on} onclick={pick}><Icon name={icon} size={24} tone={on ? 'light' : ''} />{name}</button>
{/snippet}

<Frame here="/install">
	<Band photo={asset('brand/photo-server.webp')} alt={s.photo} position="50% 62%" eager>
		<h1 class="big">{s.title}</h1>
		<p class="lead">{s.lead}</p>
	</Band>

	<div class="in kinds" role="group" aria-label={s.what}>
		{#each KINDS as k (k.id)}
			<button class="pick" id={k.id} type="button" aria-pressed={kind === k.id} onclick={() => choose(k.id)}>
				<Icon name={k.icon} size={40} tone={kind === k.id ? 'light' : ''} /><span><strong>{k.x.name}</strong><span>{k.x.note}</span></span>
			</button>
		{/each}
	</div>

	<div class="in work" aria-live="polite">
		<aside>
			<h2>{now.title}</h2>
			<p class="soft">{now.need}</p>
			{#if kind !== 'personal'}
				<div class="oses" role="group" aria-label={s.system}>
					{#if kind !== 'phone'}
						{#each COMPUTERS.filter((x) => kind === 'docker' || SETUP[x.name]) as c (c.name)}{@render option(c.name, c.icon, computer === c.name, () => (computer = c.name))}{/each}
					{:else}
						{#each PHONES as c (c.name)}{@render option(c.name, c.icon, phone === c.name, () => (phone = c.name))}{/each}
					{/if}
				</div>
			{/if}
			<div class="warn"><Icon name="warning" size={32} tone="warn" /><p><strong>{warn[0]}</strong> {warn[1]}</p></div>
			<a class="ask" href="{REPO}/issues"><Icon name="chat-circle-text" tone="deep" />{s.help}</a>
		</aside>

		<div class="main">
			{#if kind === 'phone'}
				{#if onPhone}<div class="here"><InstallApp always /></div>
				{:else}<div class="here scan"><Qr text="https://domovapp.github.io/start" label={t.install.scanLabel} size={150} /><p>{t.install.scan}</p></div>{/if}
			{/if}
			<ol>
				{#each steps as x, i (x.text[0])}
					<li class="step">
						<div class="body">
							<div class="top"><span class="no">{i + 1}</span><h3>{x.text[0]}</h3><Icon name={x.icon} size={44} /></div>
							<div class="ind">
								<p>{x.text[1]}</p>
								{#if x.cmd}
									<div class="cmd"><code>{x.cmd}</code><button type="button" onclick={() => copy(x.cmd ?? '')}><Icon name="copy" size={22} />{copied === x.cmd ? s.copied : s.copy}</button></div>
								{/if}
								{#if x.text[2]}<p class="with hint"><Icon name="check-circle" tone="deep" /><span><strong>{s.see}</strong> {x.text[2]}</span></p>{/if}
							</div>
						</div>
					</li>
				{/each}
			</ol>
			<a class="go" href={resolve('/setup')}><Icon name="sliders-horizontal" size={22} tone="light" />{s.next}</a>
		</div>
	</div>
</Frame>

<style>
	.lead {
		color: var(--on);
	}
	.kinds {
		position: relative;
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(200px, 100%), 1fr));
		gap: 12px;
		margin-top: -34px;
	}
	.kinds .pick {
		scroll-margin-top: 120px;
		display: flex;
		align-items: center;
		gap: 14px;
		padding: 18px;
		border-radius: 20px;
		text-align: left;
	}
	.kinds .pick > span,
	.kinds strong {
		display: block;
		min-width: 0;
	}
	.kinds strong {
		font-size: 1.1875rem;
		line-height: 1.3;
	}
	.kinds span span {
		font-size: 0.9375rem;
	}
	.work {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		gap: 36px 64px;
		padding-top: 56px;
	}
	aside {
		flex: 1 1 290px;
		min-width: 0;
	}
	aside h2 {
		margin: 0 0 8px;
		font-size: 2rem;
		line-height: 1.18;
		letter-spacing: -0.018em;
	}
	aside > p {
		margin: 0 0 20px;
	}
	.oses {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-bottom: 24px;
	}
	.os {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 48px;
		padding: 0 16px 0 12px;
		border-radius: 999px;
		font-size: 1rem;
		font-weight: 600;
	}
	.warn {
		display: flex;
		gap: 14px;
		padding: 20px;
		border-radius: 18px;
		background: #fff1e0;
		color: #5c3200;
	}
	.warn p {
		margin: 0;
		font-size: 1rem;
	}
	.ask {
		display: inline-flex;
		align-items: center;
		gap: 10px;
		min-height: 48px;
		margin-top: 14px;
		font-weight: 600;
	}
	.here {
		margin-bottom: 16px;
	}
	.scan {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 16px 24px;
		padding: 20px 24px;
		border: 1px solid var(--edge);
		border-radius: 24px;
		background: #fff;
	}
	.scan p {
		flex: 1 1 240px;
		margin: 0;
	}
	.main {
		flex: 2.1 1 520px;
		min-width: 0;
	}
	ol {
		list-style: none;
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 16px;
		margin: 0 0 28px;
		padding: 0;
	}
	.cmd {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		margin-top: 16px;
		padding: 12px 12px 12px 20px;
		border-radius: 14px;
		background: var(--ink);
		color: #fff;
	}
	code {
		flex: 1 1 220px;
		min-width: 0;
		font-family: ui-monospace, Consolas, monospace;
		font-size: 1rem;
		overflow-wrap: anywhere;
		white-space: pre-wrap;
	}
	.cmd button {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 46px;
		padding: 0 18px 0 14px;
		border: 0;
		border-radius: 999px;
		background: var(--tone);
		color: var(--ink);
		font-size: 1rem;
		font-weight: 600;
		cursor: pointer;
		--i-tone: #e3f4f4;
	}
	.cmd button:hover {
		background: #a9dddf;
	}
	@media (max-width: 640px) {
		aside,
		.main {
			flex-basis: 100%;
		}
	}
	@media (min-width: 960px) {
		aside {
			position: sticky;
			top: 24px;
		}
	}
</style>
