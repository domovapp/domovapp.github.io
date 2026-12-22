<script lang="ts">
	import type { ResidentView } from '../core/resident.ts';
	import type { FileRef, Unit } from '../core/types.ts';
	import { addFile } from '../store/files.ts';
	import { api } from '../store/remote.ts';
	import { t } from '../texts/index.ts';
	import FilePicker from './FilePicker.svelte';

	/** Съседът съобщава за повреда от телефона си (RG-84). */
	let { book, units, label, ondone }: { book: string; units: Unit[]; label: (u: Unit) => string; ondone: (v: ResidentView) => void } = $props();
	const n = t.issues;
	let open = $state(false);
	let title = $state('');
	let text = $state('');
	let unit = $state('');
	let files = $state.raw<File[]>([]);
	let err = $state('');
	let sent = $state(false);
	let busy = $state(false);
	async function send(e: SubmitEvent) {
		e.preventDefault();
		if (busy) return;
		busy = true;
		err = '';
		try {
			const refs: FileRef[] = [];
			for (const f of files) refs.push(await addFile(book, f, { root: 'home', imagesOnly: true }));
			ondone(await api<ResidentView>('POST', `home/${encodeURIComponent(book)}/issue`, { title, text, unit: unit || units[0]?.id, files: refs }));
			title = text = '';
			files = [];
			open = false;
			sent = true;
		} catch (x) {
			err = (x as Error).message;
		}
		busy = false;
	}
</script>

{#if sent}<p class="notice" role="status">{n.sent}</p>{/if}
{#if !open}
	<div><button class="btn" onclick={() => { open = true; sent = false; }}>{n.report}</button></div>
{:else}
	<form class="card stack" onsubmit={send}>
		<h2>{n.report}</h2>
		<p class="muted small">{n.reportLead}</p>
		<label class="field">{n.what}<input bind:value={title} maxlength="200" placeholder={n.whatHint} required /></label>
		<label class="field">{n.text}<textarea rows="3" bind:value={text} maxlength="2000"></textarea></label>
		{#if units.length > 1}<label class="field">{t.news.sheetUnit}<select bind:value={() => unit || units[0].id, (v) => (unit = v)}>{#each units as u (u.id)}<option value={u.id}>{label(u)}</option>{/each}</select></label>{/if}
		<FilePicker bind:files images max={3} />
		{#if err}<p class="notice err" role="alert">{err}</p>{/if}
		<div class="row"><button class="btn primary" disabled={busy}>{busy ? t.files.saving : n.send}</button><button type="button" class="btn" onclick={() => (open = false)}>{t.user.cancel}</button></div>
	</form>
{/if}

<style>
	h2 {
		margin: 0;
		font-size: 1.125rem;
	}
	p {
		margin: 0;
	}
</style>
