<script lang="ts">
	import { goto } from '$app/navigation';
	import { asset, resolve } from '$app/paths';
	import { onMount } from 'svelte';
	import { formatEur } from '#lib/core/money.ts';
	import { allocate } from '#lib/core/allocate.ts';
	import { savedNames } from '#lib/store/db.ts';
	import { site } from '#lib/texts/index.ts';
	import Band from './Band.svelte';
	import Device from './Device.svelte';
	import Feature from './Feature.svelte';
	import Frame from './Frame.svelte';
	import Get from './Get.svelte';
	import Icon from './Icon.svelte';
	import Looks from './Looks.svelte';
	import Systems from './Systems.svelte';
	import type { IconName } from './icons.ts';
	import { link, REPO } from './pages.ts';
	import { mySystem, type System } from './system.ts';

	const h = site.home;

	/** Прозорците върху вечерната снимка, в проценти от нея: ляво, горе, ширина, височина. */
	const PANES: Array<[string, number, number, number, number]> = [
		['7', 31, 8.4, 6.1, 11.4],
		['8', 41.6, 11, 6, 7.4],
		['9', 52.6, 8, 4.5, 11.4],
		['4', 31, 30.6, 6.1, 11],
		['5', 41.6, 31.8, 6, 9],
		['6', 52.6, 30, 4.5, 11.4],
		['1', 31, 51.6, 6.1, 11.2],
		['2', 40.8, 49.4, 8.5, 12.4],
		['3', 52.6, 51.6, 4.5, 11]
	];
	/** Измислени сметки за девет имота. Делят се със същото ядро като в приложението. */
	const TOTALS: Array<[IconName, string, number]> = [
		['lightbulb', h.bills.light, 1665],
		['elevator', h.bills.lift, 3780],
		['broom', h.bills.clean, 4500],
		['wrench', h.bills.repair, 5940]
	];
	const parts = TOTALS.map(([icon, name, sum]) => ({ icon, name, shares: allocate(sum, PANES.map(([no]) => [no, 1])) }));
	const PAID: Record<string, number> = { '5': 0, '3': 1765 };
	const units = PANES.map(([no, x, y, w, high]) => {
		const bills = parts.map((p) => ({ icon: p.icon, name: p.name, sum: p.shares.get(no) ?? 0 }));
		const left = (PAID[no] ?? 2000) - bills.reduce((a, b) => a + b.sum, 0);
		return { no, x, y, w, high, bills, owes: left < 0, text: left < 0 ? h.owes(formatEur(-left)) : left > 0 ? h.ahead(formatEur(left)) : h.paid };
	});
	let picked = $state('5');
	const unit = $derived(units.find((u) => u.no === picked)!);

	/** Отваря направо системата на човека. Без JavaScript остава Windows. */
	let system = $state<System>('Windows');
	$effect(() => {
		system = mySystem();
	});

	/** Човек, който вече води книга на това устройство, търси нея, а не сайта. */
	let mine = $state<string[]>([]);
	onMount(async () => {
		if (matchMedia('(display-mode: standalone)').matches) return void goto(resolve('/start'), { replaceState: true });
		mine = await savedNames().catch(() => []);
	});

	const about = JSON.stringify({
		'@context': 'https://schema.org',
		'@type': 'SoftwareApplication',
		name: 'Domovapp',
		description: h.head.description,
		url: 'https://domovapp.github.io/',
		image: 'https://domovapp.github.io/brand/og.jpg',
		applicationCategory: 'FinanceApplication',
		operatingSystem: 'Windows, macOS, Linux, Android, iOS',
		inLanguage: 'bg',
		license: 'https://www.gnu.org/licenses/agpl-3.0.html',
		offers: { '@type': 'Offer', price: '0', priceCurrency: 'EUR' }
	}).replace(/</g, '\\u003c');
	const life = [
		{ icon: 'qr-code', x: h.life.note, img: 'brand/photo-note.webp' },
		{ icon: 'camera', x: h.life.lamp, img: 'brand/photo-lamp.webp' },
		{ icon: 'scroll', x: h.life.rulings, img: 'brand/photo-meeting.webp' }
	] as const;
	const next = [
		{ to: 'install', icon: 'app-window', name: site.nav.install, text: h.steps.install },
		{ to: 'setup', icon: 'sliders-horizontal', name: site.nav.setup, text: h.steps.setup }
	] as const;
</script>

<svelte:head>
	<link rel="preload" as="image" href={asset('brand/photo-evening.webp')} imagesrcset="{asset('brand/photo-evening-small.webp')} 1100w, {asset('brand/photo-evening.webp')} 1900w" imagesizes="(max-width: 900px) 1027px, 115vw" />
	<!-- eslint-disable-next-line svelte/no-at-html-tags — собствен текст, без данни от хора -->
	{@html `<script type="application/ld+json">${about}</` + 'script>'}
</svelte:head>

<Frame here="/">
	{#if mine.length}
		<a class="mine" href={resolve('/start')}><Icon name="house-line" /><span>{h.mine(mine[0], mine.length - 1)}</span><strong>{h.openMine}</strong></a>
	{/if}

	<section class="hero">
		<div class="in say">
			<div>
				<h1>{h.title}</h1>
				<p class="lead">{h.lead}</p>
				<p class="ask" id="sistema">{site.download.title}</p>
				<Systems bind:system />
				<div class="btns">
					<a class="go white" href="#vzemi"><Icon name="download-simple" size={22} tone="deep" />{h.getFor[system]}</a>
					<a class="go line" href={resolve('/demo')}><Icon name="play-circle" size={22} tone="light" />{h.demo}</a>
				</div>
				<ul class="facts">
					<li><Icon name="hand-coins" size={24} tone="light" />{h.facts.free}</li>
					<li><Icon name="code" size={24} tone="light" />{h.facts.open}</li>
					<li><Icon name="lock-key" size={24} tone="light" />{h.facts.yours}</li>
				</ul>
			</div>
		</div>
		<div class="scene">
			<div class="shot">
				<img src={asset('brand/photo-evening.webp')} srcset="{asset('brand/photo-evening-small.webp')} 1100w, {asset('brand/photo-evening.webp')} 1900w" sizes="(max-width: 900px) 1027px, 115vw" alt={h.photo} width="1900" height="814" fetchpriority="high" />
				{#each units as u (u.no)}
					<button type="button" class={['pane', { owes: u.owes }]} aria-pressed={u.no === picked} aria-label="{h.unit(u.no)}: {u.text}" style:--x={u.x} style:--y={u.y} style:--w={u.w} style:--h={u.high} onclick={() => (picked = u.no)}>
						<span class="glass"></span><span class="chip">{u.no} <span>{u.owes ? '!' : '✓'}</span></span>
					</button>
				{/each}
			</div>
			<div class="scrim"></div>
		</div>
		<div class="account" aria-live="polite">
			<div class="sheet">
				<p class="sum"><strong>{h.unit(unit.no)}</strong><strong class={['num', unit.owes ? 'due' : 'ok']}>{unit.text}</strong></p>
				<ul>
					{#each unit.bills as b (b.name)}
						<li><Icon name={b.icon} size={24} /><span>{b.name}<br /><strong class="num">{formatEur(b.sum)}</strong></span></li>
					{/each}
				</ul>
			</div>
			<p class="tap">{h.tap}</p>
		</div>
	</section>

	<section class="in gap" id="vzemi">
		<h2 class="head">{h.steps.title}</h2>
		<div class="first">
			<span class="nr" aria-hidden="true">1</span>
			<div><h3>{site.nav.download}</h3><p class="soft">{h.steps.download}</p></div>
			<a href="{link('/download')}#files">{h.steps.all}</a>
		</div>
		<div aria-live="polite"><Get {system} level="h4" /></div>
		<div class="steps">
			{#each next as s, i (s.to)}
				<a href="{link('/download')}#{s.to}">
					<span class="nr" aria-hidden="true">{i + 2}</span>
					<span><strong>{s.name}</strong><span class="soft">{s.text}</span></span>
					<Icon name="arrow-right" size={26} />
				</a>
			{/each}
		</div>
	</section>

	<Looks bind:system />

	<section class="in gap have">
		<div class="say2">
			<h2 class="head">{h.have.title}</h2>
			<p class="lead soft">{h.have.lead}</p>
		</div>
		<!-- Тетрадката отляво, а на празната маса до нея — същите данни, вече проверени. -->
		<div class="desk">
			<img src={asset('brand/photo-ledger.webp')} alt={h.have.ledger} width="1248" height="832" loading="lazy" />
			<div class="proof" role="img" aria-label={h.have.screen}>
				<p class="name">{h.have.check.title}</p>
				{#each h.have.check.rows as r (r[0])}<p class="line"><Icon name="check-circle" size={26} tone="deep" /><span>{r[0]}</span><strong class="num">{r[1]}</strong></p>{/each}
				<div class="doubt">
					<Icon name="warning" size={26} />
					<p><strong>{h.have.check.doubt[0]}</strong><br />{h.have.check.doubt[1]}</p>
					<p class="picks"><span class="yes">{h.have.check.fix}</span><span>{h.have.check.fine}</span></p>
				</div>
				<p class="make">{h.have.check.go}</p>
			</div>
		</div>
		<ol class="path">
			{#each h.have.steps as x, i (x[0])}
				<li><span class="nr small" aria-hidden="true">{i + 1}</span><div><h3>{x[0]}</h3><p class="soft">{x[1]}</p></div></li>
			{/each}
		</ol>
		<div class="after">
			<a class="go" href={resolve('/import')}><Icon name="arrow-right" size={22} tone="light" />{h.have.go}</a>
			<a class="plain" href={asset('shablon/domovapp-shablon.xlsx')} download>{h.have.sheet}</a>
		</div>
	</section>

	<section class="manager">
		<div class="in">
			<h2 class="head">{h.manager.title}</h2>
			<div class="four">
				<Feature icon="calculator" text={h.manager.split} white />
				<Feature icon="vault" text={h.manager.cash} white />
				<Feature icon="warning" text={h.manager.debts} white />
				<Feature icon="chart-bar" text={h.manager.report} white />
				<Feature icon="bank" text={h.manager.bank} white />
				<Feature icon="bell" text={h.manager.todo} white />
			</div>
			<p class="after"><a class="go soft-line" href={link('/features')}><Icon name="list-checks" size={22} tone="deep" />{h.manager.all}</a></p>
		</div>
	</section>

	<section class="in gap two flip">
		<div class="neighbor">
			<img src={asset('brand/photo-voting.webp')} alt={h.neighbor.photo} width="1300" height="867" loading="lazy" />
			<div class="phone"><Device><img src={asset('brand/screen-phone-2.webp')} alt={h.neighbor.screen} width="780" height="1652" loading="lazy" /></Device></div>
		</div>
		<div class="txt">
			<h2 class="head">{h.neighbor.title}</h2>
			<div class="list">
				<Feature icon="receipt" text={h.neighbor.sum} />
				<Feature icon="folder-open" text={h.neighbor.docs} />
				<Feature icon="check-square" text={h.neighbor.vote} />
				<Feature icon="bell" text={h.neighbor.news} />
				<Feature icon="eye-slash" text={h.neighbor.others} />
			</div>
			<p class="soft only">{h.neighbor.only} <a href="{link('/features')}#folk">{h.neighbor.all}</a></p>
		</div>
	</section>

	<section class="in gap">
		<h2 class="head">{h.life.title}</h2>
		<div class="life">
			{#each life as l (l.icon)}
				<figure>
					<img src={asset(l.img)} alt={l.x[2]} width="1000" height="750" loading="lazy" />
					<figcaption>
						<h3><Icon name={l.icon} size={28} />{l.x[0]}</h3>
						<p class="soft">{l.x[1]}</p>
					</figcaption>
				</figure>
			{/each}
		</div>
	</section>

	<div class="free">
		<Band photo={asset('brand/photo-neighbours.webp')} alt={h.free.photo}>
			<h2 class="head">{h.free.title}</h2>
			<p class="lead">{h.free.text}</p>
			<p class="lead">{h.free.data}</p>
			<a class="go line" href={REPO}><Icon name="code" size={22} tone="light" />{h.free.code}</a>
		</Band>
	</div>
</Frame>

<style>
	.mine {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: center;
		gap: 6px 14px;
		padding: 12px 24px;
		background: var(--tone-tint);
		text-decoration: none;
	}
	:global(.site) .mine {
		color: var(--ink);
	}
	.mine strong {
		color: var(--primary);
		text-decoration: underline;
	}

	/* Входът вечер: прозорците на снимката се натискат. */
	.hero {
		position: relative;
		background: var(--night);
		color: #fff;
		overflow: hidden;
	}
	.say {
		position: relative;
		z-index: 2;
		display: flex;
		align-items: center;
		min-height: max(49vw, 626px);
		pointer-events: none;
	}
	.say > div {
		max-width: 520px;
		pointer-events: auto;
	}
	h1 {
		margin: 0 0 18px;
		font-size: clamp(2.375rem, 4.7vw, 3.625rem);
		line-height: 1.05;
		letter-spacing: -0.028em;
		font-weight: 800;
	}
	.hero .lead {
		font-size: 1.25rem;
		color: #ddeff0;
		max-width: 25em;
	}
	.btns {
		display: flex;
		flex-wrap: wrap;
		gap: 12px;
		margin: 18px 0 22px;
	}
	.facts {
		list-style: none;
		display: flex;
		flex-wrap: wrap;
		gap: 8px 22px;
		margin: 0;
		padding: 0;
		font-size: 1rem;
		color: #ddeff0;
	}
	.facts li {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.scene {
		position: absolute;
		inset: 0;
		overflow: hidden;
	}
	.shot {
		position: absolute;
		top: 0;
		left: 17vw;
		height: 100%;
		aspect-ratio: 1900 / 814;
		container-type: size;
	}
	.shot img {
		display: block;
		width: 100%;
		height: 100%;
		max-width: none;
		object-fit: cover;
	}
	.scrim {
		position: absolute;
		inset: 0;
		background: linear-gradient(90deg, #0b3f45 18%, rgba(11, 63, 69, 0.9) 30%, rgba(11, 63, 69, 0) 50%);
		pointer-events: none;
	}
	.pane {
		position: absolute;
		left: calc((var(--x) + var(--w) / 2) * 1%);
		top: calc(var(--y) * 1%);
		width: max(var(--w) * 1%, 4.5rem);
		height: calc(var(--h) * 1% + 14px);
		transform: translateX(-50%);
		padding: 0;
		border: 0;
		background: none;
		cursor: pointer;
	}
	.glass {
		position: absolute;
		top: 0;
		left: 50%;
		width: calc(var(--w) * 1cqw);
		height: calc(var(--h) * 1cqh);
		transform: translateX(-50%);
		border: 3px solid var(--tone);
		border-radius: 6px;
		background: rgba(133, 206, 209, 0.12);
		transition: background 0.15s ease;
	}
	.pane:hover .glass {
		background: rgba(133, 206, 209, 0.38);
	}
	.pane.owes .glass {
		border-color: #f2a7a1;
		background: rgba(179, 38, 30, 0.42);
	}
	.pane[aria-pressed='true'] .glass {
		border-color: #fff;
	}
	.pane:not(.owes)[aria-pressed='true'] .glass {
		background: rgba(133, 206, 209, 0.34);
	}
	.chip {
		position: absolute;
		bottom: 0;
		left: 50%;
		transform: translateX(-50%);
		display: flex;
		gap: 6px;
		padding: 1px 10px;
		border-radius: 999px;
		background: var(--tone);
		color: var(--ink);
		font-size: 0.9375rem;
		font-weight: 700;
		line-height: 1.5;
		white-space: nowrap;
	}
	.owes .chip {
		background: var(--due-tint);
		color: var(--due);
	}
	.account {
		position: absolute;
		z-index: 3;
		left: max(48vw, calc(50vw - 40px));
		bottom: 18px;
		width: 464px;
		max-width: 50vw;
		border-radius: 18px;
		background: #0a3339;
		overflow: hidden;
	}
	.sheet {
		padding: 14px 18px;
		border-radius: 18px;
		background: #fff;
		color: var(--ink);
	}
	.sum {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: 0 12px;
		margin: 0 0 8px;
		font-size: 1.1875rem;
	}
	.sum .num {
		font-size: 1.4375rem;
	}
	.sheet ul {
		list-style: none;
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: 4px;
		margin: 0;
		padding: 0;
	}
	.sheet li {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: 0.875rem;
		line-height: 1.25;
		color: var(--soft);
	}
	.sheet li strong {
		color: var(--ink);
		white-space: nowrap;
	}
	.tap {
		margin: 0;
		padding: 8px 18px 10px;
		font-size: 0.9375rem;
	}

	.two {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 44px 72px;
	}
	.two.flip {
		flex-wrap: wrap-reverse;
	}
	.txt {
		flex: 1 1 360px;
		min-width: 0;
	}
	.list {
		display: grid;
		gap: 20px;
		margin-top: 26px;
	}
	.only {
		margin: 22px 0 0;
		font-size: 1rem;
	}
	/* „Имате таблица?“: широка снимка, а картата стои върху празната част на масата. */
	.desk {
		position: relative;
		margin-top: 30px;
	}
	.desk > img {
		display: block;
		width: 100%;
		height: 500px;
		object-fit: cover;
		object-position: 0 62%;
		border-radius: 26px;
	}
	.proof {
		position: absolute;
		top: 50%;
		right: 40px;
		width: 400px;
		padding: 22px 24px 24px;
		border-radius: 22px;
		background: #fff;
		box-shadow: 0 2px 6px rgb(19 20 20 / 0.18), 0 26px 60px rgb(19 20 20 / 0.42);
		transform: translateY(-50%);
	}
	.proof p {
		margin: 0;
	}
	.proof .name {
		margin-bottom: 8px;
		font-size: 1.3125rem;
		font-weight: 700;
		letter-spacing: -0.01em;
	}
	.proof .line {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 9px 0;
		border-bottom: 1px solid var(--edge);
	}
	.line span {
		flex: 1;
	}
	.doubt {
		display: grid;
		grid-template-columns: auto 1fr;
		gap: 4px 12px;
		margin: 14px 0 16px;
		padding: 13px 14px;
		border-radius: 14px;
		background: #fff1e3;
		font-size: 1rem;
		line-height: 1.4;
	}
	.proof .picks {
		grid-column: 2;
		display: flex;
		gap: 8px;
		padding-top: 6px;
	}
	.picks span {
		padding: 3px 16px;
		border-radius: 999px;
		background: #fff;
		font-weight: 700;
	}
	.picks .yes {
		background: var(--primary);
		color: #fff;
	}
	.proof .make {
		padding: 11px;
		border-radius: 999px;
		background: var(--primary);
		color: #fff;
		font-weight: 700;
		text-align: center;
	}
	.path {
		list-style: none;
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(300px, 100%), 1fr));
		gap: 18px 32px;
		margin: 32px 0 0;
		padding: 0;
	}
	.path li {
		display: flex;
		gap: 16px;
	}
	.path h3 {
		margin: 4px 0 2px;
		font-size: 1.1875rem;
		line-height: 1.3;
	}
	.path p {
		margin: 0;
	}
	.after {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px 24px;
		margin: 28px 0 0;
	}
	.plain {
		display: inline-flex;
		align-items: center;
		min-height: 44px;
		font-weight: 600;
	}

	.manager {
		margin-top: 92px;
		padding: 72px 0;
		background: var(--tone-tint);
	}
	.manager .head {
		max-width: 18em;
	}
	.four {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(300px, 100%), 1fr));
		gap: 26px 36px;
		margin: 32px 0 0;
	}

	.neighbor {
		flex: 1.3 1 440px;
		min-width: 0;
		position: relative;
		padding-bottom: 56px;
	}
	.neighbor > img {
		display: block;
		width: 100%;
		height: auto;
		aspect-ratio: 5 / 4;
		object-fit: cover;
		object-position: 30% 50%;
		border-radius: 20px;
	}
	.phone {
		position: absolute;
		right: 18px;
		bottom: 0;
		width: min(35%, 208px);
	}

	.life {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(300px, 100%), 1fr));
		gap: 36px 28px;
		margin-top: 28px;
	}
	figure {
		margin: 0;
	}
	figure img {
		display: block;
		width: 100%;
		height: auto;
		aspect-ratio: 4 / 3;
		object-fit: cover;
		border-radius: 18px;
	}
	figcaption h3 {
		display: flex;
		align-items: center;
		gap: 10px;
		margin: 18px 0 4px;
		font-size: 1.25rem;
		line-height: 1.3;
	}
	figcaption p {
		margin: 0;
	}

	.free {
		margin-top: 92px;
	}
	.free .lead {
		margin-bottom: 14px;
		color: var(--on);
	}
	.free .go {
		margin-top: 12px;
	}

	#vzemi {
		scroll-margin-top: 16px;
	}
	.first {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 10px 20px;
		margin: 26px 0 18px;
	}
	.first > div {
		flex: 1 1 240px;
		min-width: 0;
	}
	.first h3,
	.steps strong {
		display: block;
		margin: 0;
		font-size: 1.4375rem;
		line-height: 1.25;
	}
	.first p {
		margin: 2px 0 0;
	}
	.first > a {
		display: inline-flex;
		align-items: center;
		min-height: 44px;
		font-weight: 600;
	}
	.nr {
		flex: none;
		width: 52px;
		height: 52px;
		display: grid;
		place-items: center;
		border-radius: 50%;
		background: var(--primary);
		color: #fff;
		font-size: 1.5rem;
		line-height: 1;
		font-weight: 800;
	}
	.nr.small {
		width: 38px;
		height: 38px;
		font-size: 1.125rem;
	}
	.steps {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(340px, 100%), 1fr));
		gap: 20px;
		margin-top: 20px;
	}
	.steps a {
		display: flex;
		align-items: center;
		gap: 20px;
		min-width: 0;
		padding: 24px;
		border: 1px solid var(--edge);
		border-radius: 24px;
		background: #fff;
		text-decoration: none;
	}
	.steps a > span:nth-child(2) {
		flex: 1;
		min-width: 0;
	}
	:global(.site) .steps a {
		color: var(--ink);
	}
	.steps a:hover {
		border-color: var(--primary);
	}
	.ask {
		margin: 24px 0 12px;
		font-size: 1.125rem;
		font-weight: 600;
	}

	@media (max-width: 900px) {
		.say {
			min-height: 0;
			padding-top: 36px;
			padding-bottom: 28px;
		}
		.scene {
			position: relative;
			inset: auto;
			height: 440px;
		}
		.shot {
			left: max(50vw - 491px, -302px);
		}
		.scrim {
			background: linear-gradient(180deg, #0b3f45 0, rgba(11, 63, 69, 0) 16%);
		}
		.account {
			position: relative;
			left: auto;
			bottom: auto;
			width: auto;
			max-width: 464px;
			margin: -112px auto 0;
		}
		.hero {
			padding-bottom: 28px;
		}
		.sheet li {
			flex-direction: column;
			gap: 2px;
			text-align: center;
		}
	}
	@media (max-width: 860px) {
		.desk > img {
			height: auto;
			aspect-ratio: 5 / 4;
			object-position: 12% 50%;
		}
		.proof {
			position: relative;
			top: auto;
			right: auto;
			width: auto;
			max-width: 440px;
			margin: -92px auto 0;
			transform: none;
			box-shadow: 0 2px 6px rgb(19 20 20 / 0.12), 0 18px 44px rgb(19 33 43 / 0.26);
		}
	}
	@media (max-width: 500px) {
		.account {
			margin-left: 16px;
			margin-right: 16px;
		}
		.proof {
			margin-left: 14px;
			margin-right: 14px;
			padding: 20px 18px;
		}
		.neighbor,
		.txt {
			flex-basis: 100%;
		}
	}
	/* На телефон: снимката е до текста, а не над него. Страницата се чете с няколко движения на пръста. */
	@media (max-width: 640px) {
		.life {
			gap: 22px;
		}
		figure {
			display: flex;
			align-items: flex-start;
			gap: 16px;
		}
		figure img {
			flex: none;
			width: 34%;
			aspect-ratio: 1;
			border-radius: 14px;
		}
		figcaption h3 {
			margin-top: 0;
		}
		.steps {
			gap: 12px;
		}
		.steps a {
			padding: 16px;
			gap: 14px;
		}
		.manager {
			margin-top: 68px;
			padding: 52px 0;
		}
		/* Само имената: подробностите са в „Какво може“, връзката е отдолу. */
		.four {
			grid-template-columns: repeat(2, minmax(0, 1fr));
			gap: 18px 12px;
			margin-top: 22px;
		}
		.four :global(.feature) {
			align-items: center;
			gap: 12px;
		}
		.four :global(p) {
			display: none;
		}
		.free {
			margin-top: 68px;
		}
	}
</style>
