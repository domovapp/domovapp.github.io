<script lang="ts">
	import { afterNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import Icon from '../site/Icon.svelte';
	import { initials } from '../core/names.ts';
	import { SERVER } from '../store/remote.ts';
	import { session } from '../store/session.svelte.ts';
	import { t } from '../texts/index.ts';
	import { ALL } from './launch.ts';
	import { mine } from './mine.svelte.ts';
	import Pin from './Pin.svelte';

	/** Кръгчето с инициалите горе вдясно и менюто зад него (RG-166). Стои в горния ред на всяка страница на Server. */
	let open = $state(false);
	let button = $state<HTMLButtonElement>();
	const name = $derived(session.me?.name || session.me?.email || '');
	const letters = $derived(initials(name));
	afterNavigate(() => (open = false));
	function close() {
		if (!open) return;
		open = false;
		button?.focus();
	}
	function panel(x: 'password' | 'second') {
		open = false;
		mine.panel = x;
	}
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && close()} onclick={(e) => { if (open && !(e.target as Element).closest('.me')) open = false; }} />

{#if SERVER && session.me}
	<div class="me">
		<button bind:this={button} class={['face', { open }]} aria-expanded={open} aria-haspopup="true" aria-label="{t.user.me(name)}{mine.waits ? ` (${t.pin.waits(mine.waits)})` : ''}" title={name} onclick={() => (open = !open)}>
			{letters}
		</button>
		{#if mine.waits}<span class={['dot', { bad: mine.bad }]} aria-hidden="true">{mine.bad ? '!' : mine.waits}</span>{/if}
		{#if open}
			<button class="veil" aria-hidden="true" tabindex="-1" onclick={close}></button>
			<div class="sheet" role="group" aria-label={t.user.menu}>
				<div class="who"><span class="face big" aria-hidden="true">{letters}</span><p><strong>{session.me.name}</strong><span>{session.me.email}</span></p></div>
				{#if session.me.resident}<a href={resolve('/home')}><Icon name="receipt" size={28} /><b>{t.home.mineLink}</b></a>{/if}
				<a href="{resolve('/start')}{ALL}"><Icon name="buildings" size={28} /><b>{t.place.all}</b></a>
				{#if session.me.manages}
					<a href={resolve('/phone')}><Icon name="device-mobile" size={28} /><b>{t.phone.link}</b>{#if mine.phone}<Pin text={t.pin.phone} />{/if}</a>
					<a href={resolve('/version')}><Icon name="download-simple" size={28} /><b>{t.version.title}</b>{#if mine.failed}<Pin tone="bad" text={t.pin.failed} />{:else if mine.tell}<Pin tone="news" n={1} text={t.pin.version(mine.next!.version)} />{:else}<span class="now">{__VERSION__}</span>{/if}</a>
				{/if}
				<button onclick={() => panel('password')}><Icon name="lock-key" size={28} /><b>{t.user.profile}</b>{#if mine.strange}<Pin tone="bad" text={mine.tries.code ? t.pin.code : t.pin.tries(mine.tries.tries)} />{/if}</button>
				<button onclick={() => panel('second')}><Icon name="shield-check" size={28} /><b>{t.second.title}</b>{#if mine.unprotected}<Pin text={t.pin.second} />{:else if session.me.second}<span class="now">{t.second.isOn}</span>{/if}</button>
				<button class="out" onclick={() => session.out()}><Icon name="sign-out" size={28} /><b>{t.user.out}</b></button>
			</div>
		{/if}
	</div>
{/if}

<style>
	.me {
		position: relative;
		flex: none;
	}
	.face {
		position: relative;
		display: grid;
		place-items: center;
		width: 46px;
		height: 46px;
		padding: 0;
		border: 0;
		border-radius: 50%;
		background: var(--primary);
		color: #fff;
		font-size: 1rem;
		font-weight: 700;
		letter-spacing: 0.02em;
		cursor: pointer;
		transition: box-shadow 0.15s;
	}
	.face:hover,
	.face.open {
		box-shadow: 0 0 0 4px var(--tone);
	}
	.dot {
		position: absolute;
		pointer-events: none;
		top: -5px;
		right: -5px;
		display: grid;
		place-items: center;
		min-width: 1.375rem;
		height: 1.375rem;
		border: 2px solid var(--bg);
		border-radius: 999px;
		background: var(--accent);
		color: #13212b;
		font-size: 0.75rem;
		line-height: 1;
	}
	.dot.bad {
		background: var(--due);
		color: #fff;
	}
	.sheet {
		position: absolute;
		z-index: 25;
		top: calc(100% + 10px);
		right: 0;
		width: min(340px, calc(100vw - 40px));
		max-height: calc(100dvh - 100px);
		overflow: auto;
		padding: 8px;
		border: 1px solid var(--line);
		border-radius: var(--radius-lg);
		background: var(--card);
		box-shadow: 0 18px 48px rgb(19 33 43 / 0.2);
		transform-origin: 100% 0;
		animation: grow 0.14s ease-out;
	}
	@keyframes grow {
		from {
			opacity: 0;
			transform: scale(0.96);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.sheet {
			animation: none;
		}
	}
	.who {
		display: flex;
		align-items: center;
		gap: 14px;
		margin-bottom: 6px;
		padding: 14px;
		border-radius: var(--radius-md);
		background: var(--tone-tint);
	}
	.big {
		flex: none;
		width: 52px;
		height: 52px;
		font-size: 1.125rem;
		cursor: default;
	}
	.big:hover {
		box-shadow: none;
	}
	.who p {
		display: grid;
		min-width: 0;
		margin: 0;
	}
	.who strong {
		font-size: 1.0625rem;
		overflow-wrap: anywhere;
	}
	.who p span {
		font-size: 0.875rem;
		overflow-wrap: anywhere;
	}
	.sheet > a,
	.sheet > button {
		display: flex;
		align-items: center;
		gap: 14px;
		width: 100%;
		min-height: 52px;
		padding: 8px 14px;
		border: 0;
		border-radius: var(--radius-md);
		background: none;
		color: var(--ink);
		font: inherit;
		font-size: 1.0625rem;
		text-align: left;
		text-decoration: none;
		cursor: pointer;
	}
	.sheet > a:hover,
	.sheet > button:hover {
		background: var(--tone-tint);
	}
	.sheet b {
		flex: 1;
		min-width: 0;
		font-weight: 600;
	}
	.now {
		color: var(--muted);
		font-size: 0.9375rem;
	}
	.sheet > .out {
		margin-top: 6px;
		border-top: 1px solid var(--line);
		border-radius: 0 0 var(--radius-md) var(--radius-md);
	}
	/* На телефон менюто идва отдолу, където е палецът, а останалото потъмнява. */
	.veil {
		display: none;
	}
	@media (max-width: 640px) {
		.veil {
			position: fixed;
			z-index: 24;
			inset: 0;
			display: block;
			padding: 0;
			border: 0;
			border-radius: 0;
			background: rgb(19 33 43 / 0.45);
		}
		.sheet {
			position: fixed;
			inset: auto 0 0;
			width: auto;
			max-height: 86dvh;
			padding: 14px 14px max(14px, env(safe-area-inset-bottom));
			border: 0;
			border-radius: var(--radius-lg) var(--radius-lg) 0 0;
			transform-origin: 50% 100%;
		}
	}
	@media print {
		.me {
			display: none;
		}
	}
</style>
