<script lang="ts">
	import { evenFloors, resizeFloors } from '../core/floors.ts';
	import { t } from '../texts/index.ts';

	interface Props {
		/** Имоти на етаж, отдолу нагоре. undefined — поравно. */
		value: number[] | undefined;
		total: number;
		floors: number;
		first: number;
		label: string;
		/** Новият общ брой, когато някой етаж се промени. */
		onchange: (total: number) => void;
	}
	let { value = $bindable(), total, floors, first, label, onchange }: Props = $props();
	const shown = $derived(value ? resizeFloors(value, floors) : evenFloors(total, Math.min(60, floors)));

	function set(i: number, raw: string) {
		const n = Math.min(60, Math.max(0, Math.round(Number(raw)) || 0));
		value = shown.map((x, j) => (j === i ? n : x));
		onchange(value.reduce((s, x) => s + x, 0));
	}
</script>

<div class="floors" role="group" aria-label={label}>
	<span class="small muted">{label}</span>
	{#each shown as n, i (i)}
		<label class="small"><span class="muted">{t.look.floor(first + i)}</span><input class="inp" type="number" min="0" max="60" inputmode="numeric" value={n} oninput={(e) => e.currentTarget.value !== '' && set(i, e.currentTarget.value)} /></label>
	{/each}
	{#if value}<button type="button" class="btn small" onclick={() => (value = undefined)}>{t.look.even}</button>{/if}
</div>

<style>
	.floors {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px 12px;
	}
	label {
		display: inline-flex;
		align-items: center;
		gap: 5px;
	}
	.inp {
		width: 58px;
		padding: 6px 8px;
	}
</style>
