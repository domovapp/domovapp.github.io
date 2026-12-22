<script lang="ts">
	import { onMount } from 'svelte';
	import { api } from '../store/remote.ts';
	import { t } from '../texts/index.ts';

	/** Пощата на сградата (RG-78): Gmail или друг доставчик. Записва се само ако пробният имейл тръгне. */
	let { house, onready }: { house: string; onready: () => void } = $props();
	const p = t.post;
	interface Saved {
		host?: string;
		port?: number;
		user?: string;
		from?: string;
		name?: string;
	}
	const GMAIL = 'smtp.gmail.com';
	let saved = $state.raw<Saved>({});
	let open = $state(false);
	let gmail = $state(true);
	let host = $state('');
	let port = $state(465);
	let user = $state('');
	let pass = $state('');
	let from = $state('');
	let name = $state('');
	let err = $state('');
	let msg = $state('');
	let busy = $state(false);

	const load = async () => (saved = await api<Saved>('GET', 'mail'));
	onMount(() => void load().catch((e) => (err = (e as Error).message)));
	function edit() {
		gmail = !saved.host || saved.host === GMAIL;
		host = saved.host ?? '';
		port = saved.port ?? 465;
		user = saved.user ?? '';
		from = saved.from && saved.from !== saved.user ? saved.from : '';
		name = saved.name ?? house;
		pass = err = msg = '';
		open = true;
	}
	async function save(e: SubmitEvent) {
		e.preventDefault();
		if (busy) return;
		busy = true;
		err = msg = '';
		try {
			const r = await api<{ to: string }>('POST', 'mail', { host: gmail ? GMAIL : host, port: gmail ? 465 : Number(port), user, pass, from: gmail ? '' : from, name, url: location.origin });
			msg = p.done(r.to);
			open = false;
			await load();
			onready();
		} catch (x) {
			err = (x as Error).message;
		}
		pass = '';
		busy = false;
	}
</script>

<section class="card stack">
	<h2>{p.title}</h2>
	<p class="muted small">{p.lead}</p>
	{#if err}<p class="notice err" role="alert">{err}</p>{:else if msg}<p class="notice" role="status">{msg}</p>{/if}
	{#if !open}
		{#if saved.from}<p class="small">{p.now(saved.from)}</p>{/if}
		<div><button class={['btn', !saved.from && 'primary']} onclick={edit}>{saved.from ? p.change : p.setup}</button></div>
	{:else}
		<form class="stack" onsubmit={save}>
			<div class="row" role="group" aria-label={p.kind}>
				<button type="button" class={['btn', 'small', gmail && 'primary']} aria-pressed={gmail} onclick={() => (gmail = true)}>{p.gmail}</button>
				<button type="button" class={['btn', 'small', !gmail && 'primary']} aria-pressed={!gmail} onclick={() => (gmail = false)}>{p.other}</button>
			</div>
			{#if gmail}<p class="muted small">{p.gmailHelp}</p>{/if}
			<div class="fields">
				{#if !gmail}
					<label class="field">{p.host}<input bind:value={host} placeholder="smtp.example.com" autocomplete="off" spellcheck="false" required /></label>
					<label class="field">{p.port}<input type="number" min="1" max="65535" bind:value={port} required /></label>
				{/if}
				<label class="field">{gmail ? p.email : p.user}<input bind:value={user} type={gmail ? 'email' : 'text'} autocomplete="off" spellcheck="false" required /></label>
				<label class="field">{saved.from ? p.passKeep : p.pass}<input type="password" bind:value={pass} autocomplete="off" required={!saved.from} /></label>
				{#if !gmail}<label class="field">{p.from}<input type="email" bind:value={from} autocomplete="off" /></label>{/if}
				<label class="field">{p.name}<input bind:value={name} maxlength="100" required /></label>
			</div>
			<div class="row"><button class="btn primary" disabled={busy}>{busy ? p.sending : p.save}</button><button type="button" class="btn" onclick={() => (open = false)}>{t.user.cancel}</button></div>
		</form>
	{/if}
</section>

<style>
	h2 {
		margin: 0;
		font-size: 1.125rem;
	}
</style>
