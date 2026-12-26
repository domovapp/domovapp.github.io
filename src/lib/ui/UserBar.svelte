<script lang="ts">
	import { afterNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import { api, type Me } from '../store/remote.ts';
	import { session } from '../store/session.svelte.ts';
	import { t } from '../texts/index.ts';
	import { news } from './news.svelte.ts';
	import Pin from './Pin.svelte';
	import SecondStep from './SecondStep.svelte';
	import type { View } from './version.ts';

	let open = $state(false);
	let old = $state('');
	let password = $state('');
	let err = $state('');
	let msg = $state('');
	let second = $state(false);
	/** Какво човекът вече е видял на това устройство. Без запазване пак ще попита при следващото отваряне. */
	const SEEN = { version: 'domovapp-later', second: 'domovapp-later-second', phone: 'domovapp-seen-phone', tries: 'domovapp-seen-tries' };
	const read = (k: string) => {
		try {
			return localStorage.getItem(k);
		} catch {
			return null;
		}
	};
	const write = (k: string, v: string) => {
		try {
			localStorage.setItem(k, v);
		} catch {
			// Виж по-горе.
		}
	};
	const at = (p: '/version' | '/phone') => page.url.pathname.startsWith(resolve(p));

	/** Който вижда данните на всички, се подканя да включи втора защита. След „По-късно“ остава значката, а месец по-късно се пита пак. */
	let laterSecond = $state(Number(read(SEEN.second) ?? 0));
	const unprotected = $derived(!!session.me?.manages && !session.me.second);
	const remind = $derived(unprotected && !second && Date.now() - laterSecond > 30 * 864e5);
	/** Излязла е нова версия (RG-112): казва се веднъж за всяка, после остава значката до „Версия“ (RG-162). */
	const update = $derived(news.view);
	let laterVersion = $state(read(SEEN.version));
	const next = $derived(update?.next?.version ?? null);
	const failed = $derived(!!session.me?.admin && !!next && update?.state?.step === 'failed' && update.state.to === next);
	/** Който не може да обнови, я вижда само докато я прочете или отложи. */
	const tell = $derived(!!next && (!!session.me?.admin || next !== laterVersion));
	$effect(() => {
		if (next && !session.me?.admin && at('/version')) write(SEEN.version, (laterVersion = next));
	});
	/** Без адрес с https телефоните не влизат. Казва се, докато човекът отвори „На телефона“, и пак, ако адрес е имало и е спрял. */
	const noAddress = $derived(!!session.me?.admin && !session.url?.startsWith('https://') && location.protocol !== 'https:');
	let seenPhone = $state(read(SEEN.phone) === 'none');
	$effect(() => {
		if (!session.me?.admin) return;
		if (!noAddress) write(SEEN.phone, (seenPhone = false) || 'has');
		else if (at('/phone')) write(SEEN.phone, (seenPhone = true) && 'none');
	});
	/** Чужди опити за вход (RG-163): от три нагоре, а при вярна парола — и един. */
	let tries = $state.raw<{ tries: number; code: number; last: string | null }>({ tries: 0, code: 0, last: null });
	let seenTries = $state(read(SEEN.tries) ?? '');
	const strange = $derived(!!tries.last && (tries.code > 0 || tries.tries > 2) && tries.last > seenTries);
	const when = (iso: string) => new Date(iso).toLocaleString('bg-BG', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

	let asked = 0;
	function look(minutes = 5) {
		if (!session.me?.manages || document.hidden || Date.now() - asked < minutes * 60_000) return;
		asked = Date.now();
		void api<View>('GET', 'update').then((v) => (news.view = v), () => undefined);
		void api<typeof tries>('GET', 'alerts').then((x) => (tries = x), () => undefined);
	}
	$effect(() => look(0));
	afterNavigate(() => look());
	onMount(() => {
		const timer = setInterval(() => look(30), 60_000);
		return () => clearInterval(timer);
	});
	function known() {
		seenTries = tries.last ?? '';
		write(SEEN.tries, seenTries);
	}
	async function change(e: SubmitEvent) {
		e.preventDefault();
		err = msg = '';
		try {
			session.take(await api<{ user: Me }>('POST', 'password', { old, password }));
			msg = t.user.changed;
			tries = { tries: 0, code: 0, last: null };
			open = false;
		} catch (x) {
			err = (x as Error).message;
		}
		old = password = '';
	}
</script>

{#if session.me}
	<div class="bar">
		<span>{session.me.name}</span>
		{#if session.me.resident}<a href={resolve('/home')}>{t.home.mineLink}</a>{/if}
		{#if session.me.manages}<a href={resolve('/phone')}>{t.phone.link}{#if noAddress && !seenPhone}<Pin text={t.pin.phone} />{/if}</a><a href={resolve('/version')}>{t.version.title}{#if failed}<Pin tone="bad" text={t.pin.failed} />{:else if tell}<Pin tone="news" n={1} text={t.pin.version(next!)} />{/if}</a>{/if}
		<button class="lnk" onclick={() => { open = !open; err = msg = ''; }}>{t.user.profile}{#if strange}<Pin tone="bad" text={tries.code ? t.pin.code : t.pin.tries(tries.tries)} />{/if}</button>
		<button class="lnk" onclick={() => { second = !second; open = false; }}>{t.second.title}{#if unprotected}<Pin text={t.pin.second} />{/if}</button>
		<button class="lnk" onclick={() => session.out()}>{t.user.out}</button>
	</div>
	{#if remind}
		<div class="notice warn spread box"><span>{t.second.remind}</span><span class="row"><button class="btn small primary" onclick={() => (second = true)}>{t.second.turnOn}</button><button class="btn small" onclick={() => write(SEEN.second, String((laterSecond = Date.now())))}>{t.second.later}</button></span></div>
	{:else if next && next !== laterVersion && !at('/version')}
		<div class="notice spread box"><span>{t.version.notice(next)}</span><span class="row"><a class="btn small primary" href={resolve('/version')}>{t.version.see}</a><button class="btn small" onclick={() => write(SEEN.version, (laterVersion = next) ?? '')}>{t.version.later}</button></span></div>
	{/if}
	{#if second}<SecondStep onclose={() => (second = false)} />{/if}
	{#if msg}<p class="notice box" role="status">{msg}</p>{/if}
	{#if open}
		<form class="card stack box" onsubmit={change}>
			{#if strange}<div class="notice err spread" role="alert"><span>{tries.code ? t.pin.codeText(when(tries.last!)) : t.pin.triesText(tries.tries, when(tries.last!))}</span><button type="button" class="btn small" onclick={known}>{t.pin.me}</button></div>{/if}
			<input type="email" value={session.me.email} autocomplete="username" hidden readonly />
			<div class="fields">
				<label class="field">{t.user.old}<input type="password" bind:value={old} autocomplete="current-password" required /></label>
				<label class="field">{t.login.newPassword}<input type="password" bind:value={password} autocomplete="new-password" minlength="10" required /></label>
			</div>
			{#if err}<p class="notice err" role="alert">{err}</p>{/if}
			<div class="row"><button class="btn small primary">{t.user.change}</button><button type="button" class="btn small" onclick={() => (open = false)}>{t.user.cancel}</button></div>
		</form>
	{/if}
{/if}

<style>
	.bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: flex-end;
		gap: 6px 14px;
		max-width: 1180px;
		margin: 0 auto;
		padding: 10px 20px 0;
		font-size: 0.8125rem;
		color: var(--muted);
	}
	.bar a {
		color: var(--primary);
	}
	.lnk {
		padding: 0;
		border: 0;
		background: none;
		color: var(--primary);
		text-decoration: underline;
		cursor: pointer;
	}
	.box {
		width: calc(100% - 40px);
		max-width: 1140px;
		margin: 10px auto 0;
	}
</style>
