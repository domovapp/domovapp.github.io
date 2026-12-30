<script lang="ts">
	import { resolve } from '$app/paths';
	import { site } from '#lib/texts/index.ts';
	import Icon from './Icon.svelte';
	import type { IconName } from './icons.ts';
	import { SETUP, YAML } from './pages.ts';
	import type { System } from './system.ts';

	/** Какво се взема за избраната система: първо за кого е, после файлът. */
	let { system, level = 'h2', onhow }: { system: System; level?: 'h2' | 'h4'; /** На самата страница „Изтегляне“: стъпките са по-надолу. */ onhow?: (what: string) => void } = $props();
	const how = (what: string) => `${resolve('/download')}#${what}`;
	const d = site.download;
	interface Way {
		icon: IconName;
		/** Какво получава човекът. */
		who: string;
		lead: string;
		/** Какво се взема. */
		name: string;
		points: string[];
		text: string;
		href: string;
		go: string;
		goIcon: IconName;
		/** Кои стъпки отваря „Как се инсталира“. */
		how?: string;
		/** Още един файл за същото: ARM машините. */
		more?: [string, string];
		/** Готовият файл за Docker. */
		docker?: boolean;
		/** Какво още се подготвя. */
		later?: string;
	}
	const me = (text: string, ext: string): Way => ({ icon: 'browser', who: d.me.title, lead: d.me.lead, name: d.web.title, points: d.me.points, text, href: resolve('/start'), go: d.web.go, goIcon: 'arrow-right', how: 'personal', later: d.app.later(ext) });
	const all = (os: 'Windows' | 'Mac' | 'Linux', icon: IconName): Way => ({ icon, who: d.all4.title, lead: d.all4.lead, name: d.server.title(os), points: d.all4.points, text: d.server[os], href: SETUP[os], go: d.server.go[os], goIcon: 'download-simple', how: os.toLowerCase(), more: os === 'Linux' ? [SETUP.arm, d.server.arm] : undefined, docker: true });
	const WAYS: Record<System, Way[]> = {
		Windows: [me(d.web.Windows, '.exe'), all('Windows', 'desktop')],
		Mac: [me(d.web.Mac, '.dmg'), all('Mac', 'laptop')],
		Linux: [me(d.web.Linux, '.AppImage'), all('Linux', 'terminal-window')],
		NAS: [{ icon: 'hard-drives', who: d.all4.title, lead: d.all4.lead, name: d.docker.title, points: d.all4.points, text: d.docker.nas, href: YAML, go: d.docker.go, goIcon: 'download-simple', how: 'docker' }],
		phone: [
			{ icon: 'device-mobile', who: d.me.phone, lead: d.me.lead, name: d.web.onPhone, points: d.me.points, text: d.web.phone, href: resolve('/start'), go: d.web.go, goIcon: 'arrow-right', how: 'phone' },
			{ icon: 'user-circle', who: d.mate.title, lead: d.mate.lead, name: d.mine.title, points: d.mate.points, text: d.mine.text, href: how('phone'), go: d.mine.go, goIcon: 'arrow-right' }
		]
	};
</script>

<div class="ways">
	{#each WAYS[system] as w, i (w.who)}
		<div class={['way', { first: i === 0 && WAYS[system].length > 1 }]}>
			<div class="top">
				<span class="pic"><Icon name={w.icon} size={38} /></span>
				<div>
					<svelte:element this={level} class="who">{w.who}</svelte:element>
					<p class="name">{w.lead}</p>
				</div>
			</div>
			<ul>
				{#each w.points as x (x)}<li><Icon name="check-circle" size={24} tone="deep" />{x}</li>{/each}
			</ul>
			<p class="soft"><strong>{w.name}.</strong> {w.text}</p>
			<div class="act">
				<a class="go" href={w.href}><Icon name={w.goIcon} size={22} tone="light" />{w.go}</a>
				{#if w.how}<a class="how" href={how(w.how)} onclick={() => onhow?.(w.how!)}>{d.how}</a>{/if}
				{#if w.more}<a class="how" href={w.more[0]}>{w.more[1]}</a>{/if}
			</div>
			{#if w.docker}<p class="soft foot">{d.orDocker} <a href={YAML}>compose.yaml</a>, <a href={how('docker')} onclick={() => onhow?.('docker')}>{d.how.toLowerCase()}</a></p>{:else if w.later}<p class="soft foot">{w.later}</p>{/if}
		</div>
	{/each}
</div>
{#if WAYS[system].length > 1 && system !== 'phone'}<p class="tip soft"><Icon name="lightbulb" size={28} /><span>{d.hint}</span></p>{/if}

<style>
	.ways {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(360px, 100%), 1fr));
		border: 1px solid var(--edge);
		border-radius: 24px;
		background: #fff;
		overflow: hidden;
	}
	.way {
		display: flex;
		flex-direction: column;
		min-width: 0;
		padding: 32px;
		/* Чертата между двата начина: отдясно, а на телефон отдолу. */
		box-shadow: 0 0 0 1px var(--edge);
	}
	.way.first {
		background: var(--tone-tint);
	}
	.top {
		display: flex;
		align-items: center;
		gap: 18px;
	}
	.top > div {
		min-width: 0;
	}
	.pic {
		flex: none;
		width: 64px;
		height: 64px;
		border-radius: 18px;
		background: var(--tone-tint);
		display: flex;
		align-items: center;
		justify-content: center;
	}
	.first .pic {
		background: #fff;
	}
	.who {
		margin: 0;
		font-size: 1.6875rem;
		line-height: 1.15;
		letter-spacing: -0.015em;
	}
	.name {
		margin: 3px 0 0;
		font-weight: 600;
		color: var(--deep);
	}
	ul {
		list-style: none;
		display: grid;
		gap: 8px;
		margin: 22px 0 14px;
		padding: 0;
		font-weight: 600;
	}
	li {
		display: flex;
		align-items: flex-start;
		gap: 10px;
		line-height: 1.4;
	}
	.way > p.soft {
		margin: 0;
		max-width: 34em;
	}
	.act {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px 22px;
		margin-top: auto;
		padding-top: 24px;
	}
	.how {
		display: inline-flex;
		align-items: center;
		min-height: 44px;
		font-size: 1rem;
		font-weight: 600;
	}
	.way > p.foot {
		margin-top: 10px;
		font-size: 1rem;
	}
	.tip {
		display: flex;
		align-items: center;
		gap: 12px;
		margin: 16px 0 0;
		font-size: 1rem;
	}
	@media (max-width: 640px) {
		.way {
			padding: 26px 20px;
		}
		.act .go {
			width: 100%;
		}
	}
</style>
