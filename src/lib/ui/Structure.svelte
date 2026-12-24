<script lang="ts">
	import { evenFloors, floorCounts, moveFloors, type FloorCount } from '../core/floors.ts';
	import { newId, type Op } from '../core/ops.ts';
	import { newUnit } from '../core/setup.ts';
	import type { Book, Building, Entrance } from '../core/types.ts';
	import { t } from '../texts/index.ts';
	import FloorsInput from './FloorsInput.svelte';
	import { cap, entranceName, unitName } from './labels.ts';

	interface Props {
		book: Book;
		run: (items: Array<{ op: Op; text: string }>) => Promise<string | null>;
	}
	let { book, run }: Props = $props();

	let err = $state('');
	let adding = $state<string | null>(null);
	let name = $state('');
	let from = $state(1);
	let to = $state(20);
	let floors = $state(5);
	let perFloor = $state<number[] | undefined>();

	/** Отвореният за подреждане вход и колко имота има на всеки етаж, отгоре надолу. */
	let moving = $state<string | null>(null);
	let plan = $state<FloorCount[]>([]);
	const inEntrance = (id: string) => book.units.filter((u) => u.entranceId === id);
	const left = $derived(moving ? inEntrance(moving).length - plan.reduce((s, p) => s + (p.count || 0), 0) : 0);
	function openFloors(e: Entrance) {
		plan = floorCounts(inEntrance(e.id)).reverse();
		moving = e.id;
	}
	async function saveFloors() {
		const units = inEntrance(moving!);
		const next = moveFloors(units, $state.snapshot(plan));
		if (!next) return;
		const was = new Map(units.map((u) => [u.id, u.floor]));
		if (!next.length || (await put(next.map((u) => ({ op: { t: 'put', c: 'units', r: $state.snapshot(u) } as Op, text: t.look.moved(unitName(u), was.get(u.id)!, u.floor) }))))) moving = null;
	}

	const inside = (b: Building) => book.entrances.filter((e) => e.buildingId === b.id);
	const count = (e: Entrance) => book.units.filter((u) => u.entranceId === e.id).length;
	const put = async (items: Array<{ op: Op; text: string }>) => {
		err = (await run(items)) ?? '';
		return !err;
	};
	async function rename(c: 'buildings' | 'entrances', r: Building | Entrance, input: HTMLInputElement) {
		const next = input.value.trim();
		if (!next || next === r.name) return (input.value = r.name);
		const saved = await put([{ op: { t: 'put', c, r: { ...r, name: next } }, text: `${c === 'buildings' ? 'Сграда' : 'Вход'} „${r.name}“ → „${next}“` }]);
		if (!saved) input.value = r.name;
	}
	const remove = (c: 'buildings' | 'entrances', r: Building | Entrance) => put([{ op: { t: 'del', c, id: r.id }, text: `Махнат ${c === 'buildings' ? 'блок' : 'вход'} „${r.name}“` }]);
	const addBuilding = () => put([{ op: { t: 'put', c: 'buildings', r: { id: newId('b'), name: `Блок ${book.buildings.length + 1}` } }, text: 'Нова сграда' }]);

	async function addEntrance(e: SubmitEvent) {
		e.preventDefault();
		if (!adding) return;
		if (!name.trim()) return (err = 'Въведете име на входа.');
		const total = to - from + 1;
		if (total < 0 || total > 500) return (err = 'Проверете номерата на имотите.');
		const id = newId('e');
		const at = (perFloor ?? evenFloors(total, floors)).flatMap((n, i) => Array<number>(n).fill(i + 1));
		const units = Array.from({ length: total }, (_, i) => newUnit(id, String(from + i), at[i] ?? 1));
		const done = await put([
			{ op: { t: 'put', c: 'entrances', r: { id, buildingId: adding, name: name.trim() } }, text: cap(entranceName({ name: name.trim() })) },
			...units.map((u) => ({ op: { t: 'put', c: 'units', r: u } as Op, text: unitName(u) }))
		]);
		if (done) {
			adding = null;
			name = '';
			perFloor = undefined;
		}
	}
</script>

<div class="stack">
	{#each book.buildings as b (b.id)}
		<div class="bld stack">
			<div class="row">
				<label class="field">Сграда<input value={b.name} onchange={(e) => rename('buildings', b, e.currentTarget)} /></label>
				{#if !inside(b).length}<button type="button" class="btn small" onclick={() => remove('buildings', b)}>Махни</button>{/if}
			</div>
			{#each inside(b) as e (e.id)}
				<div class="row">
					<input class="inp" value={e.name} onchange={(ev) => rename('entrances', e, ev.currentTarget)} aria-label="Вход" />
					<span class="muted small">{count(e) === 1 ? '1 имот' : `${count(e)} имота`}</span>
					{#if count(e) && moving !== e.id}<button type="button" class="btn small" onclick={() => openFloors(e)}>{t.look.edit}</button>{/if}
					{#if !count(e)}<button type="button" class="btn small" onclick={() => remove('entrances', e)}>Махни</button>{/if}
				</div>
				{#if moving === e.id}
					<div class="plan stack">
						<div class="floors">
							{#each plan as p (p.floor)}
								<label class="small"><span class="muted">{t.look.floor(p.floor)}</span><input class="inp" type="number" min="0" max="100" inputmode="numeric" bind:value={p.count} /></label>
							{/each}
						</div>
						<p class="muted small">{t.look.editHint}</p>
						{#if left}<p class="due small" role="status">{t.look.left(left)}</p>{/if}
						<div class="row">
							<button type="button" class="btn small primary" disabled={left !== 0} onclick={saveFloors}>{t.look.save}</button>
							<button type="button" class="btn small" onclick={() => plan.unshift({ floor: (plan[0]?.floor ?? 0) + 1, count: 0 })}>{t.look.add}</button>
							<button type="button" class="btn small" onclick={() => (moving = null)}>{t.look.cancel}</button>
						</div>
					</div>
				{/if}
			{/each}
			{#if adding === b.id}
				<form class="stack" onsubmit={addEntrance}>
					<div class="fields">
						<label class="field">Нов вход<input bind:value={name} placeholder="Б" required /></label>
						<label class="field">Имоти от №<input type="number" min="1" bind:value={from} oninput={() => (perFloor = undefined)} /></label>
						<label class="field">до №<input type="number" min="0" bind:value={to} oninput={() => (perFloor = undefined)} /></label>
						<label class="field">Етажи<input type="number" min="1" max="60" bind:value={floors} oninput={() => (perFloor = undefined)} /></label>
					</div>
					<FloorsInput label={t.look.perFloor(name)} bind:value={perFloor} total={Math.max(0, to - from + 1)} floors={floors || 1} first={1} onchange={(n) => (to = from + n - 1)} />
					<div class="row"><button class="btn small primary">Добави входа</button><button type="button" class="btn small" onclick={() => (adding = null)}>Отказ</button></div>
				</form>
			{:else}
				<div><button type="button" class="btn small" onclick={() => (adding = b.id)}>+ Вход</button></div>
			{/if}
		</div>
	{/each}
	<div><button type="button" class="btn small" onclick={addBuilding}>+ Сграда</button></div>
	{#if err}<p class="notice err">{err}</p>{/if}
</div>

<style>
	.bld {
		padding: 14px;
		border: 1px solid var(--line);
		border-radius: var(--radius-md);
	}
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
	.floors .inp {
		width: 62px;
		padding: 6px 8px;
	}
</style>
