<script lang="ts">
	import { onMount } from 'svelte';

	interface Props {
		onfiles: (files: File[]) => void;
		accept: string;
		title: string;
		hint: string;
		multiple?: boolean;
	}
	let { onfiles, accept, title, hint, multiple = false }: Props = $props();
	let over = $state(false);

	let input: HTMLInputElement;
	// На бавен телефон файлът може да е избран, преди страницата да се е събудила: тогава събитието вече е минало.
	onMount(pick);
	function pick() {
		const files = [...(input.files ?? [])];
		// Така същият файл може да се избере пак след поправка.
		input.value = '';
		if (files.length) onfiles(files);
	}
	function drop(e: DragEvent) {
		e.preventDefault();
		over = false;
		const files = [...(e.dataTransfer?.files ?? [])];
		if (files.length) onfiles(multiple ? files : files.slice(0, 1));
	}
</script>

<label class={['drop', over && 'over']} ondragover={(e) => { e.preventDefault(); over = true; }} ondragleave={() => (over = false)} ondrop={drop}>
	<input type="file" {accept} {multiple} onchange={pick} bind:this={input} />
	<strong>{title}</strong>
	<span class="muted small">{hint}</span>
</label>

<style>
	.drop {
		display: grid;
		justify-items: center;
		gap: 4px;
		padding: 28px 16px;
		text-align: center;
		overflow-wrap: anywhere;
		border: 2px dashed var(--tone-line);
		border-radius: var(--radius-md);
		cursor: pointer;
	}
	.drop:hover,
	.drop.over {
		background: var(--tone-tint);
	}
	.drop:focus-within {
		outline: 3px solid var(--primary);
		outline-offset: 2px;
	}
	.drop input {
		position: absolute;
		opacity: 0;
		width: 1px;
		height: 1px;
	}
</style>
