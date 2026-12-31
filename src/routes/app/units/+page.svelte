<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import { formatEur, parseEur } from '#lib/core/money.ts';
	import { monthLabel, monthOf } from '#lib/core/months.ts';
	import { newId } from '#lib/core/ops.ts';
	import { newUnit } from '#lib/core/setup.ts';
	import { changeUnit, defaultFrom, firstOpenMonth, unitAt } from '#lib/core/timeline.ts';
	import type { Unit } from '#lib/core/types.ts';
	import { store } from '#lib/store/book.svelte.ts';
	import { role } from '#lib/store/role.svelte.ts';
	import { t } from '#lib/texts/index.ts';
	import { entrancesOf, KIND, OCCUPANCY, STATUS_SIGN, unitName } from '#lib/ui/labels.ts';
	import UnitForm from '#lib/ui/UnitForm.svelte';

	const book = $derived(store.book!);
	const s = $derived(store.sum!);
	let q = $state('');
	let entranceFilter = $state('all');
	let editing = $state<Unit | null>(null);
	/** Формата е над списъка: при дълъг списък се идва до нея. */
	let form = $state<HTMLElement>();
	$effect(() => {
		if (editing) form?.scrollIntoView({ block: 'start' });
	});
	// svelte-ignore state_referenced_locally
	let from = $state(defaultFrom(store.book!, monthOf(new Date())));
	const start = $derived(book.settings.startMonth);
	const first = $derived(firstOpenMonth(book));
	const since = $derived(from === start ? '' : `, от ${monthLabel(from)}`);
	$effect.pre(() => {
		if (!from || from < first) from = first;
	});
	let msg = $state('');
	let err = $state('');

	const entranceName = $derived(new Map(book.entrances.map((e) => [e.id, `${book.buildings.find((b) => b.id === e.buildingId)?.name ?? ''} ${e.name}`.trim()])));
	const rows = $derived(
		book.units.map((u) => unitAt(u, from)).filter(
			(u) => (entranceFilter === 'all' || u.entranceId === entranceFilter) && (!q || u.number.toLowerCase().includes(q.toLowerCase()) || u.contact?.name?.toLowerCase().includes(q.toLowerCase()))
		)
	);
	const idealSums = $derived(
		book.buildings.map((b) => {
			const ids = new Set(book.entrances.filter((e) => e.buildingId === b.id).map((e) => e.id));
			const sum = book.units.filter((u) => ids.has(u.entranceId)).reduce((t, u) => t + (u.idealPart ?? 0), 0);
			const missing = book.units.filter((u) => ids.has(u.entranceId) && u.kind === 'apartment' && !u.idealPart).length;
			// До 0,05 % е от закръгляне в актовете.
			return { name: b.name, sum: Math.round(sum * 1000) / 1000, missing, ok: Math.abs(sum - 100) <= 0.05 };
		})
	);

	const pct = (n: number) => n.toLocaleString('bg-BG', { maximumFractionDigits: 3 });

	async function save(u: Unit, text: string) {
		err = '';
		const e = await store.run([{ op: { t: 'put', c: 'units', r: $state.snapshot(u) as Unit }, text }]);
		if (e) err = e;
		else msg = text;
	}

	const locked = $derived(book.closures.length > 0 && !role.admin);
	const num = (v: string) => Number(v.replace(',', '.').replace(/\s/g, ''));

	type Field = 'residents' | 'kidsUnder6' | 'pets' | 'idealPart' | 'opening' | 'floor';
	/** Както е записано. Отказаното не бива да остане в полето, сякаш е влязло. */
	function shownNow(id: string, field: Field): string {
		const full = book.units.find((x) => x.id === id);
		if (!full) return '';
		const u = unitAt(full, from);
		if (field === 'opening') return u.opening ? (u.opening / 100).toLocaleString('bg-BG', { minimumFractionDigits: 2 }) : '';
		return field === 'idealPart' ? (u.idealPart?.toLocaleString('bg-BG') ?? '') : String(u[field]);
	}
	async function change(u: Unit, field: Field, input: HTMLInputElement) {
		err = '';
		await (field === 'floor' ? setFloor(u, input.value) : setField(u, field, input.value));
		if (err) input.value = shownNow(u.id, field);
	}
	async function setField(u: Unit, field: Exclude<Field, 'floor'>, raw: string) {
		const label = { residents: 'живущи', kidsUnder6: 'деца под 6 г.', pets: 'животни', idealPart: 'ид. части %', opening: 'пренесено' }[field];
		let value: number | undefined;
		try {
			if (field === 'opening') value = raw.trim() ? parseEur(raw.replace('−', '-')) : 0;
			else if (field === 'idealPart') value = raw.trim() ? num(raw) : undefined;
			else value = Math.max(0, Math.round(num(raw || '0')));
		} catch (e) {
			err = (e as Error).message;
			return;
		}
		if (value !== undefined && (!Number.isFinite(value) || (field === 'idealPart' && (value < 0 || value > 100)))) {
			err = `${unitName(u)}: невалидна стойност за ${label}.`;
			return;
		}
		if (u[field] === value) return;
		const shown = field === 'opening' ? formatEur(value ?? 0, { sign: true }) : String(value ?? '—');
		const full = book.units.find((x) => x.id === u.id)!;
		if (field === 'idealPart' || field === 'opening') return save({ ...$state.snapshot(full), [field]: value } as Unit, `${unitName(u)}: ${label} → ${shown}`);
		await save(changeUnit($state.snapshot(full) as Unit, { [field]: value }, from, start), `${unitName(u)}: ${label} → ${shown}${since}`);
	}

	async function setFloor(u: Unit, raw: string) {
		const floor = raw.trim() ? num(raw.replace('−', '-')) : NaN;
		if (!Number.isInteger(floor) || floor < -5 || floor > 60) return void (err = `${unitName(u)}: невалиден етаж.`);
		const full = $state.snapshot(book.units.find((x) => x.id === u.id)!) as Unit;
		if (full.floor !== floor) await save({ ...full, floor }, t.look.moved(unitName(u), full.floor, floor));
	}

	function addUnit() {
		const entranceId = entranceFilter !== 'all' ? entranceFilter : book.entrances[0].id;
		const n = newUnit(entranceId, '', 0, 'shop');
		n.id = newId('u');
		editing = n;
	}
	// От картата на имота се идва направо при неговите данни (RG-171).
	onMount(() => {
		if (store.canEdit) editing = book.units.find((x) => x.id === page.url.searchParams.get('edit')) ?? null;
	});
</script>

<svelte:head><title>Имоти — Domovapp</title></svelte:head>

<div class="stack">
	<div class="spread">
		<h1 class="title">Имоти <span class="muted">({book.units.length})</span></h1>
		<div class="row">
			<input class="inp" type="search" placeholder="Търси № или име" bind:value={q} aria-label="Търсене" />
			{#if book.entrances.length > 1}
				<select class="inp" bind:value={entranceFilter} aria-label="Вход">
					<option value="all">Всички входове</option>
					{#each entrancesOf(book) as e (e.id)}<option value={e.id}>{entranceName.get(e.id)}</option>{/each}
				</select>
			{/if}
			{#if !store.demo}<a class="btn act" href="{resolve('/import')}?into=1">{t.into.link}</a>{/if}
			<button class="btn act" onclick={addUnit}>+ Имот</button>
		</div>
	</div>

	<div class="card from act">
		<label class="field">Промените важат от<input class="inp" type="month" bind:value={from} min={first} /></label>
		<p class="muted small">Живущи, деца, животни, статус и освобождаване се променят от избрания месец. По-старите месеци остават както са били.{from === start ? ' Сега е началото: важи за всичко.' : ''}</p>
	</div>
	<p class="muted small act">Числата се запазват веднага щом напуснете полето. Номерът отваря сметката на имота; там се свързват гараж и апартамент на един собственик. „Пренесено“: плюс, ако имотът е платил напред; минус, ако дължи от преди началото.{locked ? ' Заключено е, защото има приключен месец.' : ''}</p>
	{#each idealSums as b (b.name)}
		<p class={['parts', 'small', b.ok ? 'good' : b.sum ? 'warn' : 'muted']}>
			{#if b.ok}<span aria-hidden="true">✓</span>{:else if b.sum}<span aria-hidden="true">!</span>{/if}
			<strong>{t.unit.parts}{idealSums.length > 1 ? `, ${b.name}` : ''}:</strong>
			{b.ok ? t.unit.partsOk : !b.sum ? t.unit.partsNone : b.sum < 100 ? t.unit.partsLess(pct(b.sum), pct(100 - b.sum)) : t.unit.partsMore(pct(b.sum), pct(b.sum - 100))}
			{#if b.sum && b.missing}{t.unit.partsMissing(b.missing)}{/if}
		</p>
	{/each}
	{#if err}<p class="notice err">{err}</p>{:else if msg}<p class="notice">Запазено: {msg}</p>{/if}

	{#if editing}
		{#key editing.id + from}
			<section class="card edit" bind:this={form}><UnitForm {book} unit={editing} {from} run={(items) => store.run(items)} done={(m) => ((msg = m), (err = ''), (editing = null))} cancel={() => (editing = null)} /></section>
		{/key}
	{/if}

	<div class="card tbl-wrap">
		<table class="tbl">
			<thead>
				<tr><th>№</th>{#if book.entrances.length > 1}<th>Вход</th>{/if}<th>Ет.</th><th>Вид</th><th>Живущи</th><th>Деца &lt;6</th><th>Животни</th><th>Ид. части %</th><th>Пренесено €</th><th class="r">Баланс</th><th></th></tr>
			</thead>
			<tbody>
				{#each rows as u (u.id)}
					<tr>
						<td><a class="no" href="{resolve('/app/unit')}?id={u.id}">{u.number}</a>{#if u.exempt} <span class="badge grey">освободен</span>{/if}{#if u.occupancy !== 'occupied'} <span class="badge grey">{OCCUPANCY[u.occupancy].toLowerCase()}</span>{/if}</td>
						{#if book.entrances.length > 1}<td>{entranceName.get(u.entranceId)}</td>{/if}
						<td><input class="inp n" inputmode="numeric" value={u.floor} disabled={!store.canEdit} onchange={(e) => change(u, 'floor', e.currentTarget)} aria-label={t.fix.floor(u.number)} /></td>
						<td>{KIND[u.kind]}</td>
						<td><input class="inp n" inputmode="numeric" value={u.residents} disabled={!store.canEdit} onchange={(e) => change(u, 'residents', e.currentTarget)} aria-label="Живущи {u.number}" /></td>
						<td><input class="inp n" inputmode="numeric" value={u.kidsUnder6} disabled={!store.canEdit} onchange={(e) => change(u, 'kidsUnder6', e.currentTarget)} aria-label="Деца {u.number}" /></td>
						<td><input class="inp n" inputmode="numeric" value={u.pets} disabled={!store.canEdit} onchange={(e) => change(u, 'pets', e.currentTarget)} aria-label="Животни {u.number}" /></td>
						<td><input class="inp m" inputmode="decimal" value={u.idealPart?.toLocaleString('bg-BG') ?? ''} disabled={!store.canEdit} onchange={(e) => change(u, 'idealPart', e.currentTarget)} aria-label="Идеални части {u.number}" /></td>
						<td><input class="inp m" inputmode="decimal" value={u.opening ? (u.opening / 100).toLocaleString('bg-BG', { minimumFractionDigits: 2 }) : ''} disabled={locked || !store.canEdit} onchange={(e) => change(u, 'opening', e.currentTarget)} aria-label="Пренесено {u.number}" /></td>
						<td class={['r', 'num', s.accounts.get(u.id)?.status === 'owes' ? 'due' : 'ok']}>{STATUS_SIGN[s.accounts.get(u.id)?.status ?? 'paid']} {formatEur(s.accounts.get(u.id)?.balance ?? 0)}</td>
						<td><button class="btn small act" onclick={() => (editing = u)}>Още</button></td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
</div>

<style>
	.from {
		display: flex;
		flex-wrap: wrap;
		gap: 8px 18px;
		align-items: end;
		padding: 12px 16px;
	}
	.from p {
		flex: 1 1 260px;
		margin: 0;
	}
	.parts {
		margin: 0;
	}
	.parts.good {
		color: var(--paid-ink);
	}
	.parts.warn {
		color: var(--due);
	}
	.no {
		font-weight: 700;
		color: var(--primary);
	}
	.edit {
		scroll-margin-top: 100px;
	}
	.inp.n {
		width: 62px;
		padding: 6px 8px;
	}
	.inp.m {
		width: 92px;
		padding: 6px 8px;
	}
</style>
