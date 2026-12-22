<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { onMount } from 'svelte';
	import { api, SERVER, type Me } from '#lib/store/remote.ts';
	import { session } from '#lib/store/session.svelte.ts';
	import { t } from '#lib/texts/index.ts';
	import Brand from '#lib/ui/Brand.svelte';

	/** Ключът от поканата е след #, затова не стига до логовете на прокси сървърите. */
	let token = $state('');
	let invited = $state<{ name: string; email: string } | null>(null);
	let code = $state('');
	let name = $state('');
	let email = $state('');
	let password = $state('');
	let err = $state('');
	let busy = $state(false);
	/** Паролата е вярна, чака се кодът от телефона (RG-66). */
	let second = $state(false);
	let otp = $state('');
	const mode = $derived(token && invited ? 'join' : session.setup ? 'setup' : 'login');

	onMount(async () => {
		if (!SERVER) return;
		token = location.hash.slice(1);
		if (!token) return;
		history.replaceState(null, '', location.pathname);
		try {
			invited = await api<{ name: string; email: string }>('POST', 'invited', { token });
		} catch (e) {
			token = '';
			err = (e as Error).message;
		}
	});

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		if (busy) return;
		busy = true;
		err = '';
		try {
			const body = mode === 'join' ? { token, password, otp } : mode === 'setup' ? { code, name, email, password } : { email, password, otp };
			const r = await api<{ user: Me; second?: boolean }>('POST', mode, body);
			if (r.second) second = true;
			else {
				session.take(r);
				await goto(resolve('/'));
			}
		} catch (x) {
			err = (x as Error).message;
		}
		if (!second) password = '';
		otp = '';
		busy = false;
	}
</script>

<svelte:head><title>{t.login.title} — Domovapp</title></svelte:head>

<div class="wrap">
	<header><Brand /></header>
	{#if !SERVER}
		<section class="card">{t.login.only}</section>
	{:else}
		<form class="card stack" onsubmit={submit}>
			<h1 class="title">{mode === 'join' ? t.login.joinTitle(invited!.name) : mode === 'setup' ? t.login.setupTitle : t.login.title}</h1>
			{#if second}
				<p class="muted">{t.second.ask}</p>
				<!-- svelte-ignore a11y_autofocus -->
				<label class="field">{t.second.code}<input bind:value={otp} autocomplete="one-time-code" autocapitalize="characters" autofocus required /></label>
			{:else}
			{#if mode !== 'login'}<p class="muted">{mode === 'join' ? t.login.joinLead : t.login.setupLead}</p>{/if}
			{#if mode === 'setup'}
				<label class="field">{t.login.code}<input bind:value={code} autocomplete="off" autocapitalize="characters" placeholder="XXXX-XXXX-XXXX" required /></label>
				<p class="muted small">{t.login.codeHint}</p>
				<label class="field">{t.login.name}<input bind:value={name} autocomplete="name" required /></label>
			{/if}
			{#if mode === 'join'}
				<label class="field">{t.login.email}<input type="email" value={invited!.email} autocomplete="username" readonly /></label>
			{:else}
				<label class="field">{t.login.email}<input type="email" bind:value={email} autocomplete="username" required /></label>
			{/if}
			<label class="field">{mode === 'login' ? t.login.password : t.login.newPassword}<input type="password" bind:value={password} autocomplete={mode === 'login' ? 'current-password' : 'new-password'} minlength={mode === 'login' ? undefined : 10} required /></label>
			{/if}
			{#if err || session.error}<p class="notice err" role="alert">{err || session.error}</p>{/if}
			<div class="row"><button class="btn primary" disabled={busy}>{mode === 'join' ? t.login.save : mode === 'setup' ? t.login.create : t.login.enter}</button>{#if second}<button type="button" class="btn" onclick={() => { second = false; password = err = ''; }}>{t.user.cancel}</button>{/if}</div>
			{#if mode === 'login' && !second}<p class="muted small">{t.login.forgot}</p>{/if}
		</form>
	{/if}
</div>

<style>
	.wrap {
		max-width: 460px;
	}
	header {
		margin: 24px 0 18px;
	}
</style>
