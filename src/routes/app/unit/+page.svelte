<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { formatEur } from '#lib/core/money.ts';
	import { monthLabel, monthOf } from '#lib/core/months.ts';
	import { holderOrFirst, holdersOf, isLocked, newId, type Op } from '#lib/core/ops.ts';
	import { defaultFrom, firstOpenMonth, unitAt } from '#lib/core/timeline.ts';
	import type { OwnerChange, Unit } from '#lib/core/types.ts';
	import { store } from '#lib/store/book.svelte.ts';
	import { SERVER } from '#lib/store/remote.ts';
	import Access from '#lib/ui/Access.svelte';
	import UnitForm from '#lib/ui/UnitForm.svelte';
	import AccountPanel from '#lib/ui/AccountPanel.svelte';
	import { payOn } from '#lib/core/bank.ts';
	import { t } from '#lib/texts/index.ts';
	import PayInfo from '#lib/ui/PayInfo.svelte';
	import OwnerPanel from '#lib/ui/OwnerPanel.svelte';
	import { dateBg, KIND, low, OCCUPANCY, todayIso, unitHistory, unitLabel, unitName } from '#lib/ui/labels.ts';
	import { askText } from '#lib/ui/ask.ts';

	const book = $derived(store.book!);
	const s = $derived(store.sum!);
	const id = $derived(page.url.searchParams.get('id') ?? '');
	const unit = $derived(book.units.find((u) => u.id === id));
	const now = $derived(unit && unitAt(unit, monthOf(new Date())));
	const history = $derived(unit ? unitHistory(unit, book.categories) : []);
	const entrance = $derived(unit ? book.entrances.find((e) => e.id === unit.entranceId) : undefined);
	const holders = $derived(holdersOf(book.settings));
	const holderName = (hid?: string) => holders.find((h) => h.id === holderOrFirst(book.settings, hid))?.name ?? '';
	const mode = $derived(book.settings.onSale ?? 'keep');
	const balance = $derived(unit ? (s.accounts.get(unit.id)?.balance ?? 0) : 0);
	const changes = $derived(unit ? book.ownerChanges.filter((o) => o.unitId === unit.id).sort((a, b) => b.date.localeCompare(a.date)) : []);

	// Имоти на същия собственик (RG-33)
	const label = (u: Unit) => unitLabel(book, u);
	/** Поправя се този имот (RG-171). */
	let fixing = $state<string | null>(null);
	const first = $derived(firstOpenMonth(book));
	// svelte-ignore state_referenced_locally
	let from = $state(defaultFrom(store.book!, monthOf(new Date())));
	let fixed = $state('');
	const same = $derived(unit?.owner ? book.units.filter((u) => u.owner === unit.owner && u.id !== unit.id) : []);
	const free = $derived(book.units.filter((u) => u.id !== unit?.id && !same.some((x) => x.id === u.id)));
	let addId = $state('');
	let groupErr = $state('');
	async function link(ids: string[], owner: string | undefined, text: string) {
		groupErr = '';
		const items = ids.map((uid) => ({ op: { t: 'put', c: 'units', r: { ...$state.snapshot(book.units.find((u) => u.id === uid)!), owner } } as Op, text }));
		groupErr = (await store.run(items)) ?? '';
	}
	async function addToOwner() {
		const other = book.units.find((u) => u.id === addId);
		if (!unit || !other) return;
		// Ако другият имот вече е в група, двете групи стават една.
		const owner = unit.owner ?? other.owner ?? newId('w');
		const all = book.units.filter((u) => u.id === unit.id || u.id === other.id || (unit.owner && u.owner === unit.owner) || (other.owner && u.owner === other.owner));
		await link(all.filter((u) => u.owner !== owner).map((u) => u.id), owner, `${all.map(label).join(', ')}: общ собственик`);
		addId = '';
	}
	const leaveOwner = (u: Unit) => link([u.id], undefined, `${label(u)}: вече е отделно от другите имоти на собственика`);

	// Смяна на собственика (RG-24)
	let saleOpen = $state(false);
	let saleDate = $state(todayIso());
	let formerName = $state('');
	let newName = $state('');
	let newPhone = $state('');
	let saleNote = $state('');
	let err = $state('');
	let msg = $state('');

	async function recordSale(e: SubmitEvent) {
		e.preventDefault();
		if (!unit) return;
		err = msg = '';
		const r: OwnerChange = { id: newId('o'), unitId: unit.id, date: saleDate, mode, balance, fundPart: s.accounts.get(unit.id)?.fundBalance || undefined, formerName: formerName.trim() || undefined, note: saleNote.trim() || undefined };
		const items: Array<{ op: Op; text: string }> = [
			{
				op: { t: 'put', c: 'ownerChanges', r },
				text: `Смяна на собственика на ${low(unitName(unit))}: ${mode === 'keep' ? 'сметката остава към имота' : `сметката се нулира, ${formatEur(balance, { sign: true })} остават на бившия собственик`}`
			}
		];
		const contact = newName.trim() || newPhone.trim() ? { name: newName.trim() || undefined, phone: newPhone.trim() || undefined } : undefined;
		if (contact || unit.owner || unit.contact) {
			// Продаденият имот вече не е към другите имоти на стария собственик, а старият контакт се маха.
			const next: Unit = { ...$state.snapshot(unit), owner: undefined, contact };
			items.push({ op: { t: 'put', c: 'units', r: next }, text: `${unitName(unit)}: ${[contact ? 'нов контакт' : unit.contact && 'махнат е старият контакт', unit.owner && 'отделен от другите имоти на стария собственик'].filter(Boolean).join(', ')}` });
		}
		const res = await store.run(items);
		if (res) return (err = res);
		msg = SERVER ? `Смяната е записана. ${t.sale.next}` : 'Смяната е записана.';
		saleOpen = false;
		formerName = newName = newPhone = saleNote = '';
	}

	async function settle(o: OwnerChange) {
		if (!unit) return;
		const date = await askText(o.balance < 0 ? `Бившият собственик плаща ${formatEur(-o.balance)}. Дата (ГГГГ-ММ-ДД):` : `Връщате ${formatEur(o.balance)} на бившия собственик. Дата (ГГГГ-ММ-ДД):`, todayIso());
		if (!date) return;
		let holder: string | undefined;
		if (holders.length > 1) {
			const pick = await askText(`При кого ${o.balance < 0 ? 'влизат' : 'са били'} парите? ${holders.map((h, i) => `${i + 1} — ${h.name}`).join(', ')}`, '1');
			holder = holders[Number(pick) - 1]?.id;
			if (!holder) return;
		}
		const res = await store.run([
			{
				op: { t: 'put', c: 'ownerChanges', r: { ...$state.snapshot(o), settled: { date, holder } } },
				text: `Уредена сметка на бившия собственик на ${low(unitName(unit))}: ${o.balance < 0 ? `платени ${formatEur(-o.balance)}` : `върнати ${formatEur(o.balance)}`}`
			}
		]);
		if (res) err = res;
	}

	/** Името на бившия собственик е лично данно: може да се махне по всяко време (RG-41). */
	async function forget(o: OwnerChange) {
		if (!confirm('Името на бившия собственик ще се изтрие и няма да може да се върне. Сумите остават.')) return;
		err = (await store.run([{ op: { t: 'put', c: 'ownerChanges', r: { ...$state.snapshot(o), formerName: undefined } }, text: `Изтрито е името на бившия собственик на ${low(unitName(unit!))}` }])) ?? '';
	}

	async function removeChange(o: OwnerChange) {
		if (!unit) return;
		const reason = await askText('Защо изтривате тази смяна на собственика?');
		if (!reason) return;
		const res = await store.run([{ op: { t: 'del', c: 'ownerChanges', id: o.id, reason }, text: `Изтрита смяна на собственика на ${low(unitName(unit))} (${reason})` }]);
		if (res) err = res;
	}
</script>

<svelte:head><title>{unit ? unitName(unit) : 'Имот'} — Domovapp</title></svelte:head>

{#if unit}
	{#if fixing === unit.id && store.canEdit}
		<section class="card stack edit">
			{#if first !== from || first !== book.settings.startMonth}<label class="field when">{t.unit.since}<input class="inp" type="month" bind:value={() => from, (v) => (from = v && v >= first ? v : first)} min={first} /></label>{/if}
			{#key unit.id + from}<UnitForm {book} {unit} {from} run={(items) => store.run(items)} done={(m) => ((fixed = t.unit.saved(m)), (fixing = null))} cancel={() => (fixing = null)} />{/key}
		</section>
	{/if}
	<div class="grid">
		<section class="card"><AccountPanel {book} account={s.accounts.get(unit.id)!} charges={s.charges} unitId={unit.id} /></section>
		<section class="card stack">
			<div class="spread"><h2>Данни</h2>{#if store.canEdit && fixing !== unit.id}<button class="btn small act" aria-label="{t.unit.edit}: {t.unit.editHint}" onclick={() => ((fixing = unit.id), (fixed = ''))}>{t.unit.edit}</button>{/if}</div>
			{#if fixed}<p class="notice" role="status">{fixed}</p>{/if}
			<dl>
				<dt>Вход</dt><dd>{entrance?.name}</dd>
				<dt>Вид</dt><dd>{KIND[unit.kind]}, етаж {unit.floor}</dd>
				{#if unit.areaM2}<dt>Площ</dt><dd>{unit.areaM2.toLocaleString('bg-BG')} м²</dd>{/if}
				{#if unit.idealPart}<dt>Идеални части</dt><dd>{unit.idealPart.toLocaleString('bg-BG')} %</dd>{/if}
				<dt>Статус</dt><dd>{OCCUPANCY[now!.occupancy]}</dd>
				<dt>Живущи</dt><dd>{now!.residents}{now!.kidsUnder6 ? `, от тях ${now!.kidsUnder6} деца под 6 г.` : ''}{now!.pets ? `, животни: ${now!.pets}` : ''}</dd>
				<dt>{t.unit.name}</dt><dd>{unit.contact?.name || t.unit.none}</dd>
				<dt>{t.unit.phone}</dt><dd>{unit.contact?.phone || t.unit.none}</dd>
				<dt>{t.unit.email}</dt><dd class="mail">{unit.contact?.email || t.unit.none}</dd>
			</dl>
			{#if history.length}
				<details>
					<summary class="small">Промени по месеци ({history.length})</summary>
					<ul class="small">{#each history as h (h.month)}<li>От {monthLabel(h.month)}: {h.text}</li>{/each}</ul>
				</details>
			{/if}
			<div class="row">
				<a class="btn primary act" href="{resolve('/app/payments')}?unit={unit.id}">+ Плащане</a>
				<a class="btn" href="{resolve('/app/report')}?unit={unit.id}">Извлечение</a>
				<a class="btn" href={resolve('/app/units')}>Към имотите</a>
			</div>
		</section>
	</div>

	{#if payOn(book)}
		<section class="card stack mt">
			<h2>{t.pay.howTo}</h2>
			<PayInfo {book} units={[unit]} amount={Math.max(0, -balance)} />
		</section>
	{/if}

	{#if SERVER && store.rec}<div class="mt">{#key unit.id}<Access {book} id={store.rec.id} {unit} canEdit={store.canEdit} />{/key}</div>{/if}

	<section class="card stack mt">
		<h2>Имоти на същия собственик</h2>
		{#if same.length}
			<OwnerPanel {book} accounts={s.accounts} charges={s.charges} unitId={unit.id} />
			<div class="row act"><span class="muted small">Отдели:</span>{#each [unit, ...same] as u (u.id)}<button class="btn small" onclick={() => leaveOwner(u)}>{label(u)}</button>{/each}</div>
		{:else}
			<p class="muted small">Ако собственикът има и гараж, мазе или друг имот, свържете ги. Сметката им е обща, а се вижда колко струва всеки и за какво.</p>
		{/if}
		{#if groupErr}<p class="notice err">{groupErr}</p>{/if}
		<div class="row act">
			<select class="inp" bind:value={addId} aria-label="Имот на същия собственик"><option value="" disabled>Изберете имот</option>{#each free as u (u.id)}<option value={u.id}>{label(u)}, {KIND[u.kind].toLowerCase()}</option>{/each}</select>
			<button class="btn small" disabled={!addId} onclick={addToOwner}>Свържи</button>
		</div>
	</section>

	<section class="card stack mt">
		<div class="spread">
			<h2>Смяна на собственика</h2>
			{#if !saleOpen}<button class="btn small act" onclick={() => { saleOpen = true; formerName = unit.contact?.name ?? ''; }}>Имотът е продаден</button>{/if}
		</div>
		{#if err}<p class="notice err">{err}</p>{:else if msg}<p class="notice">{msg}</p>{/if}
		{#if saleOpen}
			<form class="stack" onsubmit={recordSale}>
				<p class="small">
					Сметката сега: <strong class="num">{formatEur(balance, { sign: true })}</strong>.
					{#if mode === 'keep'}По настройките сметката остава към имота: новият собственик поема {balance < 0 ? 'дълга' : balance > 0 ? 'надплатеното' : 'нулева сметка'}.
					{:else}По настройките сметката на имота става 0 €, а {formatEur(balance, { sign: true })} остават на бившия собственик, докато не се уредят.{/if}
					<span class="muted">Промяна — в „Настройки“.</span>
				</p>
				<div class="fields">
					<label class="field">Дата<input type="date" bind:value={saleDate} required /></label>
					<label class="field">Бивш собственик (по желание)<input bind:value={formerName} /></label>
					<label class="field">Нов собственик (по желание)<input bind:value={newName} /></label>
					<label class="field">Телефон на новия (по желание)<input bind:value={newPhone} inputmode="tel" /></label>
				</div>
				<label class="field">Бележка<input bind:value={saleNote} /></label>
				{#if isLocked(book, monthOf(saleDate))}<p class="notice warn">Месецът на тази дата е приключен.</p>{/if}
				{#if SERVER}<p class="muted small">{t.sale.stops}</p>{/if}
				<div class="row"><button class="btn primary">Запиши смяната</button><button type="button" class="btn" onclick={() => (saleOpen = false)}>Отказ</button></div>
			</form>
		{/if}
		{#if changes.length}
			<ul class="plain">
				{#each changes as o (o.id)}
					<li class="spread">
						<span>
							{dateBg(o.date)}{o.formerName ? `, бивш собственик: ${o.formerName}` : ''} —
							{#if o.mode === 'keep'}сметката остана към имота
							{:else if o.balance === 0}сметката беше на нула
							{:else if o.settled}{o.balance < 0 ? `платени ${formatEur(-o.balance)}` : `върнати ${formatEur(o.balance)}`} на {dateBg(o.settled.date)}{holders.length > 1 ? ` (${holderName(o.settled.holder)})` : ''}
							{:else}<span class={o.balance < 0 ? 'due' : 'ok'}>{o.balance < 0 ? `дължи ${formatEur(-o.balance)}` : `да му се върнат ${formatEur(o.balance)}`}</span>{/if}
						</span>
						<span class="row act">
							{#if o.mode === 'reset' && o.balance !== 0 && !o.settled}<button class="btn small" onclick={() => settle(o)}>Уредено</button>{/if}
							{#if o.formerName && (o.settled || o.mode === 'keep' || o.balance === 0)}<button class="btn small" onclick={() => forget(o)}>Изтрий името</button>{/if}
							{#if !o.settled && !isLocked(book, monthOf(o.date))}<button class="btn small" onclick={() => removeChange(o)}>Изтрий</button>{/if}
						</span>
					</li>
				{/each}
			</ul>
		{/if}
	</section>
{:else}
	<p class="notice warn">Имотът не е намерен. <a href={resolve('/app/units')}>Към имотите</a></p>
{/if}

<style>
	.grid {
		display: grid;
		grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr);
		gap: 16px;
		align-items: start;
	}
	h2 {
		margin: 0;
		font-size: 1.125rem;
	}
	.mt {
		margin-top: 16px;
	}
	.edit {
		margin-bottom: 16px;
	}
	.when {
		max-width: 320px;
	}
	.mail {
		overflow-wrap: anywhere;
	}
	.plain {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.plain li {
		padding: 8px 0;
		border-top: 1px solid var(--line);
		font-size: 0.875rem;
	}
	.due {
		color: var(--due);
		font-weight: 600;
	}
	.ok {
		color: var(--paid-ink);
		font-weight: 600;
	}
	dl {
		display: grid;
		grid-template-columns: auto 1fr;
		gap: 6px 14px;
		margin: 0;
		font-size: 0.875rem;
	}
	dt {
		color: var(--muted);
	}
	dd {
		margin: 0;
	}
	@media (max-width: 900px) {
		.grid {
			grid-template-columns: 1fr;
		}
	}
</style>
