<script lang="ts">
	import { afterNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import Icon from '../site/Icon.svelte';
	import { api, type Me } from '../store/remote.ts';
	import { session } from '../store/session.svelte.ts';
	import { t } from '../texts/index.ts';
	import { mine } from './mine.svelte.ts';
	import Modal from './Modal.svelte';
	import { news } from './news.svelte.ts';
	import SecondStep from './SecondStep.svelte';
	import { parts } from './version.ts';

	/** Каквото Server казва над страницата: нова версия, втора защита, и прозорчетата за паролата. Кръгчето е в Avatar.svelte. */
	let old = $state('');
	let password = $state('');
	let err = $state('');
	let msg = $state('');
	let codes = $state(false);
	const at = (p: '/version' | '/phone') => page.url.pathname.startsWith(resolve(p));
	const when = (iso: string) => new Date(iso).toLocaleString('bg-BG', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

	$effect(() => {
		if (mine.fresh && !session.me?.admin && at('/version')) mine.laterVersion();
	});
	$effect(() => mine.sawPhone(at('/phone')));
	$effect(() => mine.open());
	afterNavigate(() => mine.look());
	onMount(() => {
		const timer = setInterval(() => mine.look(30), 60_000);
		return () => clearInterval(timer);
	});
	/** Първият ред от „Какво е ново“ казва за какво е версията. */
	const gist = $derived(parts(mine.next?.notes[0]?.items[0] ?? '').map((x) => x.text).join(''));

	function close() {
		mine.panel = '';
		codes = false;
		old = password = err = '';
	}
	async function change(e: SubmitEvent) {
		e.preventDefault();
		err = msg = '';
		try {
			session.take(await api<{ user: Me }>('POST', 'password', { old, password }));
			mine.forget();
			close();
			msg = t.user.changed;
		} catch (x) {
			err = (x as Error).message;
			old = password = '';
		}
	}
</script>

<svelte:document onvisibilitychange={() => mine.open(10)} />

{#if session.me}
	{#if mine.next && mine.fresh && !at('/version')}
		<section class="say card" aria-label={t.version.title}>
			<Icon name="sparkle" size={36} />
			<p><strong>{t.version.notice(mine.next.version)}</strong>{#if gist}<span class="muted">{gist}</span>{/if}</p>
			<span class="row"><a class="btn primary" href={resolve('/version')}>{session.me.admin && news.view?.way === 'installed' ? t.version.seeGo : t.version.see}</a><button class="btn" onclick={() => mine.laterVersion()}>{t.version.later}</button></span>
		</section>
	{:else if mine.remind && !mine.panel}
		<section class="say card" aria-label={t.second.title}>
			<Icon name="shield-check" size={36} />
			<p><strong>{t.second.remindTitle}</strong><span class="muted">{t.second.remind}</span></p>
			<span class="row"><button class="btn primary" onclick={() => (mine.panel = 'second')}>{t.second.turnOn}</button><button class="btn" onclick={() => mine.laterSecond()}>{t.second.later}</button></span>
		</section>
	{/if}
	{#if msg}<p class="notice box" role="status">{msg}</p>{/if}
	{#if mine.panel === 'second'}
		<Modal title={t.second.title} onclose={close} locked={codes}><SecondStep onclose={close} bind:codesOut={codes} /></Modal>
	{:else if mine.panel === 'password'}
		<Modal title={t.user.profile} onclose={close}>
			<form class="stack" onsubmit={change}>
				{#if mine.strange}<div class="notice err stack" role="alert"><p>{mine.tries.code ? t.pin.codeText(when(mine.tries.last!)) : t.pin.triesText(mine.tries.tries, when(mine.tries.last!))}</p><div><button type="button" class="btn small" onclick={() => mine.known()}>{t.pin.me}</button></div></div>{/if}
				<input type="email" value={session.me.email} autocomplete="username" hidden readonly />
				<label class="field">{t.user.old}<input type="password" bind:value={old} autocomplete="current-password" required /></label>
				<label class="field">{t.login.newPassword}<input type="password" bind:value={password} autocomplete="new-password" minlength="10" required /></label>
				{#if err}<p class="notice err" role="alert">{err}</p>{/if}
				<div class="row"><button class="btn primary">{t.user.change}</button><button type="button" class="btn" onclick={close}>{t.user.cancel}</button></div>
			</form>
		</Modal>
	{/if}
{/if}

<style>
	.say,
	.box {
		width: calc(100% - 40px);
		max-width: 1140px;
		margin: 16px auto 0;
	}
	.say {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 12px 16px;
		padding: 14px 18px;
		border-color: var(--tone-line);
		background: var(--tone-tint);
	}
	.say p {
		flex: 1 1 220px;
		display: grid;
		min-width: 0;
		margin: 0;
	}
	.say strong {
		font-size: 1.0625rem;
	}
	.say .muted {
		color: var(--ink);
		font-size: 0.9375rem;
	}
	.stack p {
		margin: 0;
	}
	@media print {
		.say,
		.box {
			display: none;
		}
	}
</style>
