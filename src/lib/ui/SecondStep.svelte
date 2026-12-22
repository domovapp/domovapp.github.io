<script lang="ts">
	import { api, type Me } from '../store/remote.ts';
	import { session } from '../store/session.svelte.ts';
	import { t } from '../texts/index.ts';
	import CopyText from './CopyText.svelte';
	import Qr from './Qr.svelte';

	/** Втора защита (RG-66): парола → QR → код → резервни кодове. */
	let { onclose }: { onclose: () => void } = $props();
	const s = t.second;
	let password = $state('');
	let otp = $state('');
	let key = $state.raw<{ key: string; uri: string } | null>(null);
	let codes = $state.raw<string[]>([]);
	let err = $state('');
	let busy = $state(false);

	async function go(fn: () => Promise<void>) {
		if (busy) return;
		busy = true;
		err = '';
		await fn().catch((e) => (err = (e as Error).message));
		busy = false;
	}
	const start = () =>
		go(async () => {
			key = await api('POST', 'otp/start', { password });
			password = '';
		});
	const on = () =>
		go(async () => {
			const r = await api<{ user: Me; codes: string[] }>('POST', 'otp/on', { otp });
			codes = r.codes;
			key = null;
			otp = '';
			session.take(r);
		});
	const off = () =>
		go(async () => {
			session.take(await api<{ user: Me }>('POST', 'otp/off', { password, otp }));
			onclose();
		});
	const submit = (e: SubmitEvent) => {
		e.preventDefault();
		if (session.me?.second) off();
		else if (key) on();
		else start();
	};
</script>

{#if codes.length}
	<div class="card stack box">
		<h2>{s.done}</h2>
		<p>{s.codesLead}</p>
		<ul class="num">{#each codes as c (c)}<li>{c}</li>{/each}</ul>
		<div class="row"><CopyText text={codes.join('\n')} label={s.copyCodes} /><button class="btn primary" onclick={onclose}>{s.saved}</button></div>
	</div>
{:else}
	<form class="card stack box" onsubmit={submit}>
		<h2>{s.title}</h2>
		{#if session.me?.second}
			<p class="muted small">{s.offLead}</p>
			<div class="fields">
				<label class="field">{t.login.password}<input type="password" bind:value={password} autocomplete="current-password" required /></label>
				<label class="field">{s.code}<input bind:value={otp} autocomplete="one-time-code" inputmode="numeric" required /></label>
			</div>
		{:else if key}
			<p>{s.scan}</p>
			<div class="row"><Qr text={key.uri} label={s.qr} /><p class="muted small key">{s.manual}<br /><strong class="num">{key.key.replace(/(.{4})(?=.)/g, '$1 ')}</strong></p></div>
			<label class="field narrow">{s.first}<input bind:value={otp} autocomplete="one-time-code" inputmode="numeric" placeholder="000000" required /></label>
		{:else}
			<p>{s.lead}</p>
			<label class="field narrow">{t.login.password}<input type="password" bind:value={password} autocomplete="current-password" required /></label>
		{/if}
		{#if err}<p class="notice err" role="alert">{err}</p>{/if}
		<div class="row"><button class="btn small primary" disabled={busy}>{session.me?.second ? s.off : key ? s.on : s.next}</button><button type="button" class="btn small" onclick={onclose}>{t.user.cancel}</button></div>
	</form>
{/if}

<style>
	h2 {
		margin: 0;
		font-size: 1.125rem;
	}
	.box {
		width: calc(100% - 40px);
		max-width: 1140px;
		margin: 10px auto 0;
	}
	.narrow {
		max-width: 260px;
	}
	.key {
		flex: 1 1 200px;
		margin: 0;
		overflow-wrap: anywhere;
	}
	ul {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(110px, 1fr));
		gap: 6px 14px;
		max-width: 520px;
		margin: 0;
		padding: 0;
		list-style: none;
		font-size: 1.0625rem;
		font-weight: 600;
	}
</style>
