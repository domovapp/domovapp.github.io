<script lang="ts">
	import { evenFloors, flat, floorCounts, moveFloors, onFloors, type FloorCount } from '../core/floors.ts';
	import type { Unit } from '../core/types.ts';
	import { t } from '../texts/index.ts';

	interface Props {
		/** Имотите на един вход. */
		units: Unit[];
		/** Само имотите, които си сменят етажа. */
		onsave: (moved: Unit[]) => void;
		oncancel: () => void;
	}
	let { units: all, onsave, oncancel }: Props = $props();
	/** Гаражите, паркоместата и мазетата си имат място под земята и не се местят по етажите. */
	const units = $derived(onFloors(all));
	/** Колко имота има на всеки етаж, отгоре надолу. */
	// svelte-ignore state_referenced_locally
	let plan = $state<FloorCount[]>(floorCounts(units).reverse());
	/** Етажите още не са въведени: започва се от техния брой. */
	// svelte-ignore state_referenced_locally
	const start = flat(all);
	let count = $state<number | null>(null);
	function spread() {
		if (count && count > 0 && count < 61) plan = evenFloors(units.length, count).map((n, i) => ({ floor: i + 1, count: n })).reverse();
	}
	const left = $derived(units.length - plan.reduce((s, p) => s + (p.count || 0), 0));
	function save() {
		const next = moveFloors(units, $state.snapshot(plan));
		if (next) onsave(next);
	}
</script>

<div class="plan stack">
	{#if start}<label class="field how">{t.look.howMany}<input type="number" min="1" max="60" inputmode="numeric" bind:value={count} oninput={spread} /></label>{/if}
	<div class="floors">
		{#each plan as p (p.floor)}
			<label class="small"><span class="muted">{t.look.floor(p.floor)}</span><input class="inp" type="number" min="0" max="100" inputmode="numeric" bind:value={p.count} /></label>
		{/each}
	</div>
	<p class="muted small">{units.length < all.length ? `${t.look.stay} ` : ''}{t.look.editHint}</p>
	{#if left}<p class="due small" role="status">{t.look.left(left)}</p>{/if}
	<div class="row">
		<button type="button" class="btn small primary" disabled={left !== 0} onclick={save}>{t.look.save}</button>
		<button type="button" class="btn small" onclick={() => plan.unshift({ floor: (plan[0]?.floor ?? 0) + 1, count: 0 })}>{t.look.add}</button>
		<button type="button" class="btn small" onclick={oncancel}>{t.look.cancel}</button>
	</div>
</div>

<style>
	.plan {
		padding: 12px;
		border-radius: var(--radius-md);
		background: var(--bg);
	}
	.floors {
		display: flex;
		flex-wrap: wrap;
		gap: 8px 14px;
	}
	.floors label {
		display: inline-flex;
		align-items: center;
		gap: 5px;
	}
	.how {
		max-width: 200px;
	}
	.floors .inp {
		width: 62px;
		padding: 6px 8px;
	}
</style>
