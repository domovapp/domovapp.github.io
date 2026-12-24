<script lang="ts">
	import { resolve } from '$app/paths';
	import { site } from '#lib/texts/index.ts';
	import Icon from './Icon.svelte';
	import type { IconName } from './icons.ts';
	import { SETUP, YAML } from './pages.ts';
	import type { System } from './system.ts';

	/** Какво се взема за избраната система. */
	let { system, level = 'h2' }: { system: System; level?: 'h2' | 'h4' } = $props();
	const d = site.download;
	interface Row {
		icon: IconName;
		title: string;
		text: string;
		/** Без href още го няма. */
		href?: string;
		go?: string;
		goIcon?: IconName;
		/** Кои стъпки отваря „Как се инсталира“. */
		how?: string;
		/** Още един файл за същото: ARM машините. */
		more?: [string, string];
	}
	const web = (text: string): Row => ({ icon: 'browser', title: d.web.title, text, href: resolve('/start'), go: d.web.go, goIcon: 'arrow-right', how: 'personal' });
	const app = (name: string, ext: string): Row => ({ icon: 'app-window', title: d.app.title, text: d.app.text(name, ext) });
	const docker = (text: string): Row => ({ icon: 'hard-drives', title: d.docker.title, text, href: YAML, go: d.docker.go, goIcon: 'download-simple', how: 'docker' });
	const server = (os: 'Windows' | 'Mac' | 'Linux', icon: IconName): Row => ({ icon, title: d.server.title(os), text: d.server[os], href: SETUP[os] || undefined, go: d.server.go[os], goIcon: 'download-simple', how: os.toLowerCase(), more: os === 'Linux' ? [SETUP.arm, d.server.arm] : undefined });
	const ROWS: Record<System, Row[]> = {
		Windows: [web(d.web.Windows), server('Windows', 'desktop'), docker(d.docker.desktop), app('Windows', '.exe')],
		Mac: [web(d.web.Mac), server('Mac', 'laptop'), docker(d.docker.desktop), app('Mac', '.dmg')],
		Linux: [server('Linux', 'terminal-window'), docker(d.docker.Linux), web(d.web.Linux), app('Linux', '.AppImage')],
		NAS: [docker(d.docker.nas)],
		phone: [{ ...web(d.web.phone), title: d.web.onPhone, how: 'phone' }, { icon: 'user-circle', title: d.mine.title, text: d.mine.text, href: `${resolve('/install')}#phone`, go: d.mine.go, goIcon: 'arrow-right' }]
	};
</script>

<div class="panel">
	{#each ROWS[system] as r (r.title)}
		<div class="result">
			<span class={['pic', { off: !r.href }]}><Icon name={r.icon} size={42} /></span>
			<div class="what">
				<svelte:element this={level} class="name">{r.title} <span class={['state', { off: !r.href }]}>{r.href ? d.ready : d.soon}</span></svelte:element>
				<p class="soft">{r.text}</p>
			</div>
			{#if r.href && r.goIcon}
				<div class="act">
					<a class="go" href={r.href}><Icon name={r.goIcon} size={22} tone="light" />{r.go}</a>
					{#if r.more}<a class="how" href={r.more[0]}>{r.more[1]}</a>{/if}
					{#if r.how}<a class="how" href="{resolve('/install')}#{r.how}">{d.how}</a>{/if}
				</div>
			{/if}
		</div>
	{/each}
	<p class="tip"><Icon name="lightbulb" size={28} /><span>{d.hint}</span></p>
</div>

<style>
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
	.name {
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
	@media (max-width: 640px) {
		.what,
		.act {
			flex-basis: 100%;
		}
		.result {
			padding: 24px 20px;
		}
	}
</style>
