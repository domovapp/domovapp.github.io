<script lang="ts">
	import { resolve } from '$app/paths';
	import type { Book } from '../core/types.ts';
	import { t } from '../texts/index.ts';
	import { unitLabel } from './labels.ts';
	import Qr from './Qr.svelte';

	export interface Note {
		units: string[];
		code: string;
	}
	/** Бележките за пощенските кутии (RG-77). base: адресът, който съседите ще отворят. */
	let { book, notes, base }: { book: Book; notes: Note[]; base: string } = $props();
	const f = t.folk;
	const login = $derived(base + resolve('/login'));
	const label = (ids: string[]) => ids.map((id) => unitLabel(book, book.units.find((u) => u.id === id)!)).join(', ');
</script>

<div class="notes">
	{#each notes as n (n.code)}
		<div class="note">
			<p class="small">{book.settings.name}</p>
			<h3>{label(n.units)}. {f.noteTitle}</h3>
			<p>{f.noteText}</p>
			<div class="in">
				<Qr text="{login}#k-{n.code.replace('-', '')}" label={f.noteQr} size={118} />
				<p>{f.noteHow(login.replace(/^https?:\/\//, ''))}<br /><strong class="code">{n.code}</strong></p>
			</div>
			<p class="small">{f.noteKeep}</p>
		</div>
	{/each}
</div>

<style>
	.notes {
		display: grid;
		grid-template-columns: 1fr 1fr;
	}
	.note {
		padding: 5mm;
		border: 1px dashed #999;
		font-size: 9.5pt;
		line-height: 1.35;
		break-inside: avoid;
	}
	h3 {
		margin: 0 0 1.5mm;
		font-size: 11.5pt;
	}
	p {
		margin: 0 0 1.5mm;
	}
	.small {
		font-size: 8pt;
	}
	.in {
		display: flex;
		gap: 4mm;
		align-items: center;
	}
	.code {
		font-size: 15pt;
		letter-spacing: 1px;
	}
</style>
