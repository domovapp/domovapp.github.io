<script lang="ts">
	import { addMonths, monthLabel } from '../core/months.ts';
	import type { Op } from '../core/ops.ts';
	import { changeUnit, diff, exemptUntil, firstOpenMonth, UNIT_STATE, unitAt } from '../core/timeline.ts';
	import type { Book, Occupancy, Unit, UnitKind } from '../core/types.ts';
	import { t } from '../texts/index.ts';
	import { askText } from './ask.ts';
	import { entrancesOf, KIND, low, OCCUPANCY, stateChanges, unitHistory, unitName } from './labels.ts';

	/** Всичко за един имот на едно място: човекът, имотът и какво плаща (RG-171). */
	interface Props {
		book: Book;
		/** Записан имот или нов, който още го няма в книгата. */
		unit: Unit;
		/** От кой месец важат живущите, статусът и освобождаването (RG-39). */
		from: string;
		run: (items: Array<{ op: Op; text: string }>) => Promise<string | null>;
		done: (msg: string) => void;
		cancel: () => void;
	}
	let { book, unit, from, run, done, cancel }: Props = $props();

	// Формата се отваря наново за всеки имот и месец; началните стойности са нарочно еднократни.
	// svelte-ignore state_referenced_locally
	const known = book.units.find((u) => u.id === unit.id);
	// svelte-ignore state_referenced_locally
	const was = known ? ($state.snapshot(unitAt(known, from)) as Unit) : null;
	// svelte-ignore state_referenced_locally
	let editing = $state<Unit>($state.snapshot(was ?? unit) as Unit);
	let name = $state(was?.contact?.name ?? '');
	let phone = $state(was?.contact?.phone ?? '');
	let email = $state(was?.contact?.email ?? '');
	/** Освободен до края на този месец (по желание). */
	// svelte-ignore state_referenced_locally
	const wasTo = (known && exemptUntil(known, from)) ?? '';
	let exemptTo = $state(wasTo);
	let all = $state(true);
	let err = $state('');

	const start = $derived(book.settings.startMonth);
	const since = $derived(from === start ? '' : `, от ${monthLabel(from)}`);
	const history = $derived(known ? unitHistory(known, book.categories) : []);
	const entranceName = $derived(new Map(book.entrances.map((e) => [e.id, `${book.buildings.find((b) => b.id === e.buildingId)?.name ?? ''} ${e.name}`.trim()])));
	/** Имоти на същия собственик със същото име: там контактът е същият човек. */
	const twins = $derived(known?.owner && was?.contact?.name ? book.units.filter((u) => u.id !== known.id && u.owner === known.owner && u.contact?.name === was.contact!.name) : []);

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		err = '';
		if (!editing.number.trim()) return (err = 'Въведете номер на имота.');
		if (editing.exempt && !editing.exempt.reason.trim()) return (err = 'Въведете причина за освобождаването.');
		if (editing.exempt && exemptTo && exemptTo < from) return (err = 'Краят на освобождаването е преди месеца, от който важи промяната.');
		const person = { name: name.trim() || undefined, phone: phone.trim() || undefined, email: email.trim() || undefined };
		const contact = person.name || person.phone || person.email ? person : undefined;
		const changed = JSON.stringify([was?.contact?.name, was?.contact?.phone, was?.contact?.email].map((x) => x || null)) !== JSON.stringify([person.name, person.phone, person.email].map((x) => x || null));
		const next: Unit = { ...($state.snapshot(editing) as Unit), number: editing.number.trim(), contact: changed ? contact : was?.contact };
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
		// Името и телефонът са лични данни: в историята пише само, че са сменени.
		const state = what.length ? `${what.join('; ')}${until}${since}` : '';
		const text = was ? `${unitName(next)}: ${[state, changed ? t.unit.changed : ''].filter(Boolean).join('; ') || 'промени'}` : `Добавен имот: ${low(unitName(next))}${since}`;
		const others = changed && all ? ($state.snapshot(twins) as Unit[]) : [];
		err = (await run([{ op: { t: 'put', c: 'units', r }, text }, ...others.map((u) => ({ op: { t: 'put', c: 'units', r: { ...u, contact } } as Op, text: `${unitName(u)}: ${t.unit.changed}` }))])) ?? '';
		if (!err) done(others.length ? `${text}. ${t.unit.also(others.map((u) => low(unitName(u))).join(', '))}` : text);
	}

	async function remove() {
		const reason = await askText(`Защо изтривате ${low(unitName(editing))}?`);
		if (!reason) return;
		err = (await run([{ op: { t: 'del', c: 'units', id: editing.id, reason }, text: `Изтрит имот, ${low(unitName(editing))}: ${reason}` }])) ?? '';
		if (!err) done(`Изтрит е ${low(unitName(editing))}.`);
	}
</script>

<form class="stack" onsubmit={submit}>
	<h2>{known ? unitName(editing) : 'Нов имот'}{#if since}<span class="muted since">{since}</span>{/if}</h2>
	<fieldset class="stack">
		<legend>{t.unit.person}</legend>
		<div class="fields">
			<label class="field">{t.unit.name}<input bind:value={name} autocomplete="off" /></label>
			<label class="field">{t.unit.phone}<input bind:value={phone} inputmode="tel" autocomplete="off" /></label>
			<label class="field">{t.unit.email}<input type="email" bind:value={email} autocomplete="off" /></label>
		</div>
		{#if twins.length}<label class="check small"><input type="checkbox" bind:checked={all} /> {t.unit.twins(twins.map((u) => low(unitName(u))).join(', '))}</label>{/if}
		<p class="muted small">{t.place.contacts}</p>
	</fieldset>
	<fieldset class="stack">
		<legend>{t.unit.place}</legend>
		<div class="fields">
			<label class="field">Номер<input bind:value={editing.number} required /></label>
			<label class="field">Вход<select bind:value={editing.entranceId}>{#each entrancesOf(book) as e (e.id)}<option value={e.id}>{entranceName.get(e.id)}</option>{/each}</select></label>
			<label class="field">Вид<select bind:value={editing.kind}>{#each Object.entries(KIND) as [k, l] (k)}<option value={k as UnitKind}>{l}</option>{/each}</select></label>
			<label class="field">Етаж<input type="number" bind:value={editing.floor} /></label>
			<label class="field">Площ м²<input type="number" step="0.01" bind:value={editing.areaM2} /></label>
			<label class="field">Идеални части %<input type="number" step="0.001" bind:value={editing.idealPart} /></label>
		</div>
	</fieldset>
	<fieldset class="stack">
		<legend>{t.unit.living}</legend>
		<div class="fields">
			<label class="field">Статус<select bind:value={editing.occupancy}>{#each Object.entries(OCCUPANCY) as [k, l] (k)}<option value={k as Occupancy}>{l}</option>{/each}</select></label>
			<label class="field">Живущи<input type="number" min="0" bind:value={editing.residents} /></label>
			<label class="field">От тях деца под 6 г.<input type="number" min="0" bind:value={editing.kidsUnder6} /></label>
			<label class="field">Животни, които се извеждат<input type="number" min="0" bind:value={editing.pets} /></label>
		</div>
	</fieldset>
	<fieldset class="stack">
		<legend>{t.unit.pays}</legend>
		<label class="check"><input type="checkbox" bind:checked={editing.participates} /> Участва в общите разходи и във фонд „Ремонт“</label>
		<label class="check">
			<input type="checkbox" checked={!!editing.exempt} onchange={(e) => (editing.exempt = e.currentTarget.checked ? { reason: '' } : undefined)} />
			Освободен от всички вноски
		</label>
		{#if editing.exempt}
			<div class="fields">
				<label class="field">Причина и основание<input bind:value={editing.exempt.reason} placeholder="Домоуправител — решение на ОС от …" /></label>
				<label class="field">До края на (по желание)<input type="month" bind:value={exemptTo} min={from} /></label>
			</div>
		{/if}
		<p class="muted small">Не участва в категориите:</p>
		<div class="row">
			{#each book.categories as c (c.id)}
				<label class="check small">
					<input
						type="checkbox"
						checked={editing.excludedFrom?.includes(c.id)}
						onchange={(e) => {
							const cur = editing.excludedFrom ?? [];
							editing.excludedFrom = e.currentTarget.checked ? [...cur, c.id] : cur.filter((x) => x !== c.id);
						}}
					/>
					{c.name}
				</label>
			{/each}
		</div>
	</fieldset>
	{#if history.length}
		<details>
			<summary class="muted small">Промени по месеци ({history.length})</summary>
			<ul class="small">{#each history as h (h.month)}<li>От {monthLabel(h.month)}: {h.text}</li>{/each}</ul>
		</details>
	{/if}
	{#if err}<p class="notice err">{err}</p>{/if}
	<div class="spread">
		<div class="row"><button class="btn primary">{t.unit.save}</button><button type="button" class="btn" onclick={cancel}>{t.unit.cancel}</button></div>
		{#if known}<button type="button" class="btn danger" onclick={remove}>Изтрий имота</button>{/if}
	</div>
</form>

<style>
	h2,
	p {
		margin: 0;
	}
	.since {
		font-weight: 400;
	}
	fieldset {
		min-width: 0;
		margin: 0;
		padding: 0;
		border: 0;
	}
	legend {
		padding: 0 0 8px;
		font-weight: 600;
	}
</style>
