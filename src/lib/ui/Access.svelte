<script lang="ts">
	import { onDestroy, tick } from 'svelte';
	import { resolve } from '$app/paths';
	import type { Book, Unit } from '../core/types.ts';
	import { api } from '../store/remote.ts';
	import { t } from '../texts/index.ts';
	import { isLocal, outside } from './address.ts';
	import { unitLabel } from './labels.ts';
	import NoteSheet, { type Note } from './NoteSheet.svelte';
	import { printNode } from './print.ts';
	import Qr from './Qr.svelte';

	/** Достъпът на съседа за един имот и за другите на същия собственик: код на екрана (RG-129) и нова бележка (RG-126). */
	let { book, id, unit, canEdit }: { book: Book; id: string; unit: Unit; canEdit: boolean } = $props();
	const s = t.show;
	const at = $derived(`books/${encodeURIComponent(id)}`);
	/** Една бележка е за всички имоти на собственика. */
	const units = $derived(book.units.filter((u) => u.id === unit.id || (unit.owner && u.owner === unit.owner)).map((u) => u.id));
	const names = $derived(units.map((x) => unitLabel(book, book.units.find((u) => u.id === x)!)).join(', '));
	let devices = $state<number | null>(null);
	let err = $state('');
	let msg = $state('');
	let busy = $state(false);
	let stop = $state(false);
	let notes = $state.raw<Note[]>([]);
	let sheet = $state<HTMLElement>();

	const count = async () => {
		const { list } = await api<{ list: Array<{ unit: string; user: string; devices: number }> }>('GET', `${at}/residents`);
		return [...new Map(list.filter((r) => units.includes(r.unit)).map((r) => [r.user, r.devices])).values()].reduce((a, b) => a + b, 0);
	};
	const guard = async (fn: () => Promise<void>) => {
		if (busy) return;
		busy = true;
		err = msg = '';
		await fn().catch((e) => (err = (e as Error).message));
		busy = false;
	};
	$effect(() => {
		void units;
		count().then((n) => (devices = n), () => (devices = null));
	});

	// ── Код на екрана ──
	let box = $state<HTMLDialogElement>();
	let code = $state('');
	let until = $state(0);
	let over = $state(false);
	let entered = $state(false);
	let timer: ReturnType<typeof setInterval> | undefined;
	let lock: { release: () => Promise<void> } | undefined;
	const show = () =>
		guard(async () => {
			const before = await count();
			const r = await api<{ notes: Note[]; minutes: number }>('POST', `${at}/notes`, { units, temp: true });
			code = r.notes[0].code;
			until = Date.now() + r.minutes * 60_000;
			over = entered = false;
			box?.showModal();
			// Екранът да не изгасне, докато съседът търси камерата.
			lock = await (navigator as { wakeLock?: { request: (x: 'screen') => Promise<typeof lock> } }).wakeLock?.request('screen').catch(() => undefined);
			clearInterval(timer);
			timer = setInterval(async () => {
				if (Date.now() >= until) return void ((over = true), clearInterval(timer));
				const n = await count().catch(() => before);
				if (n > before && code) {
					entered = true;
					devices = n;
					clearInterval(timer);
				}
			}, 3000);
		});
	function closed() {
		clearInterval(timer);
		void lock?.release().catch(() => undefined);
		lock = undefined;
		code = '';
		count().then((n) => (devices = n), () => undefined);
	}
	onDestroy(() => {
		clearInterval(timer);
		void lock?.release().catch(() => undefined);
	});
	const clock = $derived(new Date(until).toLocaleTimeString('bg-BG', { hour: '2-digit', minute: '2-digit' }));

	const renew = () =>
		guard(async () => {
			const r = await api<{ notes: Note[]; stopped?: number }>('POST', `${at}/notes`, { units, ...(stop ? { stop: true } : {}) });
			notes = r.notes;
			await tick();
			if (sheet) printNode(sheet);
			notes = [];
			msg = r.stopped ? s.stopped(r.stopped) : '';
			stop = false;
			devices = await count();
		});
</script>

<section class="card stack" id="dostap">
	<h2>{s.title}</h2>
	{#if units.length > 1}<p class="muted small">{names}</p>{/if}
	{#if devices !== null}<p>{s.devices(devices)}</p>{/if}
	{#if err}<p class="notice err" role="alert">{err}</p>{:else if msg}<p class="notice" role="status">{msg}</p>{/if}
	<div class="row">
		{#if canEdit}<button class="btn primary" disabled={busy} onclick={show}>{s.button}</button>{/if}
		<a class="btn" href="{resolve('/home')}?as={encodeURIComponent(id)}&u={units.map(encodeURIComponent).join(',')}">{s.as}</a>
	</div>
	{#if canEdit}
		<details>
			<summary>{s.lost}</summary>
			<div class="stack in">
				<p class="muted small">{s.lostText}</p>
				{#if devices}<label class="check"><input type="checkbox" bind:checked={stop} /> {s.stop(devices)}</label>{/if}
				<div><button class="btn small" disabled={busy} onclick={renew}>{s.make}</button></div>
			</div>
		</details>
	{/if}
</section>

<dialog bind:this={box} onclose={closed} aria-label={s.button}>
	<div class="face">
		<p class="who">{names}</p>
		{#if entered}
			<p class="done" role="status">✓ {s.entered}</p>
		{:else if over}
			<p class="notice warn" role="alert">{s.over}</p>
		{:else if code}
			<div class="qr"><Qr text="{outside()}{resolve('/login')}#k-{code.replace('-', '')}" label={t.folk.noteQr} size={420} /></div>
			<p class="code num">{code}</p>
			<p>{s.aim}</p>
			{#if isLocal(outside())}<p class="notice warn small">{s.local}</p>{/if}
			<p class="muted small">{s.until(clock)}</p>
		{/if}
		<div class="row">
			{#if over}<button class="btn primary" onclick={() => { box?.close(); void show(); }}>{s.more}</button>{/if}
			<button class={['btn', !over && 'primary']} onclick={() => box?.close()}>{s.close}</button>
		</div>
	</div>
</dialog>

{#if notes.length}<div hidden><div bind:this={sheet}><NoteSheet {book} {notes} base={outside()} /></div></div>{/if}

<style>
	h2 {
		margin: 0;
		font-size: 1.125rem;
	}
	p {
		margin: 0;
	}
	summary {
		padding: 6px 0;
		cursor: pointer;
	}
	.in {
		margin-top: 8px;
	}
	dialog {
		width: 100vw;
		height: 100dvh;
		max-width: none;
		max-height: none;
		margin: 0;
		padding: 0;
		border: 0;
		background: var(--card);
		color: inherit;
	}
	.face {
		min-height: 100%;
		display: grid;
		align-content: center;
		justify-items: center;
		gap: 14px;
		max-width: 520px;
		margin: 0 auto;
		padding: 20px 20px calc(20px + env(safe-area-inset-bottom));
		text-align: center;
	}
	.who {
		font-size: 1.375rem;
		font-weight: 700;
		overflow-wrap: anywhere;
	}
	.qr {
		width: min(100%, 420px, 58dvh);
	}
	.qr :global(svg) {
		width: 100%;
		height: auto;
	}
	.code {
		font-size: 1.5rem;
		font-weight: 700;
		letter-spacing: 2px;
	}
	.done {
		font-size: 1.75rem;
		font-weight: 700;
		color: var(--paid-ink);
	}
</style>
