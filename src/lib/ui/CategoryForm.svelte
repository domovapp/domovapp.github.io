<script lang="ts">
	import { GROUP_LABEL, guessGroup } from '../core/report.ts';
	import type { Category, Method, ReportGroup, Unit, UnitKind } from '../core/types.ts';
	import { floorsText, METHOD, parseFloors, unitName } from './labels.ts';
	import { t } from '../texts/index.ts';
	import KindPicker from './KindPicker.svelte';

	interface Props {
		category: Category;
		units: Unit[];
		kinds: UnitKind[];
		onsave: (c: Category) => void;
		oncancel: () => void;
		ondelete?: () => void;
	}
	let { category, units, kinds, onsave, oncancel, ondelete }: Props = $props();

	// svelte-ignore state_referenced_locally
	let c = $state<Category>({ ...category });
	// svelte-ignore state_referenced_locally
	let floors = $state(floorsText(category.exceptFloors));
	// svelte-ignore state_referenced_locally
	let some = $state(!!category.onlyUnits?.length);
	let err = $state('');

	function submit(e: SubmitEvent) {
		e.preventDefault();
		err = '';
		const except = parseFloors(floors);
		if (!c.name.trim()) return (err = 'Въведете име.');
		if (!except) return (err = 'Етажите се пишат с числа, напр. 1 или 0, 1.');
		if (some && !c.onlyUnits?.length) return (err = 'Изберете поне един имот.');
		const snap = $state.snapshot(c);
		onsave({ ...snap, noPets: snap.method === 'perResident' ? snap.noPets : undefined, name: snap.name.trim(), onlyUnits: some ? snap.onlyUnits : undefined, exceptFloors: except.length ? except : undefined, decision: snap.decision?.trim() || undefined });
	}
	function pick(id: string, on: boolean) {
		c.onlyUnits = on ? [...(c.onlyUnits ?? []), id] : c.onlyUnits?.filter((x) => x !== id);
	}
</script>

<form class="stack box" onsubmit={submit}>
	<div class="fields">
		<label class="field">Категория<input bind:value={c.name} placeholder="Ток гаражи" required /></label>
		<label class="field">Как се дели<select bind:value={c.method}>{#each Object.entries(METHOD) as [k, l] (k)}<option value={k as Method}>{l}</option>{/each}</select></label>
		<label class="field">Етажи, които не плащат<input bind:value={floors} placeholder="напр. 1" /></label>
		<label class="field">Решение на общото събрание<input bind:value={c.decision} placeholder="№ 3 от 12.01.2027" /></label>
		<label class="field">Ред в месечния отчет<select bind:value={() => c.group ?? '', (v) => (c.group = (v || undefined) as ReportGroup | undefined)}><option value="">По името: {GROUP_LABEL[guessGroup(c.name)]}</option>{#each Object.entries(GROUP_LABEL) as [k, l] (k)}<option value={k}>{l}</option>{/each}</select></label>
	</div>
	<div class="row"><span class="muted small">Плащат я:</span><KindPicker {kinds} bind:value={c.onlyKinds} label="Видове имоти за {c.name}" /></div>
	<label class="check small"><input type="checkbox" bind:checked={some} /> Само избрани имоти</label>
	{#if c.method === 'perResident'}
		<label class="check small"><input type="checkbox" bind:checked={() => !c.noPets, (v) => (c.noPets = v ? undefined : true)} /> {t.law.pets}</label>
		<p class="muted small">{t.law.petsHint}</p>
	{/if}
	{#if some}
		<div class="row units">{#each units as u (u.id)}<label class="check small"><input type="checkbox" checked={c.onlyUnits?.includes(u.id)} onchange={(e) => pick(u.id, e.currentTarget.checked)} /> {unitName(u)}</label>{/each}</div>
	{/if}
	{#if err}<p class="notice err">{err}</p>{/if}
	<div class="spread">
		<div class="row"><button class="btn small primary">Запази</button><button type="button" class="btn small" onclick={oncancel}>Отказ</button></div>
		{#if ondelete}<button type="button" class="btn small danger" onclick={ondelete}>Изтрий</button>{/if}
	</div>
</form>

<style>
	.box {
		padding: 14px;
		border: 1px solid var(--line);
		border-radius: var(--radius-md);
	}
	.units {
		max-height: 160px;
		overflow: auto;
	}
</style>
