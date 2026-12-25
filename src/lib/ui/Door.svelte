<script lang="ts">
	import { t } from '../texts/index.ts';
	import { houseLink, isHouse, saveHouse } from './door.ts';
	import { install } from './install.svelte.ts';
	import Scan from './Scan.svelte';
	import { kindOf } from './scan.ts';

	/** mine: запомнената сграда на това устройство. */
	let { mine = $bindable(null) }: { mine?: string | null } = $props();
	const d = t.door;
	let raw = $state('');
	let busy = $state(false);
	let err = $state('');
	/** Адресът е наред, но оттам не отговориха: човекът решава. */
	let doubt = $state<{ origin: string; href: string } | null>(null);
	const host = (origin: string) => new URL(origin).host;

	function enter(to: { origin: string; href: string }) {
		saveHouse(to.origin);
		// На iPhone сградата се отваря над приложението: отдолу остава нейният бутон, а не празната форма.
		mine = to.origin;
		location.href = to.href;
	}
	/** Личният код е в адреса след # и отива само в сградата: тук не се пази и не се записва. */
	async function scanned(text: string): Promise<string | null> {
		err = '';
		doubt = null;
		const to = houseLink(text, location.origin);
		if (!to) return t.scan.wrong[kindOf(text, location.origin)];
		if (await isHouse(to.origin)) {
			enter(to);
			return null;
		}
		// Код за вход, чийто сървър мълчи: човекът може да го отвори и така.
		if (to.href.includes('#')) doubt = to;
		return t.scan.silent(host(to.origin));
	}
	async function go(e: SubmitEvent) {
		e.preventDefault();
		err = '';
		doubt = null;
		const to = houseLink(raw, location.origin);
		if (!to) return void (err = d.bad);
		busy = true;
		const ok = await isHouse(to.origin);
		busy = false;
		if (ok) return enter(to);
		err = d.silent(host(to.origin));
		doubt = to;
	}
	function forget() {
		saveHouse(null);
		mine = null;
	}
</script>

{#if mine}
	<section class="card door spread" aria-label={d.mine}>
		<div class="say"><h2>{d.mine}</h2><p class="muted addr">{host(mine)}</p></div>
		<div class="row"><a class="btn primary" href={mine}>{d.open}</a><button class="btn" onclick={forget}>{d.forget}</button></div>
		{#if install.iosApp}<p class="muted small">{d.iphone}</p>{/if}
	</section>
{:else}
	<section class="card door stack">
		<h2>{d.title}</h2>
		<Scan onfound={scanned} />
		<p>{d.camera}</p>
		<form class="row" onsubmit={go}>
			<label class="field grow">{d.field}<input bind:value={raw} placeholder={d.example} inputmode="url" autocapitalize="none" autocorrect="off" spellcheck="false" required /></label>
			<button class="btn end" disabled={busy}>{busy ? d.checking : d.go}</button>
		</form>
		{#if err}<p class="notice err" role="alert">{err}</p>{/if}
		{#if doubt}<div><button type="button" class="btn small" onclick={() => doubt && enter(doubt)}>{d.anyway}</button></div>{/if}
		<p class="muted small">{d.lead} {install.iosApp ? d.iphone : d.icon}</p>
	</section>
{/if}

<style>
	h2,
	p {
		margin: 0;
	}
	h2 {
		font-size: 1.25rem;
	}
	form {
		align-items: flex-end;
	}
	.grow {
		flex: 1 1 240px;
		min-width: 0;
	}
	.end {
		align-self: flex-end;
	}
	.addr {
		overflow-wrap: anywhere;
	}
</style>
