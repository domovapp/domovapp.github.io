<script lang="ts">
	import { api } from '../store/remote.ts';
	import { session } from '../store/session.svelte.ts';
	import { t } from '../texts/index.ts';
	import PushToggle from './PushToggle.svelte';

	/** Профилът на съседа: как влиза, какви новини получава, изтриване. */
	export interface Info {
		email: string | null;
		phone: string | null;
		mail: boolean;
		push: string;
		mailWorks: boolean;
	}
	let { info = $bindable() }: { info: Info } = $props();
	const m = t.home.me;
	let email = $state('');
	let pin = $state('');
	let phone = $state('');
	let err = $state('');
	let msg = $state('');

	const go = async (fn: () => Promise<string | void>) => {
		err = msg = '';
		try {
			msg = (await fn()) ?? '';
		} catch (e) {
			err = (e as Error).message;
		}
	};
	const wantMail = (on: boolean) =>
		go(async () => {
			await api('POST', 'me/mail', { on });
			info.mail = on;
		});
	const addEmail = (e: SubmitEvent) => {
		e.preventDefault();
		go(async () => {
			await api('POST', 'me/email', { email });
			email = '';
			return m.emailSent;
		});
	};
	const savePin = (e: SubmitEvent) => {
		e.preventDefault();
		go(async () => {
			await api('POST', 'me/pin', { pin, phone });
			info.phone ??= phone;
			pin = '';
			return m.pinSaved;
		});
	};
	const forget = () => {
		if (confirm(m.forgetAsk))
			go(async () => {
				await api('POST', 'me/forget');
				session.gone();
			});
	};
</script>

<section class="card stack">
	<h2>{m.title}</h2>
	<p class="small">{session.me?.name}{info.phone ? `, ${info.phone.replace(/^359/, '0')}` : ''}{info.email ? `, ${info.email}` : ''}</p>
	{#if err}<p class="notice err" role="alert">{err}</p>{:else if msg}<p class="notice" role="status">{msg}</p>{/if}

	<PushToggle key={info.push} />
	{#if info.email}<label class="check"><input type="checkbox" checked={info.mail} onchange={async (e) => { const box = e.currentTarget; await wantMail(box.checked); box.checked = !!info?.mail; }} /> {m.mail}</label>
	{:else if info.mailWorks}
		<form class="row" onsubmit={addEmail}><input class="inp" type="email" bind:value={email} placeholder={m.email} aria-label={m.email} autocomplete="email" required /><button class="btn small">{m.add}</button></form>
	{/if}
	{#if !session.me?.manages}
		<details>
			<summary class="small">{info.phone ? m.savePin : m.setPin}</summary>
			<form class="row pad" onsubmit={savePin}>
				{#if !info.phone}<input class="inp" type="tel" bind:value={phone} placeholder="0888 123 456" aria-label={m.phone} autocomplete="tel" required />{/if}
				<input class="inp" type="password" inputmode="numeric" minlength="4" maxlength="8" bind:value={pin} placeholder={m.newPin} aria-label={m.newPin} autocomplete="new-password" required />
				<button class="btn small">{t.pay.save}</button>
			</form>
		</details>
		<div><button class="btn small danger" onclick={forget}>{m.forget}</button></div>
	{/if}
</section>

<style>
	h2 {
		margin: 0;
		font-size: 1.125rem;
	}
	.pad {
		margin-top: 10px;
	}
	p {
		margin: 0;
	}
</style>
