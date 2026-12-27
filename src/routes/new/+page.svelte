<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { formatEur, parseEur } from '#lib/core/money.ts';
	import { isMonth, monthOf } from '#lib/core/months.ts';
	import { newId } from '#lib/core/ops.ts';
	import { legalMinimum } from '#lib/core/ledger.ts';
	import { DEFAULT_CATEGORIES, lawful, LIVING_KINDS, MIN_WAGE, setupOps, toEntries, type BuildingInput } from '#lib/core/setup.ts';
	import type { SharesRule } from '#lib/core/timeline.ts';
	import type { Book, Category, FundMethod, Method, Settings, Theme, UnitKind } from '#lib/core/types.ts';
	import { createBook } from '#lib/store/book.svelte.ts';
	import { SERVER } from '#lib/store/remote.ts';
	import { t } from '#lib/texts/index.ts';
	import Brand from '#lib/ui/Brand.svelte';
	import Avatar from '#lib/ui/Avatar.svelte';
	import KindPicker from '#lib/ui/KindPicker.svelte';
	import SharesPicker from '#lib/ui/SharesPicker.svelte';
	import Facade from '#lib/ui/Facade.svelte';
	import FolkSees, { type Sees } from '#lib/ui/FolkSees.svelte';
	import FloorsInput from '#lib/ui/FloorsInput.svelte';
	import ThemePicker from '#lib/ui/ThemePicker.svelte';
	import { ALL } from '#lib/ui/launch.ts';
	import { showTheme } from '#lib/ui/theme.ts';
	import { resizeFloors } from '#lib/core/floors.ts';
	import { apply } from '#lib/core/ops.ts';
	import { cap, COLLECT, entranceName, FUND, METHOD, MONTH_NAMES, parseFloors } from '#lib/ui/labels.ts';

	const EXTRA: Array<[UnitKind, string]> = [['garage', 'Гаражи'], ['parking', 'Паркоместа'], ['storage', 'Мазета'], ['shop', 'Магазини']];
	const noExtra = (): Partial<Record<UnitKind, number>> => ({ garage: 0, parking: 0, storage: 0, shop: 0 });

	let name = $state('');
	let address = $state('');
	let buildings = $state<BuildingInput[]>([{ name: 'Блок 1', entrances: [{ name: 'А', from: 1, to: 20, floors: 5, firstFloor: 1, extra: noExtra() }] }]);
	let theme = $state<Theme>('aqua');
	$effect(() => showTheme(theme));
	$effect(() => () => showTheme());
	let startMonth = $state(monthOf(new Date()));
	let openingCash = $state('0');
	let fundMethod = $state<FundMethod>('off');
	let fundFloor = $state(true);
	let fundAmount = $state('');
	let cashier = $state(false);
	let openingAtCashier = $state(false);
	let annualOn = $state(false);
	let annualOccupied = $state('70,00');
	let annualEmpty = $state('35,00');
	let dueMonth = $state(6);
	let onSale = $state<'keep' | 'reset'>('keep');
	let sees = $state.raw<Sees>({});
	// Правила за делене: по закона или както са решили собствениците (RG-34).
	interface Rule {
		name: string;
		method: Method;
		kinds: UnitKind[] | undefined;
		floors: string;
	}
	let byLaw = $state(true);
	let decision = $state('');
	let rules = $state<Rule[]>(DEFAULT_CATEGORIES.map((c) => ({ name: c.name, method: c.method, kinds: c.method === 'idealParts' ? undefined : LIVING_KINDS, floors: '' })));
	let shares = $state<SharesRule>({ exempt: 'others', excluded: 'others' });
	const anyFloors = $derived(!byLaw && rules.some((r) => r.floors.trim()));
	let collect = $state<'included' | 'separate'>('included');
	let fundOpening = $state('');
	let fundKinds = $state<UnitKind[] | undefined>(LIVING_KINDS);
	let annualKinds = $state<UnitKind[] | undefined>(LIVING_KINDS);
	let error = $state('');
	let saving = $state(false);

	const extras = (e: BuildingInput['entrances'][number]) => Object.values(e.extra ?? {}).reduce((s, n) => s + (n || 0), 0);
	const total = $derived(buildings.reduce((s, b) => s + b.entrances.reduce((t, e) => t + Math.max(0, e.to - e.from + 1) + extras(e), 0), 0));
	/** Видовете, които ще ги има — за да се избере кой какво плаща. */
	const kinds = $derived<UnitKind[]>(['apartment', ...EXTRA.map(([k]) => k).filter((k) => buildings.some((b) => b.entrances.some((e) => (e.extra?.[k] ?? 0) > 0)))]);
	const year = $derived(startMonth.slice(0, 4) in MIN_WAGE ? startMonth.slice(0, 4) : Object.keys(MIN_WAGE).sort().at(-1)!);

	/** Картинката под входовете. При стотици имоти я няма, за да не бави писането. */
	const preview = $derived.by(() => {
		if (total < 1 || total > 300) return null;
		let book: Book | null = null;
		const input = { settings: { name: '', startMonth: '2027-01', openingCash: 0, fund: { method: 'off' as const, amount: 0 }, minWage: {} }, buildings: $state.snapshot(buildings), categories: [] };
		for (const { op } of setupOps(input)) book = apply(book, op);
		return book;
	});
	type EntranceRow = BuildingInput['entrances'][number];
	/** Друг брой етажи не изтрива въведеното по етажи; друг номер мести и последния. */
	function reflow(en: EntranceRow, keepTotal = false) {
		if (!en.perFloor) return;
		if (keepTotal) return void (en.perFloor = undefined);
		en.perFloor = resizeFloors(en.perFloor, en.floors);
		en.to = en.from + en.perFloor.reduce((s, n) => s + n, 0) - 1;
	}

	function addEntrance(b: BuildingInput) {
		const last = b.entrances.at(-1);
		const from = last ? last.to + 1 : 1;
		b.entrances.push({ name: String.fromCharCode(1040 + b.entrances.length), from, to: from + (last ? last.to - last.from : 19), floors: last?.floors ?? 5, firstFloor: 1, extra: noExtra() });
	}
	function addBuilding() {
		buildings.push({ name: `Блок ${buildings.length + 1}`, entrances: [{ name: 'А', from: 1, to: 20, floors: 5, firstFloor: 1, extra: noExtra() }] });
	}

	async function create(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		if (!name.trim()) return (error = 'Въведете име на етажната собственост.');
		if (!isMonth(startMonth)) return (error = 'Изберете месец на началото.');
		if (total < 1) return (error = 'Добавете поне един имот.');
		if (total > 2000) return (error = 'Най-много 2000 имота.');
		for (const b of buildings) for (const en of b.entrances) if (en.to < en.from) return (error = `${cap(entranceName(en))}: последният номер е по-малък от първия.`);
		let cash = 0;
		let amount = 0;
		let opening = 0;
		let annual: Settings['annual'];
		const categories: Array<Omit<Category, 'id'>> = [];
		for (const r of rules) {
			const floors = parseFloors(r.floors);
			if (!r.name.trim()) return (error = 'Има категория без име.');
			if (!floors) return (error = `„${r.name}“: етажите се пишат с числа, напр. 1.`);
			const c: Omit<Category, 'id'> = { name: r.name.trim(), method: r.method, onlyKinds: $state.snapshot(r.kinds), exceptFloors: floors.length ? floors : undefined };
			const law = lawful(c);
			categories.push(byLaw ? law : { ...c, decision: c.method !== law.method || c.exceptFloors ? decision.trim() || undefined : undefined });
		}
		try {
			cash = parseEur(openingCash || '0');
			amount = fundMethod === 'fixed' || fundMethod === 'idealParts' ? parseEur(fundAmount) : 0;
			opening = fundMethod === 'off' ? 0 : parseEur(fundOpening || '0');
			if (annualOn) annual = { occupied: parseEur(annualOccupied || '0'), empty: parseEur(annualEmpty || '0'), dueMonth, onlyKinds: $state.snapshot(annualKinds) };
		} catch (err) {
			return (error = (err as Error).message);
		}
		const holders = cashier ? [{ id: 'main', name: 'Домоуправител' }, { id: 'k', name: 'Касиер' }] : undefined;
		if ((fundMethod === 'fixed' || fundMethod === 'idealParts') && amount <= 0) return (error = 'Въведете сумата за фонд „Ремонт“.');
		if (opening < 0) return (error = 'Събраното във фонда не може да е отрицателно.');
		saving = true;
		const items = setupOps({
			settings: {
				name: name.trim(),
				address: address.trim() || undefined,
				theme: theme === 'aqua' ? undefined : theme,
				startMonth,
				openingCash: cash,
				fund: fundMethod === 'off' ? { method: 'off', amount: 0 } : { method: fundMethod, amount, ...(fundMethod === 'idealParts' && fundFloor ? { floor: true as const } : {}), collect, opening: opening || undefined, onlyKinds: $state.snapshot(fundKinds) },
				minWage: { ...MIN_WAGE },
				holders,
				openingHolder: cashier && openingAtCashier ? 'k' : undefined,
				annual,
				onSale,
				...sees,
				shares: { exempt: shares.exempt, excluded: anyFloors ? shares.excluded : 'others' }
			},
			buildings: $state.snapshot(buildings),
			categories
		});
		try {
			await createBook(newId('es'), name.trim(), toEntries(items));
		} catch (e) {
			saving = false;
			return (error = SERVER ? (e as Error).message : 'Записът не успя. Браузърът може да е в частен режим или без свободно място.');
		}
		goto(resolve('/app/units'));
	}
</script>

<svelte:head><title>Нова етажна собственост — Domovapp</title></svelte:head>

<div class="wrap narrow">
	<header class="spread top"><Brand /><a class="btn" href="{resolve('/start')}{ALL}">Отказ</a><Avatar /></header>
	<h1 class="title">Нова етажна собственост</h1>
	<p class="muted">Попълнете основното. Всичко може да се промени и по-късно. {t.place.stay} Имате данни в Excel или друго приложение? <a href={resolve('/import')}>Внесете ги</a></p>

	<form class="stack" onsubmit={create}>
		<section class="card stack">
			<h2>1. Име</h2>
			<div class="fields">
				<label class="field">Име (как я наричате)<input bind:value={name} placeholder="бл. 23, вх. А" required /></label>
				<label class="field">Адрес (по желание)<input bind:value={address} placeholder="ул. …, гр. …" /></label>
			</div>
		</section>

		<section class="card stack">
			<h2>2. Сгради, входове и имоти</h2>
			<p class="muted small">Номерата на имотите се създават наведнъж. Гаражите, паркоместата, мазетата и магазините се създават като Г1, П1, С1, М1. После в „Имоти“ ги свързвате със собственика им.</p>
			{#each buildings as b, bi (bi)}
				<div class="bld stack">
					<div class="spread">
						<label class="field grow">Сграда<input bind:value={b.name} /></label>
						{#if buildings.length > 1}<button type="button" class="btn small danger" onclick={() => buildings.splice(bi, 1)}>Махни сградата</button>{/if}
					</div>
					<div class="tbl-wrap">
						<table class="tbl">
							<thead><tr><th>Вход</th><th>От №</th><th>До №</th><th>Етажи</th><th>Първи етаж</th>{#each EXTRA as [k, l] (k)}<th>{l}</th>{/each}<th class="r">Общо</th><th></th></tr></thead>
							<tbody>
								{#each b.entrances as en, ei (ei)}
									<tr>
										<td><input class="inp w6" bind:value={en.name} aria-label="Вход" /></td>
										<td><input class="inp w5" type="number" min="1" bind:value={en.from} oninput={() => reflow(en)} aria-label="От номер" /></td>
										<td><input class="inp w5" type="number" min="1" bind:value={en.to} oninput={() => reflow(en, true)} aria-label="До номер" /></td>
										<td><input class="inp w4" type="number" min="1" max="60" bind:value={en.floors} oninput={() => reflow(en)} aria-label="Етажи" /></td>
										<td><input class="inp w4" type="number" min="-3" max="60" bind:value={en.firstFloor} aria-label="Първи етаж" /></td>
										{#each EXTRA as [k, l] (k)}<td><input class="inp w4" type="number" min="0" max="200" bind:value={en.extra![k]} aria-label={l} /></td>{/each}
										<td class="r">{Math.max(0, en.to - en.from + 1) + extras(en)}</td>
										<td>{#if b.entrances.length > 1}<button type="button" class="btn small" onclick={() => b.entrances.splice(ei, 1)}>Махни</button>{/if}</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
					{#each b.entrances as en, ei (ei)}
						<FloorsInput label={t.look.perFloor(cap(entranceName(en)))} bind:value={en.perFloor} total={Math.max(0, en.to - en.from + 1)} floors={en.floors || 1} first={en.firstFloor} onchange={(n) => (en.to = en.from + n - 1)} />
					{/each}
					<div><button type="button" class="btn small" onclick={() => addEntrance(b)}>+ Вход</button></div>
				</div>
			{/each}
			<div class="spread"><button type="button" class="btn small" onclick={addBuilding}>+ Сграда</button><strong>Общо имоти: {total}</strong></div>
			<p class="muted small">{t.look.perFloorHint}</p>
			<h3>{t.look.title}</h3>
			<ThemePicker bind:value={theme} />
			{#if preview}
				<h3>{t.look.preview}</h3>
				<Facade book={preview} accounts={new Map()} plain />
			{/if}
		</section>

		<section class="card stack">
			<h2>3. Начало</h2>
			<div class="fields">
				<label class="field">Първи месец в Domovapp<input type="month" bind:value={startMonth} required /></label>
				<label class="field">Пари в касата към началото (€)<input inputmode="decimal" bind:value={openingCash} /></label>
			</div>
			<p class="muted small">Ако някой имот дължи или е платил напред от преди, това се въвежда в „Имоти“ като „Пренесено при старта“.</p>
		</section>

		<section class="card stack">
			<h2>4. Как се делят разходите</h2>
			<label class="check"><input type="radio" name="law" value={true} bind:group={byLaw} /> По закона: поддръжката на брой хора, ремонтите по идеални части</label>
			<label class="check"><input type="radio" name="law" value={false} bind:group={byLaw} /> Както са решили собствениците</label>
			<div class="tbl-wrap">
				<table class="tbl">
					<thead><tr><th>Категория</th><th>Как се дели</th>{#if kinds.length > 1}<th>Кой плаща</th>{/if}{#if !byLaw}<th>Етажи, които не плащат</th>{/if}<th></th></tr></thead>
					<tbody>
						{#each rules as r, i (i)}
							<tr>
								<td><input class="inp w12" bind:value={r.name} aria-label="Категория" /></td>
								<td>{#if byLaw}{METHOD[lawful({ name: '', method: r.method }).method]}{r.name.trim() && lawful({ name: r.name, method: r.method }).noPets ? `, ${t.law.noPets}` : ''}{:else}<select class="inp" bind:value={r.method} aria-label="Как се дели {r.name}">{#each Object.entries(METHOD) as [k, l] (k)}<option value={k}>{l}</option>{/each}</select>{/if}</td>
								{#if kinds.length > 1}<td><KindPicker {kinds} bind:value={r.kinds} label="Кой плаща {r.name}" /></td>{/if}
								{#if !byLaw}<td><input class="inp w6" bind:value={r.floors} placeholder="напр. 1" aria-label="Етажи, които не плащат {r.name}" /></td>{/if}
								<td><button type="button" class="btn small" onclick={() => rules.splice(i, 1)}>Махни</button></td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
			<div><button type="button" class="btn small" onclick={() => rules.push({ name: '', method: byLaw ? 'perResident' : 'equal', kinds: LIVING_KINDS, floors: '' })}>+ Категория</button></div>
			{#if byLaw}
				<p class="muted small">ЗУЕС чл. 51 и чл. 48. Децата под 6 г. не се броят, празен имот е 1 човек. {t.law.petsHint} Законът не прави разлика по етажи.</p>
			{:else}
				<label class="field">Решение на общото събрание (по желание)<input bind:value={decision} placeholder="№ 3 от 12.01.2027" /></label>
				<p class="muted small">Друг начин на делене иска решение на общото събрание (чл. 51, ал. 9). Пример: токът на асансьора е по равно на имот, без етаж 1.</p>
			{/if}
			<h3>Имоти, които не плащат</h3>
			<p class="muted small">Освободен е например домоуправителят, ако не взема възнаграждение. Кой имот е освободен, се отбелязва после в „Имоти“.</p>
			<SharesPicker bind:value={shares} floors={anyFloors} />
		</section>

		<section class="card stack">
			<h2>5. Фонд „Ремонт“</h2>
			{#each Object.entries(FUND) as [id, label] (id)}
				<label class="check"><input type="radio" name="fund" value={id} bind:group={fundMethod} /> {label}{id === 'legalMin' ? ` (${formatEur(legalMinimum(MIN_WAGE[year]))} на месец за ${year})` : ''}</label>
			{/each}
			{#if fundMethod === 'fixed'}
				<label class="field w-200">Сума на имот на месец (€)<input inputmode="decimal" bind:value={fundAmount} placeholder="6,20" /></label>
			{:else if fundMethod === 'idealParts'}
				<label class="field w-200">Обща сума на месец (€)<input inputmode="decimal" bind:value={fundAmount} placeholder="150,00" /></label>
				<label class="check"><input type="checkbox" bind:checked={fundFloor} /> {t.law.floor(formatEur(legalMinimum(MIN_WAGE[year])))}</label>
				<p class="muted small">Идеалните части на всеки имот се въвеждат в „Имоти“.</p>
			{/if}
			<p class="muted small">{t.law.fund}</p>
			{#if fundMethod !== 'off'}
				<h3>Как се събира</h3>
				{#each Object.entries(COLLECT) as [id, label] (id)}
					<label class="check"><input type="radio" name="collect" value={id} bind:group={collect} /> {label}</label>
				{/each}
				{#if kinds.length > 1}<div class="row"><span class="muted small">Плащат го:</span><KindPicker {kinds} bind:value={fundKinds} label="Кои имоти плащат фонда" /></div>{/if}
				<label class="field w-200">Вече събрано във фонда (€)<input inputmode="decimal" bind:value={fundOpening} placeholder="0,00" /></label>
				<p class="muted small">Тази сума е част от парите в касата към началото. Освободените имоти не плащат и фонда.</p>
			{/if}
		</section>

		<section class="card stack">
			<h2>6. Пари и вноски</h2>
			<h3>У кого са парите</h3>
			<label class="check"><input type="radio" name="holders" value={false} bind:group={cashier} /> У домоуправителя</label>
			<label class="check"><input type="radio" name="holders" value={true} bind:group={cashier} /> У домоуправителя и у касиер</label>
			{#if cashier}
				<label class="check"><input type="checkbox" bind:checked={openingAtCashier} /> Парите при старта са у касиера</label>
				<p class="muted small">При всяко плащане и разход се отбелязва при кого са парите. Имената се сменят в „Настройки“.</p>
			{/if}

			<h3>Годишна вноска</h3>
			<label class="check"><input type="checkbox" bind:checked={annualOn} /> Следим годишна вноска</label>
			{#if annualOn}
				<div class="fields">
					<label class="field">Обитаван имот (€)<input inputmode="decimal" bind:value={annualOccupied} /></label>
					<label class="field">Необитаван имот (€)<input inputmode="decimal" bind:value={annualEmpty} /></label>
					<label class="field">Срок: до края на
						<select bind:value={dueMonth}>{#each MONTH_NAMES.slice(1) as m, i (i)}<option value={i + 1}>{m}</option>{/each}</select>
					</label>
				</div>
				{#if kinds.length > 1}<div class="row"><span class="muted small">Дължат я:</span><KindPicker {kinds} bind:value={annualKinds} label="Кои имоти дължат годишна вноска" /></div>{/if}
				<p class="muted small">Вноската е очаквана сума, не дълг. Всичко внесено през годината се брои към нея. След срока до имотите, които не са я внесли, се появява знак. Червено става само имот с дълг. Освободените не я дължат.</p>
			{/if}

			<h3>При продажба на имот</h3>
			<label class="check"><input type="radio" name="sale" value="keep" bind:group={onSale} /> Сметката остава към имота: новият собственик поема дълга или надплатеното</label>
			<label class="check"><input type="radio" name="sale" value="reset" bind:group={onSale} /> Сметката се нулира: дългът или надплатеното остават на бившия собственик</label>
		</section>

		{#if SERVER}<FolkSees value={sees} onset={(x) => (sees = { ...sees, ...x })} creating title="7. {t.folk.sees}" />{/if}

		{#if error}<p class="notice err">{error}</p>{/if}
		<div class="row"><button class="btn primary" disabled={saving}>Създай ({total} имота)</button></div>
	</form>
</div>

<style>
	p a {
		color: var(--primary);
	}
	.narrow {
		max-width: 1040px;
	}
	.top {
		margin-bottom: 18px;
	}
	h2 {
		margin: 0;
		font-size: 1.125rem;
	}
	h3 {
		margin: 6px 0 0;
		font-size: 0.9375rem;
	}
	.bld .tbl th,
	.bld .tbl td {
		padding-inline: 6px;
	}
	.bld {
		border: 1px solid var(--line);
		border-radius: var(--radius-md);
		padding: 14px;
	}
	.grow {
		flex: 1;
		max-width: 320px;
	}
	.w4 {
		width: 62px;
	}
	.w12 {
		width: 200px;
	}
	.w5 {
		width: 72px;
	}
	.w6 {
		width: 80px;
	}
	.w-200 {
		max-width: 260px;
	}
</style>
