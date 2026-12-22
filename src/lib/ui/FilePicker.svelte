<script lang="ts">
	import { MAX_FILES } from '../core/files.ts';
	import { t } from '../texts/index.ts';

	/** Избор на файлове. Качват се чак при запис на формата, за да не остане нищо излишно. */
	let { files = $bindable([]), images = false, max = MAX_FILES, label }: { files: File[]; images?: boolean; max?: number; label?: string } = $props();
	const accept = $derived(images ? 'image/*' : 'image/*,.pdf,.docx,.xlsx,.odt,.ods,.doc,.xls,.txt');
	function pick(e: Event & { currentTarget: HTMLInputElement }) {
		files = [...files, ...(e.currentTarget.files ?? [])].slice(0, max);
		e.currentTarget.value = '';
	}
</script>

<div class="pick">
	{#each files as f, i (i)}
		<span class="one"><span class="nm">{f.name}</span><button type="button" class="btn small" aria-label="{t.files.remove}: {f.name}" onclick={() => (files = files.filter((_, j) => j !== i))}>{t.files.remove}</button></span>
	{/each}
	{#if files.length < max}<label class="btn small">+ {label ?? (images ? t.files.photo : t.files.add)}<input type="file" {accept} multiple={max > 1} onchange={pick} /></label>{/if}
</div>

<style>
	.pick {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		align-items: center;
	}
	.one {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		max-width: 100%;
		font-size: 0.875rem;
	}
	.nm {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	label {
		position: relative;
		cursor: pointer;
	}
	/* Скрито за окото, но достъпно от клавиатурата. */
	input {
		position: absolute;
		inset: 0;
		opacity: 0;
		cursor: pointer;
		font-size: 0;
	}
	label:focus-within {
		outline: 2px solid var(--primary);
		outline-offset: 2px;
	}
</style>
