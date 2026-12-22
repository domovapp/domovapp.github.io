<script lang="ts">
	let { text, label }: { text: string; label: string } = $props();
	let copied = $state(false);
	let open = $state(false);
	async function copy() {
		try {
			await navigator.clipboard.writeText(text);
			copied = true;
			setTimeout(() => (copied = false), 2500);
		} catch {
			// Без разрешение за клипборда текстът се показва, за да се копира на ръка.
			open = true;
		}
	}
</script>

<div class="stack">
	<div class="row"><button type="button" class="btn small" onclick={copy}>{copied ? '✓ Копирано' : label}</button><button type="button" class="btn small" onclick={() => (open = !open)}>{open ? 'Скрий текста' : 'Виж текста'}</button></div>
	{#if open}<pre>{text}</pre>{/if}
</div>

<style>
	pre {
		margin: 0;
		padding: 14px;
		max-height: 320px;
		overflow: auto;
		white-space: pre-wrap;
		font: inherit;
		font-size: 0.875rem;
		background: var(--off);
		border-radius: var(--radius-md);
	}
</style>
