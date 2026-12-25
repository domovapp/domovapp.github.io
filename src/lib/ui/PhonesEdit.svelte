<script lang="ts">
	import type { UsefulPhone } from '../core/types.ts';
	import { t } from '../texts/index.ts';
	import { callHref } from './call.ts';

	/** Важните телефони при домоуправителя (RG-134). onsave връща грешката или null. */
	let { phones, onsave }: { phones: UsefulPhone[]; onsave: (l: UsefulPhone[]) => Promise<string | null> } = $props();
	const f = t.folk;
	// svelte-ignore state_referenced_locally
	let list = $state(phones.map((p) => ({ name: p.name, phone: p.phone, note: p.note ?? '' })));
	let err = $state('');
	let done = $state(false);
	const usual = $derived(f.phonesUsual.filter((n) => !list.some((p) => p.name === n)));
	const add = (name = '') => {
		done = false;
		list.push({ name, phone: '', note: '' });
	};
	async function save(e: SubmitEvent) {
		e.preventDefault();
		err = '';
		done = false;
		const rows = $state.snapshot(list).map((p) => ({ name: p.name.trim(), phone: p.phone.trim(), note: p.note.trim() })).filter((p) => p.name || p.phone);
		for (const p of rows) {
			if (!p.name) return void (err = f.phoneBlank);
			if (!callHref(p.phone)) return void (err = f.phoneBad(p.name));
		}
		err = (await onsave(rows.map((p) => ({ name: p.name, phone: p.phone, ...(p.note ? { note: p.note } : {}) })))) ?? '';
		done = !err;
	}
</script>

<form class="card stack" onsubmit={save}>
	<h2>{f.phones}</h2>
	<p class="muted small">{f.phonesLead}</p>
	{#each list as p, i (i)}
		<div class="one">
			<input class="inp" bind:value={p.name} placeholder={f.phoneName} aria-label="{f.phoneName} {i + 1}" maxlength="60" />
			<input class="inp" type="tel" bind:value={p.phone} placeholder={f.phoneNo} aria-label="{f.phoneNo} {i + 1}" maxlength="30" autocomplete="off" />
			<input class="inp" bind:value={p.note} placeholder={f.phoneNote} aria-label="{f.phoneNote} {i + 1}" maxlength="80" />
			<button type="button" class="btn small" onclick={() => list.splice(i, 1)}>{f.phoneDrop}</button>
		</div>
	{/each}
	{#if list.length < 20}<div class="row"><span class="small muted">{f.phonesFill}</span>{#each usual as n (n)}<button type="button" class="btn small" onclick={() => add(n)}>+ {n}</button>{/each}<button type="button" class="btn small" onclick={() => add()}>+</button></div>{/if}
	{#if err}<p class="notice err" role="alert">{err}</p>{:else if done}<p class="notice" role="status">{f.phoneSaved}</p>{/if}
	{#if list.length || phones.length}<div><button class="btn primary">{f.phoneSave}</button></div>{/if}
</form>

<style>
	h2 {
		margin: 0;
		font-size: 1.125rem;
	}
	.one {
		display: grid;
		grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr) minmax(0, 1.2fr) auto;
		gap: 8px;
		align-items: center;
	}
	.inp {
		width: 100%;
	}
	@media (max-width: 700px) {
		.one {
			grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
			padding-bottom: 12px;
			border-bottom: 1px solid var(--line);
		}
		.one .btn {
			justify-self: start;
		}
	}
</style>
