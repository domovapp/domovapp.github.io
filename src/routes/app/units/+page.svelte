<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import { formatEur, parseEur } from '#lib/core/money.ts';
	import { addMonths, monthLabel, monthOf } from '#lib/core/months.ts';
	import { newId } from '#lib/core/ops.ts';
	import { newUnit } from '#lib/core/setup.ts';
	import { changeUnit, defaultFrom, diff, exemptUntil, firstOpenMonth, UNIT_STATE, unitAt } from '#lib/core/timeline.ts';
	import type { Occupancy, Unit, UnitKind } from '#lib/core/types.ts';
	import { store } from '#lib/store/book.svelte.ts';
	import { role } from '#lib/store/role.svelte.ts';
	import { t } from '#lib/texts/index.ts';
	import { KIND, low, OCCUPANCY, stateChanges, STATUS_SIGN, unitHistory, unitName } from '#lib/ui/labels.ts';
	import { askText } from '#lib/ui/ask.ts';

	const book = $derived(store.book!);
	const s = $derived(store.sum!);
	let q = $state('');
	let entranceFilter = $state('all');
	let editing = $state<Unit | null>(null);
	/** Освободен до края на този месец (по желание). */
	let exemptTo = $state('');
	let was: Unit | null = null;
	let wasTo = '';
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
			return { name: b.name, sum: Math.round(sum * 1000) / 1000 };
		})
	);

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
		was = null;
		exemptTo = '';
		editing = n;
	}
	function edit(u: Unit) {
		was = $state.snapshot(u) as Unit;
		exemptTo = wasTo = exemptUntil(book.units.find((x) => x.id === u.id)!, from) ?? '';
		editing = $state.snapshot(u) as Unit;
	}
	// От картата на имота се идва направо при неговите данни (RG-171).
	onMount(() => {
		const u = store.canEdit && book.units.find((x) => x.id === page.url.searchParams.get('edit'));
		if (u) edit(unitAt(u, from));
	});
	const known = $derived(editing ? book.units.find((u) => u.id === editing!.id) : undefined);
	const history = $derived(known ? unitHistory(known, book.categories) : []);

	async function submitEdit(e: SubmitEvent) {
		e.preventDefault();
		if (!editing) return;
		if (!editing.number.trim()) return (err = 'Въведете номер на имота.');
		if (editing.exempt && !editing.exempt.reason.trim()) return (err = 'Въведете причина за освобождаването.');
		if (editing.exempt && exemptTo && exemptTo < from) return (err = 'Краят на освобождаването е преди месеца, от който важи промяната.');
		const next = $state.snapshot(editing) as Unit;
		if (!next.excludedFrom?.length) delete next.excludedFrom;
		// Нов имот по средата: преди това го е нямало, затова не е участвал.
		const old: Unit = was ?? { ...next, participates: false };
		const patch = diff(old, next, UNIT_STATE);
		if (!was) patch.participates = next.participates;
		const moved = next.exempt && exemptTo !== wasTo;
		if (moved) patch.exempt = next.exempt;
		// Останалите полета са новите; тези, които важат „от месец“, минават през changeUnit.
		const base: Unit = { ...next, ...Object.fromEntries(UNIT_STATE.map((k) => [k, (known ?? old)[k]])), past: $state.snapshot(known?.past) as Unit['past'] };
		let r = changeUnit(base, patch, from, start);
		if (next.exempt && exemptTo && (moved || patch.exempt)) r = changeUnit(r, { exempt: undefined }, addMonths(exemptTo, 1), start);
		const what = was ? stateChanges(was, next, book.categories) : [];
		if (moved && was && !what.some((x) => x.startsWith('освободен'))) what.push('освобождаване');
		const until = next.exempt && exemptTo && what.length ? ` до ${monthLabel(exemptTo)}` : '';
		await save(r, `${was ? `${unitName(next)}: ${what.join('; ') || 'промени'}${until}` : `Добавен имот: ${low(unitName(next))}`}${what.length || !was ? since : ''}`);
		if (!err) editing = null;
	}

	async function remove() {
		if (!editing) return;
		const reason = await askText(`Защо изтривате ${low(unitName(editing))}?`);
		if (!reason) return;
		const e = await store.run([{ op: { t: 'del', c: 'units', id: editing.id, reason }, text: `Изтрит имот, ${low(unitName(editing))}: ${reason}` }]);
		if (e) err = e;
		else editing = null;
	}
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
					{#each book.entrances as e (e.id)}<option value={e.id}>{entranceName.get(e.id)}</option>{/each}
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
		{#if b.sum > 0 && Math.abs(b.sum - 100) > 0.05}<p class="notice warn">{b.name}: сборът на идеалните части е {b.sum.toLocaleString('bg-BG')} %, а трябва да е 100 %.</p>{/if}
	{/each}
	{#if err}<p class="notice err">{err}</p>{:else if msg}<p class="notice">Запазено: {msg}</p>{/if}

	{#if editing}
		<form class="card stack" onsubmit={submitEdit}>
			<h2>{known ? unitName(editing) : 'Нов имот'}{#if since}<span class="muted since">{since}</span>{/if}</h2>
			<div class="fields">
				<label class="field">Номер<input bind:value={editing.number} required /></label>
				<label class="field">Вход<select bind:value={editing.entranceId}>{#each book.entrances as e (e.id)}<option value={e.id}>{entranceName.get(e.id)}</option>{/each}</select></label>
				<label class="field">Вид<select bind:value={editing.kind}>{#each Object.entries(KIND) as [k, l] (k)}<option value={k as UnitKind}>{l}</option>{/each}</select></label>
				<label class="field">Етаж<input type="number" bind:value={editing.floor} /></label>
				<label class="field">Площ м²<input type="number" step="0.01" bind:value={editing.areaM2} /></label>
				<label class="field">Идеални части %<input type="number" step="0.001" bind:value={editing.idealPart} /></label>
				<label class="field">Статус<select bind:value={editing.occupancy}>{#each Object.entries(OCCUPANCY) as [k, l] (k)}<option value={k as Occupancy}>{l}</option>{/each}</select></label>
				<label class="field">Живущи<input type="number" min="0" bind:value={editing.residents} /></label>
				<label class="field">От тях деца под 6 г.<input type="number" min="0" bind:value={editing.kidsUnder6} /></label>
				<label class="field">Животни, които се извеждат<input type="number" min="0" bind:value={editing.pets} /></label>
			</div>
			<label class="check"><input type="checkbox" bind:checked={editing.participates} /> Участва в общите разходи и във фонд „Ремонт“</label>
			<label class="check">
				<input type="checkbox" checked={!!editing.exempt} onchange={(e) => (editing!.exempt = (e.currentTarget as HTMLInputElement).checked ? { reason: '' } : undefined)} />
				Освободен от всички вноски
			</label>
			{#if editing.exempt}
				<div class="fields">
					<label class="field">Причина и основание<input bind:value={editing.exempt.reason} placeholder="Домоуправител — решение на ОС от …" /></label>
					<label class="field">До края на (по желание)<input type="month" bind:value={exemptTo} min={from} /></label>
				</div>
			{/if}
			<fieldset class="stack">
				<legend class="muted small">Не участва в категориите</legend>
				<div class="row">
					{#each book.categories as c (c.id)}
						<label class="check small">
							<input
								type="checkbox"
								checked={editing.excludedFrom?.includes(c.id)}
								onchange={(e) => {
									const on = (e.currentTarget as HTMLInputElement).checked;
									const cur = editing!.excludedFrom ?? [];
									editing!.excludedFrom = on ? [...cur, c.id] : cur.filter((x) => x !== c.id);
								}}
							/>
							{c.name}
						</label>
					{/each}
				</div>
			</fieldset>
			<details>
				<summary class="muted small">Контакт (по желание)</summary>
				<p class="muted small">{t.place.contacts}</p>
				<div class="fields mt">
					<label class="field">Име<input value={editing.contact?.name ?? ''} oninput={(e) => (editing!.contact = { ...editing!.contact, name: (e.currentTarget as HTMLInputElement).value })} /></label>
					<label class="field">Телефон<input value={editing.contact?.phone ?? ''} oninput={(e) => (editing!.contact = { ...editing!.contact, phone: (e.currentTarget as HTMLInputElement).value })} /></label>
					<label class="field">Имейл<input type="email" value={editing.contact?.email ?? ''} oninput={(e) => (editing!.contact = { ...editing!.contact, email: (e.currentTarget as HTMLInputElement).value })} /></label>
				</div>
			</details>
			{#if history.length}
				<details>
					<summary class="muted small">Промени по месеци ({history.length})</summary>
					<ul class="small">{#each history as h (h.month)}<li>От {monthLabel(h.month)}: {h.text}</li>{/each}</ul>
				</details>
			{/if}
			<div class="spread">
				<div class="row"><button class="btn primary">Запази</button><button type="button" class="btn" onclick={() => (editing = null)}>Отказ</button></div>
				{#if known}<button type="button" class="btn danger" onclick={remove}>Изтрий имота</button>{/if}
			</div>
		</form>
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
						<td><button class="btn small act" onclick={() => edit(u)}>Още</button></td>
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
	.since {
		font-weight: 400;
	}
	.no {
		font-weight: 700;
		color: var(--primary);
	}
	h2 {
		margin: 0;
		font-size: 1.125rem;
	}
	.inp.n {
		width: 62px;
		padding: 6px 8px;
	}
	.inp.m {
		width: 92px;
		padding: 6px 8px;
	}
	fieldset {
		border: 0;
		padding: 0;
		margin: 0;
	}
	.mt {
		margin-top: 10px;
	}
</style>
