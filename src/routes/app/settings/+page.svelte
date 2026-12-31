<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { onMount } from 'svelte';
	import { formatEur, parseEur } from '#lib/core/money.ts';
	import { holdersOf, newId } from '#lib/core/ops.ts';
	import { monthLabel, monthOf } from '#lib/core/months.ts';
	import { hasFund, legalMinimum, minWageFor, wages } from '#lib/core/ledger.ts';
	import { changeFund, changeShares, defaultFrom, diff, firstOpenMonth, FUND_RULE, fundAt, SHARES_RULE, sharesAt, type SharesRule } from '#lib/core/timeline.ts';
	import type { FundMethod, FundSettings, Holder, Theme, UnitKind } from '#lib/core/types.ts';
	import { archive } from '#lib/store/archive.svelte.ts';
	import { downloadBackup } from '#lib/store/backup.ts';
	import { store } from '#lib/store/book.svelte.ts';
	import { dropAll } from '#lib/store/files.ts';
	import { log } from '#lib/store/log.ts';
	import { role } from '#lib/store/role.svelte.ts';
	import { clearCurrentId, deleteBook, isPersisted, requestPersist } from '#lib/store/db.ts';
	import { SERVER } from '#lib/store/remote.ts';
	import { session } from '#lib/store/session.svelte.ts';
	import { t } from '#lib/texts/index.ts';
	import KindPicker from '#lib/ui/KindPicker.svelte';
	import PayModule from '#lib/ui/PayModule.svelte';
	import Handover from '#lib/ui/Handover.svelte';
	import Members from '#lib/ui/Members.svelte';
	import SharesPicker from '#lib/ui/SharesPicker.svelte';
	import Structure from '#lib/ui/Structure.svelte';
	import ThemePicker from '#lib/ui/ThemePicker.svelte';
	import { ALL } from '#lib/ui/launch.ts';
	import { themeName } from '#lib/ui/theme.ts';
	import { low, COLLECT, dateBg, eurInput, FUND, fundHistory, kindsIn, MONTH_NAMES, sharesHistory, sharesText } from '#lib/ui/labels.ts';
	import { askText } from '#lib/ui/ask.ts';

	const book = $derived(store.book!);
	let name = $state(store.book!.settings.name);
	let address = $state(store.book!.settings.address ?? '');
	let openingCash = $state((store.book!.settings.openingCash / 100).toLocaleString('bg-BG', { minimumFractionDigits: 2 }));
	let startMonth = $state(store.book!.settings.startMonth);
	// Правилото на фонда важи от месец (RG-39).
	let from = $state(defaultFrom(store.book!, monthOf(new Date())));
	let fund0 = fundAt(store.book!.settings, defaultFrom(store.book!, monthOf(new Date())));
	let fundMethod = $state<FundMethod>(fund0.method);
	let fundAmount = $state(eurInput(fund0.amount));
	let fundFloor = $state(!!fund0.floor);
	const least = $derived(legalMinimum(minWageFor(book, Number((from || monthOf(new Date())).slice(0, 4)))));
	let collect = $state(store.book!.settings.fund.collect ?? 'included');
	let fundOpening = $state(eurInput(store.book!.settings.fund.opening ?? 0));
	let fundKinds = $state<UnitKind[] | undefined>(fund0.onlyKinds);
	let annualKinds = $state<UnitKind[] | undefined>(store.book!.settings.annual?.onlyKinds);
	const kinds = $derived(kindsIn(book.units));
	const locked = $derived(book.closures.length > 0 && !role.admin);
	// Пари и вноски
	const st0 = store.book!.settings;
	// Банковите сметки са в модула „Плащания по банка“.
	const cashOnly = (s: typeof st0) => holdersOf(s).filter((h) => !h.bank).map((h) => ({ ...h }));
	let holders = $state<Holder[]>(cashOnly(st0));
	let openingHolder = $state(st0.openingHolder ?? holdersOf(st0)[0].id);
	let annualOn = $state(!!st0.annual);
	let annualOccupied = $state(eurInput(st0.annual?.occupied ?? 7000));
	let annualEmpty = $state(eurInput(st0.annual?.empty ?? 3500));
	let dueMonth = $state(st0.annual?.dueMonth ?? 6);
	let onSale = $state<'keep' | 'reset'>(st0.onSale ?? 'keep');

	async function saveMoney(e: SubmitEvent) {
		e.preventDefault();
		err = msg = '';
		let annual;
		try {
			annual = annualOn ? { occupied: parseEur(annualOccupied || '0'), empty: parseEur(annualEmpty || '0'), dueMonth, onlyKinds: $state.snapshot(annualKinds) } : undefined;
		} catch (x) {
			return (err = (x as Error).message);
		}
		const list: Holder[] = [...holders.map((h) => ({ id: h.id, name: h.name.trim() })), ...($state.snapshot(holdersOf(book.settings).filter((h) => h.bank)) as Holder[])];
		const res = await store.run([
			{
				op: { t: 'settings', settings: { holders: list, openingHolder: list.some((h) => h.id === openingHolder) ? openingHolder : list[0]?.id, annual, onSale } },
				text: `Пари и вноски: ${list.map((h) => h.name).join(', ')}; ${annual ? `годишна вноска ${formatEur(annual.occupied)} / ${formatEur(annual.empty)} до края на ${MONTH_NAMES[annual.dueMonth]}` : 'без годишна вноска'}; при продажба сметката ${onSale === 'keep' ? 'остава към имота' : 'се нулира'}`
			}
		]);
		if (res) {
			err = res;
			holders = cashOnly(book.settings);
		} else msg = 'Запазено.';
	}

	// Кой поема дела на тези, които не плащат (RG-45)
	let sharesFrom = $state(defaultFrom(store.book!, monthOf(new Date())));
	let shares = $state<SharesRule>(sharesAt(store.book!.settings, defaultFrom(store.book!, monthOf(new Date()))));
	const anyExcluded = $derived(book.categories.some((c) => c.exceptFloors?.length) || book.units.some((u) => u.excludedFrom?.length));
	async function saveShares(e: SubmitEvent) {
		e.preventDefault();
		err = msg = '';
		const month = sharesFrom > firstOpenMonth(book) ? sharesFrom : firstOpenMonth(book);
		const changed = diff(sharesAt(book.settings, month), $state.snapshot(shares), SHARES_RULE);
		if (!Object.keys(changed).length) return (msg = 'Няма промяна.');
		const since = month > book.settings.startMonth ? `, от ${monthLabel(month)}` : '';
		const res = await store.run([{ op: { t: 'settings', settings: { shares: changeShares($state.snapshot(book.settings.shares), changed, month, book.settings.startMonth) } }, text: `Имоти, които не плащат: ${sharesText(shares)}${since}` }]);
		if (res) err = res;
		else msg = `Запазено${since}.`;
	}

	async function pickTheme(theme: Theme) {
		err = msg = '';
		err = (await store.run([{ op: { t: 'settings', settings: { theme } }, text: t.look.log(themeName(theme)) }])) ?? '';
	}

	let wageYear = $state(String(new Date().getFullYear()));
	let wage = $state('');
	let persisted = $state(false);
	let msg = $state('');
	let err = $state('');

	onMount(async () => (persisted = await isPersisted()));

	async function saveSettings(e: SubmitEvent) {
		e.preventDefault();
		err = msg = '';
		let cash = 0;
		let amount = 0;
		let opening = 0;
		try {
			cash = parseEur(openingCash.replace('−', '-') || '0');
			amount = fundMethod === 'fixed' || fundMethod === 'idealParts' ? parseEur(fundAmount) : 0;
			opening = fundMethod === 'off' && !hasFund(book) ? 0 : parseEur(fundOpening || '0');
		} catch (x) {
			return (err = (x as Error).message);
		}
		const rule = { method: fundMethod, amount, onlyKinds: $state.snapshot(fundKinds), floor: fundMethod === 'idealParts' && fundFloor ? (true as const) : undefined };
		const month = from > firstOpenMonth(book) ? from : firstOpenMonth(book);
		const changed = diff(fund0, { ...fund0, ...rule }, FUND_RULE);
		const fund: FundSettings = { ...changeFund($state.snapshot(book.settings.fund) as FundSettings, changed, month, book.settings.startMonth), collect, opening: opening || undefined };
		const since = Object.keys(changed).length && month > book.settings.startMonth ? `, от ${monthLabel(month)}` : '';
		const res = await store.run([
			{
				op: { t: 'settings', settings: { name: name.trim() || book.settings.name, address: address.trim() || undefined, openingCash: cash, fund, ...(startMonth !== book.settings.startMonth ? { startMonth } : {}) } },
				text: `Настройки: ${FUND[fundMethod]}${rule.floor ? ', не под законовия минимум' : ''}${fundMethod === 'off' ? '' : collect === 'separate' ? ', отделно' : ', включен'}${amount ? ` ${formatEur(amount)}` : ''}${since}, каса при старта ${formatEur(cash)}${startMonth !== book.settings.startMonth ? `, ${low(t.fix.start)} ${monthLabel(startMonth)}` : ''}`
			}
		]);
		if (res) return (err = res);
		fund0 = fundAt(book.settings, month);
		msg = `Настройките са запазени${since && ` и важат${since.slice(1)}`}.`;
	}

	async function saveWage(e: SubmitEvent) {
		e.preventDefault();
		try {
			const c = parseEur(wage);
			const res = await store.run([{ op: { t: 'settings', settings: { minWage: { ...book.settings.minWage, [wageYear]: c } } }, text: `МРЗ за ${wageYear}: ${formatEur(c)}` }]);
			if (res) err = res;
			wage = '';
		} catch (x) {
			err = (x as Error).message;
		}
	}

	async function backup() {
		if (!store.rec) return;
		const missing = await downloadBackup(store.rec);
		if (missing) err = t.files.notInArchive(missing);
		await store.markBackup();
	}

	async function chooseFolder() {
		if (!store.rec) return;
		err = msg = '';
		const res = await archive.choose(store.rec);
		if (res) err = res;
		else if (archive.state === 'on') msg = `Автоматичният архив е включен. Файлът е в папка „${archive.folderName}“.`;
	}
	const timeBg = (iso: string) => new Date(iso).toLocaleTimeString('bg-BG', { hour: '2-digit', minute: '2-digit' });

	async function persist() {
		persisted = await requestPersist();
		if (!persisted) err = 'Браузърът не потвърди постоянно хранилище. Добавете страницата на началния екран или пазете архив редовно.';
	}

	async function remove() {
		if (!store.rec) return;
		const typed = await askText(t.place.removeAsk(book.settings.name));
		if (typed?.trim().toUpperCase() !== 'ИЗТРИЙ') return;
		await archive.stop(store.rec.id);
		try {
			await deleteBook(store.rec.id);
			await dropAll(store.rec.id);
		} catch (e) {
			return void (err = (e as Error).message);
		}
		clearCurrentId();
		log('book', `Изтрита книга „${book.settings.name}“ от този браузър`);
		goto(resolve('/start') + ALL);
	}
</script>

<svelte:head><title>Настройки — Domovapp</title></svelte:head>

<div class="stack">
	<h1 class="title">Настройки</h1>
	{#if err}<p class="notice err">{err}</p>{:else if msg}<p class="notice">{msg}</p>{/if}

	{#if store.demo}<section class="card stack"><h2>Архив</h2><p class="muted">{t.demo.backup}</p></section>{:else}
	<section class="card stack">
		<h2>Архив</h2>
		<p class="muted">{t.place.backup}</p>
		{#if !SERVER}<p class="small">Последно изтеглен архив: {store.rec?.lastBackup ? dateBg(store.rec.lastBackup) : 'няма'}</p>{/if}
		<div class="row">
			<button class="btn primary" onclick={backup}>Изтегли архив</button>
			<button class="btn" onclick={() => store.rec && downloadBackup(store.rec, false)}>Архив без имена и телефони</button>
			{#if !SERVER}<button class="btn" onclick={persist} disabled={persisted}>{persisted ? 'Постоянното хранилище е включено' : 'Помоли браузъра да пази данните'}</button>{/if}
		</div>
		{#if !SERVER}<h3>Автоматичен архив в папка</h3>{/if}
		{#if SERVER}<!-- Сървърът прави архив всяка нощ. -->
		{:else if !archive.supported}
			<p class="muted small">Има го в Chrome и Edge на компютър. Тук изтегляйте архива сами, а Domovapp ще ви напомня.</p>
		{:else if archive.state === 'off'}
			<p class="muted small">След всяка промяна Domovapp записва файла за деня в избрана от вас папка. Ако папката е от Google Drive или OneDrive на компютъра, архивът отива и в облака. Във файла има имена и телефони.</p>
			<div><button class="btn" onclick={chooseFolder}>Избери папка</button></div>
		{:else}
			<p class="small">{archive.state === 'on' ? '✓ Включен' : archive.state === 'ask' ? '! Чака разрешение' : '! Не работи'}: папка „{archive.folderName}“{archive.lastAt ? `, последен запис ${dateBg(archive.lastAt)} в ${timeBg(archive.lastAt)}` : ''}.</p>
			<div class="row">
				{#if archive.state === 'ask'}<button class="btn primary" onclick={() => store.rec && archive.resume(store.rec)}>Продължи архива</button>{/if}
				<button class="btn" onclick={chooseFolder}>Смени папката</button>
				<button class="btn" onclick={() => store.rec && archive.stop(store.rec.id)}>Спри</button>
			</div>
			<p class="muted small">За всеки ден остава по един файл. Старите не се трият сами.</p>
		{/if}
	</section>
	{/if}

	{#if SERVER && store.rec}{#key store.rec.passing?.id}<Members book={store.rec.id} canEdit={store.rec.role !== 'auditor'} />{/key}{/if}

	<form class="card stack" onsubmit={saveSettings} inert={!store.canEdit}>
		<h2>Етажна собственост</h2>
		<div class="fields">
			<label class="field">Име<input bind:value={name} /></label>
			<label class="field">Адрес<input bind:value={address} /></label>
			<label class="field">Пари в касата при старта (€)<input inputmode="decimal" bind:value={openingCash} disabled={locked} /></label>
			<label class="field">{t.fix.start}<input type="month" bind:value={startMonth} disabled={locked} required /></label>
		</div>
		{#if !locked}<p class="muted small">{t.fix.startHint}</p>{/if}
		<h3>Фонд „Ремонт“</h3>
		{#each Object.entries(FUND) as [id, label] (id)}
			<label class="check"><input type="radio" name="fund" value={id} bind:group={fundMethod} /> {label}</label>
		{/each}
		{#if fundMethod === 'fixed' || fundMethod === 'idealParts'}
			<label class="field narrow">{fundMethod === 'fixed' ? 'Сума на имот на месец (€)' : 'Обща сума на месец (€)'}<input inputmode="decimal" bind:value={fundAmount} /></label>
			{#if fundMethod === 'idealParts'}<label class="check"><input type="checkbox" bind:checked={fundFloor} /> {t.law.floor(formatEur(least))}</label>{/if}
		{/if}
		<p class="muted small">{t.law.fund}</p>
		{#if from !== book.settings.startMonth || book.settings.startMonth < monthOf(new Date())}<label class="field narrow">Начинът и сумата важат от<input type="month" bind:value={from} min={firstOpenMonth(book)} /></label>{/if}
		{#if book.settings.fund.past?.length}<ul class="small muted">{#each fundHistory(book.settings) as h (h)}<li>{h}</li>{/each}</ul>{/if}
		{#if fundMethod !== 'off'}
			{#each Object.entries(COLLECT) as [id, label] (id)}
				<label class="check"><input type="radio" name="collect" value={id} bind:group={collect} /> {label}</label>
			{/each}
			<div class="row"><span class="muted small">Плащат го:</span><KindPicker {kinds} bind:value={fundKinds} label="Кои имоти плащат фонда" /></div>
			<label class="field narrow">Събрано във фонда при старта (€)<input inputmode="decimal" bind:value={fundOpening} disabled={locked} placeholder="0,00" /></label>
			<p class="muted small">Тази сума е част от парите в касата при старта.</p>
		{/if}
		{#if locked}<p class="muted small">Началните суми са заключени, защото има приключен месец.</p>{/if}
		<div><button class="btn primary">Запази</button></div>
	</form>

	<form class="card stack" onsubmit={saveShares} inert={!store.canEdit}>
		<h2>Имоти, които не плащат</h2>
		<SharesPicker bind:value={shares} floors={anyExcluded} />
		{#if sharesFrom !== book.settings.startMonth || book.settings.startMonth < monthOf(new Date())}<label class="field narrow">Важи от<input type="month" bind:value={sharesFrom} min={firstOpenMonth(book)} /></label>{/if}
		{#if book.settings.shares?.past?.length}<ul class="small muted">{#each sharesHistory(book.settings) as h (h)}<li>{h}</li>{/each}</ul>{/if}
		<p class="muted small">Самото освобождаване се отбелязва в „Имоти“, а етажите, които не плащат категория — в „Сметки“.</p>
		<div><button class="btn primary">Запази</button></div>
	</form>

	<section class="card stack" inert={!store.canEdit}>
		<h2>{t.look.title}</h2>
		<p class="muted small">{t.look.lead}</p>
		<ThemePicker value={book.settings.theme ?? 'aqua'} onpick={pickTheme} />
	</section>

	<section class="card stack" inert={!store.canEdit}>
		<h2>Сгради и входове</h2>
		<Structure {book} run={(items) => store.run(items)} />
	</section>

	{#if !store.demo}<section class="card stack act">
		<h2>{t.into.card}</h2>
		<p class="muted small">{t.into.cardText}</p>
		<div><a class="btn" href="{resolve('/import')}?into=1">{t.into.link}</a></div>
	</section>{/if}

	<form class="card stack" onsubmit={saveMoney} inert={!store.canEdit}>
		<h2>Пари и вноски</h2>
		<h3>У кого са парите</h3>
		{#each holders as h, i (h.id)}
			<div class="row">
				<input class="inp" bind:value={h.name} aria-label="Име" required />
				{#if i > 0}<button type="button" class="btn small" onclick={() => holders.splice(i, 1)}>Махни</button>{/if}
			</div>
		{/each}
		<div><button type="button" class="btn small" onclick={() => holders.push({ id: newId('h'), name: holders.length === 1 ? 'Касиер' : '' })}>+ Още човек (касиер)</button></div>
		{#if holders.length > 1}
			<label class="field narrow">Парите при старта са у
				<select bind:value={openingHolder}>{#each holders as h (h.id)}<option value={h.id}>{h.name}</option>{/each}</select>
			</label>
		{/if}
		<p class="muted small">Човек, при когото има записани пари, не може да се махне. Първо предайте парите в „Плащания“.</p>

		<h3>Годишна вноска</h3>
		<label class="check"><input type="checkbox" bind:checked={annualOn} /> Следим годишна вноска</label>
		{#if annualOn}
			<div class="fields">
				<label class="field">Обитаван имот (€)<input inputmode="decimal" bind:value={annualOccupied} /></label>
				<label class="field">Необитаван имот (€)<input inputmode="decimal" bind:value={annualEmpty} /></label>
				<label class="field">Срок: до края на<select bind:value={dueMonth}>{#each MONTH_NAMES.slice(1) as m, i (i)}<option value={i + 1}>{m}</option>{/each}</select></label>
			</div>
			<div class="row"><span class="muted small">Дължат я:</span><KindPicker {kinds} bind:value={annualKinds} label="Кои имоти дължат годишна вноска" /></div>
			<p class="muted small">Всичко, внесено през годината, се брои към вноската. „Не се знае“ се брои като обитаван.</p>
		{/if}

		<h3>При продажба на имот</h3>
		<label class="check"><input type="radio" name="sale" value="keep" bind:group={onSale} /> Сметката остава към имота</label>
		<label class="check"><input type="radio" name="sale" value="reset" bind:group={onSale} /> Сметката се нулира, остатъкът е на бившия собственик</label>
		<div><button class="btn primary">Запази</button></div>
	</form>

	<div inert={!store.canEdit}><PayModule {book} run={(items) => store.run(items)} /></div>

	<form class="card stack" onsubmit={saveWage} inert={!store.canEdit}>
		<h2>Минимална работна заплата (за минимума на фонда)</h2>
		<p class="small muted">{Object.entries(wages(book)).map(([y, v]) => `${y}: ${formatEur(v)}`).join('; ')}</p>
		<div class="row">
			<input class="inp yr" type="number" bind:value={wageYear} aria-label="Година" />
			<input class="inp" inputmode="decimal" bind:value={wage} placeholder="МРЗ в евро" aria-label="МРЗ" />
			<button class="btn">Добави</button>
		</div>
	</form>

	<Handover {book} />

	{#if !store.demo && (!SERVER || session.me?.admin)}
	<section class="card stack">
		<h2>Изтриване</h2>
		<p class="muted small">{t.place.remove}</p>
		<div><button class="btn danger" onclick={remove}>{t.place.removeButton}</button></div>
	</section>
	{/if}
</div>

<style>
	h2 {
		margin: 0;
		font-size: 1.125rem;
	}
	h3 {
		margin: 6px 0 0;
		font-size: 0.9375rem;
	}
	.narrow {
		max-width: 260px;
	}
	.yr {
		width: 100px;
	}
</style>
