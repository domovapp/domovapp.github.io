<script lang="ts">
	import { resolve } from '$app/paths';
	import { api, type Me } from '../store/remote.ts';
	import { session } from '../store/session.svelte.ts';
	import { t } from '../texts/index.ts';
	import SecondStep from './SecondStep.svelte';

	let open = $state(false);
	let old = $state('');
	let password = $state('');
	let err = $state('');
	let msg = $state('');
	let second = $state(false);
	let later = $state(false);
	/** Който вижда данните на всички, се подканя при всяко отваряне, докато включи втора защита. */
	const remind = $derived(!!session.me?.manages && !session.me.second && !second && !later);
	async function change(e: SubmitEvent) {
		e.preventDefault();
		err = msg = '';
		try {
			session.take(await api<{ user: Me }>('POST', 'password', { old, password }));
			msg = t.user.changed;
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
		{#if session.me.manages}<a href={resolve('/phone')}>{t.phone.link}</a>{/if}
		<button class="lnk" onclick={() => { open = !open; err = msg = ''; }}>{t.user.profile}</button>
		<button class="lnk" onclick={() => { second = !second; open = false; }}>{t.second.title}</button>
		<button class="lnk" onclick={() => session.out()}>{t.user.out}</button>
	</div>
	{#if remind}
		<div class="notice warn spread box"><span>{t.second.remind}</span><span class="row"><button class="btn small primary" onclick={() => (second = true)}>{t.second.turnOn}</button><button class="btn small" onclick={() => (later = true)}>{t.second.later}</button></span></div>
	{/if}
	{#if second}<SecondStep onclose={() => (second = false)} />{/if}
	{#if msg}<p class="notice box" role="status">{msg}</p>{/if}
	{#if open}
		<form class="card stack box" onsubmit={change}>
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
		justify-content: flex-end;
		gap: 6px 14px;
		max-width: 1180px;
		margin: 0 auto;
		padding: 10px 20px 0;
		font-size: 0.8125rem;
		color: var(--muted);
	}
	a {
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
