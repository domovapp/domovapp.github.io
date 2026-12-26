<script lang="ts">
	import { MIN_WAGE } from '../../core/setup.ts';
	import { legalMinimum } from '../../core/ledger.ts';
	import { formatEur } from '../../core/money.ts';
	import type { Theme, Unit, UnitKind } from '../../core/types.ts';
	import { addRow, along, drop, edit, editMany, field, kindsCell, setField, toFloors, type Row } from '../../import/draft.ts';
	import { idKey, KIND_WORD, KINDS, key, METHOD_WORD, MONTHS, type Field as Name } from '../../import/importer.ts';
	import { t } from '../../texts/index.ts';
	import Facade from '../Facade.svelte';
	import FloorPlan from '../FloorPlan.svelte';
	import FolkSees from '../FolkSees.svelte';
	import KindPicker from '../KindPicker.svelte';
	import { COLLECT, FUND, METHOD, SHARE_TO } from '../labels.ts';
	import ThemePicker from '../ThemePicker.svelte';
	import { showTheme } from '../theme.ts';
	import { SERVER } from '../../store/remote.ts';
	import Cell from './Cell.svelte';
	import { context, refOf, say, unitTitle, type Field } from './fields.ts';
	import type { Review } from './state.svelte.ts';

	interface Props {
		r: Review;
		/** В създадена сграда цветът и етажите са нейните: тук са само настройките от файла. */
		settingsOnly?: boolean;
	}
	let { r, settingsOnly = false }: Props = $props();

	const v = $derived(r.view);
	const c = $derived(context(v));
	const book = $derived(v.result.book);
	const st = $derived(book?.settings);
	const theme = $derived<Theme>(r.draft.theme ?? 'aqua');
	$effect(() => {
		if (!settingsOnly) showTheme(theme);
	});
	$effect(() => () => showTheme());

	const issues = $derived(r.flags.filter((f) => f.level !== 'info' && ['Сграда', 'Входове', 'Категории'].includes(f.sheet)));
	const put = (name: Name, value: string) => r.change(setField(v, name, value));
	const cell = (label: string, type: Field['type'], name: Name): Field => ({ label, type, value: field(v, name), was: v.fields.get(name)?.was.get('Стойност'), set: (x) => setField(v, name, x) });
	const kinds = $derived((Object.keys(KIND_WORD) as UnitKind[]).filter((k) => book?.units.some((u) => u.kind === k)));
	/** Видовете от клетка; undefined — всички. */
	function kindsOf(text: string): UnitKind[] | undefined {
		const list = text.split(/[,;]/).flatMap((w) => KINDS.get(key(w)) ?? []);
		return list.length ? list : undefined;
	}

	// ── Входове и етажи ──
	const entrances = $derived(v.rows.Входове.filter((x) => !x.gone).map((row) => ({ row, id: row.id, units: book?.units.filter((u) => u.entranceId === row.id) ?? [] })));
	let moving = $state<string | null>(null);
	function floors(moved: Unit[]) {
		r.change(toFloors(v, moved));
		moving = null;
	}

	// ── Категории ──
	const cats = $derived(v.rows.Категории.filter((x) => !x.gone));
	const method = (row: Row) => (Object.keys(METHOD_WORD) as Array<keyof typeof METHOD_WORD>).find((m) => m === book?.categories.find((x) => x.id === row.id)?.method);
	/** Коя категория си избира имотите в момента. */
	let choosing = $state<string | null>(null);
	const only = $derived(new Map(book?.categories.map((x) => [x.id, new Set(x.onlyUnits)])));
	const setOnly = (row: Row, ids: Set<string>) => r.change(edit(v, row, 'Само за имоти', c.units.filter((u) => u.id && ids.has(u.id)).map((u) => refOf(c, u)).join(', ')));
	function pickUnit(row: Row, id: string, on: boolean) {
		const ids = new Set(only.get(row.id ?? ''));
		if (on) ids.add(id);
		else ids.delete(id);
		setOnly(row, ids);
	}
	function dropCategory(row: Row) {
		const n = along(v, row).length;
		if (!n || confirm(t.review.dropAlso(row.get('Категория'), n))) r.change(drop(v, [row]));
	}
	const anyFloors = $derived(cats.some((x) => x.get('Без етажи')) || v.rows.Освобождавания.some((x) => !x.gone && key(x.get('От какво')) !== key('Всичко')));

	// ── Фонд, пари, вноски ──
	const FUND_WORD = { off: 'Без фонд', fixed: 'Фиксирана сума на имот', idealParts: 'Обща сума по идеални части', legalMin: 'Законовият минимум' };
	const FLOOR_WORD = 'По идеални части, не под минимума';
	const COLLECT_WORD = { included: 'Включен във вноската', separate: 'Отделно' };
	const SHARE_WORD = { others: 'От останалите', cash: 'От касата' };
	const fund = $derived(st?.fund.method ?? 'off');
	const year = $derived((st?.startMonth ?? '').slice(0, 4) in MIN_WAGE ? st!.startMonth.slice(0, 4) : Object.keys(MIN_WAGE).sort().at(-1)!);
	const annual = $derived(!!(field(v, 'Годишна вноска, обитаван имот') || field(v, 'Годишна вноска, необитаван имот')));
	let annualOpen = $state(false);
	const id = $props.id();
	const several = $derived(new Set(c.places.map((p) => idKey(p.building))).size > 1);
</script>

{#if issues.length}
	<div class={issues.some((f) => f.level === 'error') ? 'notice err' : 'notice warn'}>
		<ul>
			{#each issues as f (f.id)}<li>{say(f.text)}{#if f.level === 'warn'} <button type="button" class="btn small" onclick={() => r.change({ ...r.draft, right: { ...r.draft.right, [f.id]: true } })}>{t.review.right}</button>{/if}</li>{/each}
		</ul>
	</div>
{/if}

<section class="card stack">
	<h2>{t.review.names}</h2>
	<div class="fields">
		<Cell field={cell('Име (както я наричате)', 'text', 'Име')} of={t.review.names} onset={(d) => r.change(d)} />
		<Cell field={cell('Адрес (по желание)', 'text', 'Адрес')} of={t.review.names} onset={(d) => r.change(d)} />
	</div>
</section>

{#if !settingsOnly}
	<section class="card stack">
		<h2>{t.review.place}</h2>
		{#each entrances as e (e.row.key)}
			<div class="row ent">
				<label class="field">{t.review.label.building}<input class="inp" value={e.row.get('Сграда')} onchange={(x) => r.change(edit(v, e.row, 'Сграда', x.currentTarget.value))} /></label>
				<label class="field">{t.review.label.entrance}<input class="inp short" value={e.row.get('Вход')} onchange={(x) => r.change(edit(v, e.row, 'Вход', x.currentTarget.value))} /></label>
				<span class="muted small">{t.review.units(e.units.length)}</span>
				{#if e.units.length && moving !== e.row.key}<button type="button" class="btn small" onclick={() => (moving = e.row.key)}>{t.look.edit}</button>{/if}
				{#if !e.units.length && entrances.length > 1}<button type="button" class="btn small" onclick={() => r.change(drop(v, [e.row]))}>{t.review.drop}</button>{/if}
			</div>
			{#if moving === e.row.key}<FloorPlan units={e.units} onsave={floors} oncancel={() => (moving = null)} />{/if}
		{/each}
		<h3>{t.look.title}</h3>
		<ThemePicker bind:value={() => theme, (x) => r.change({ ...r.draft, theme: x })} />
		{#if book && book.units.length <= 300}
			<h3>{t.look.preview}</h3>
			<Facade {book} accounts={r.accounts} plain />
		{/if}
	</section>
{/if}

<section class="card stack">
	<h2>{t.review.start}</h2>
	<div class="fields">
		<Cell field={cell('Първи месец в Domovapp', 'month', 'Първи месец')} of={t.review.start} onset={(d) => r.change(d)} />
		<Cell field={cell('Пари в касата към началото (€)', 'money', 'Пари в касата в началото')} of={t.review.start} onset={(d) => r.change(d)} />
	</div>
</section>

<section class="card stack">
	<h2>{t.review.split}</h2>
	<p class="muted small">{t.review.splitHint}</p>
	<ul class="cats">
		{#each cats as x (x.key)}
			<li>
				<div class="fields">
					<label class="field">{t.review.label.category}<input class="inp" value={x.get('Категория')} onchange={(e) => r.change(edit(v, x, 'Категория', e.currentTarget.value))} /></label>
					<label class="field">Как се дели
						<select class="inp" value={x.get('Как се дели') ? method(x) : ''} onchange={(e) => r.change(edit(v, x, 'Как се дели', METHOD_WORD[e.currentTarget.value as keyof typeof METHOD_WORD]))}>
							{#if !x.get('Как се дели')}<option value="">Изберете</option>{/if}
							{#each Object.entries(METHOD) as [k, l] (k)}<option value={k}>{l}</option>{/each}
						</select>
					</label>
					<label class="field">Етажи, които не плащат<input class="inp" placeholder="напр. 1" value={x.get('Без етажи')} onchange={(e) => r.change(edit(v, x, 'Без етажи', e.currentTarget.value))} /></label>
					<label class="field">Решение на събранието<input class="inp" placeholder="по желание" value={x.get('Решение на ОС')} onchange={(e) => r.change(edit(v, x, 'Решение на ОС', e.currentTarget.value))} /></label>
				</div>
				<div class="spread">
					{#if kinds.length > 1}<div class="row"><span class="muted small">Плащат:</span><KindPicker {kinds} bind:value={() => kindsOf(x.get('Само за вид')), (k) => r.change(edit(v, x, 'Само за вид', kindsCell(k)))} label="Кой плаща {x.get('Категория')}" /></div>{/if}
					{#if x.get('Само за имоти')}<span class="row"><span class="small">{t.review.only(x.get('Само за имоти'))}</span><button type="button" class="btn small" onclick={() => r.change(edit(v, x, 'Само за имоти', ''))}>{t.review.notOnly}</button></span>{/if}
					{#if choosing !== x.key && c.units.length <= 300}<button type="button" class="btn small" onclick={() => (choosing = x.key)}>{t.review.some}</button>{/if}
					<button type="button" class="btn small" onclick={() => dropCategory(x)}>{t.review.drop}</button>
				</div>
				{#if choosing === x.key}
					<fieldset>
						<legend class="small">{t.review.some}: {x.get('Категория')}</legend>
						<div class="row">{#each c.units as u (u.key)}{#if u.id}<label class="check small"><input type="checkbox" checked={only.get(x.id ?? '')?.has(u.id)} onchange={(e) => pickUnit(x, u.id!, e.currentTarget.checked)} /> {unitTitle(c, u)}</label>{/if}{/each}</div>
						<div><button type="button" class="btn small primary" onclick={() => (choosing = null)}>{t.review.someDone}</button></div>
					</fieldset>
				{/if}
			</li>
		{/each}
	</ul>
	<div><button type="button" class="btn small" onclick={() => r.change(addRow(v, 'Категории', { Категория: `Нова ${cats.length + 1}`, 'Как се дели': METHOD_WORD.equal }).draft)}>{t.review.add.category}</button></div>
	<h3>{t.review.free2}</h3>
	<div class="fields two">
		<label class="field">{t.review.freeExempt}<select class="inp" value={st?.shares?.exempt ?? 'others'} onchange={(e) => put('Делът на освободен имот', SHARE_WORD[e.currentTarget.value as keyof typeof SHARE_WORD])}>{#each Object.entries(SHARE_TO) as [k, l] (k)}<option value={k}>{l}</option>{/each}</select></label>
		{#if anyFloors}<label class="field">{t.review.freeFloor}<select class="inp" value={st?.shares?.excluded ?? 'others'} onchange={(e) => put('Делът на етаж, който не плаща категория', SHARE_WORD[e.currentTarget.value as keyof typeof SHARE_WORD])}>{#each Object.entries(SHARE_TO) as [k, l] (k)}<option value={k}>{l}</option>{/each}</select></label>{/if}
	</div>
</section>

<section class="card stack">
	<h2>{t.review.fund}</h2>
	{#each Object.entries(FUND) as [k, l] (k)}
		<label class="check"><input type="radio" name="{id}-fund" checked={fund === k} onchange={() => put('Фонд „Ремонт“', FUND_WORD[k as keyof typeof FUND_WORD])} /> {l}{k === 'legalMin' ? ` (${formatEur(legalMinimum(MIN_WAGE[year]))} на месец за ${year})` : ''}</label>
	{/each}
	<p class="muted small">{t.law.fund}</p>
	{#if fund !== 'off'}
		<div class="fields">
			{#if fund === 'fixed' || fund === 'idealParts'}<Cell field={cell(fund === 'fixed' ? 'На имот на месец (€)' : 'Общо на месец (€)', 'money', 'Сума за фонда на месец')} of={t.review.fund} onset={(d) => r.change(d)} />{/if}
			<Cell field={cell('Вече събрано (€)', 'money', 'Събрано във фонда в началото')} of={t.review.fund} onset={(d) => r.change(d)} />
			<label class="field">Как се събира<select class="inp" value={st?.fund.collect ?? 'included'} onchange={(e) => put('Фондът се събира', COLLECT_WORD[e.currentTarget.value as keyof typeof COLLECT_WORD])}>{#each Object.entries(COLLECT) as [k, l] (k)}<option value={k}>{l}</option>{/each}</select></label>
		</div>
		{#if fund === 'idealParts'}<label class="check"><input type="checkbox" checked={!!st?.fund.floor} onchange={(e) => put('Фонд „Ремонт“', e.currentTarget.checked ? FLOOR_WORD : FUND_WORD.idealParts)} /> {t.law.floor(formatEur(legalMinimum(MIN_WAGE[year])))}</label>{/if}
		{#if kinds.length > 1}<div class="row"><span class="muted small">Плащат го:</span><KindPicker {kinds} bind:value={() => kindsOf(field(v, 'Кои имоти плащат фонда')), (k) => put('Кои имоти плащат фонда', kindsCell(k))} label="Кои имоти плащат фонда" /></div>{/if}
	{/if}
</section>

<section class="card stack">
	<h2>{t.review.money}</h2>
	<h3>У кого са парите</h3>
	<label class="check"><input type="radio" name="{id}-who" checked={!st?.holders} onchange={() => r.change(editMany(v, [[v.fields.get('Има касиер')!, 'Стойност', 'Не'], [v.fields.get('Парите в началото са у')!, 'Стойност', '']]))} /> У домоуправителя</label>
	<label class="check"><input type="radio" name="{id}-who" checked={!!st?.holders} onchange={() => put('Има касиер', 'Да')} /> У домоуправителя и у касиер</label>
	{#if st?.holders}<label class="check"><input type="checkbox" checked={st.openingHolder === 'k'} onchange={(e) => put('Парите в началото са у', e.currentTarget.checked ? 'Касиер' : 'Домоуправител')} /> Парите при старта са у касиера</label>{/if}
	<h3>Годишна вноска</h3>
	<label class="check"><input type="checkbox" checked={annual || annualOpen} onchange={(e) => {
		annualOpen = e.currentTarget.checked;
		if (!annualOpen) r.change(editMany(v, (['Годишна вноска, обитаван имот', 'Годишна вноска, необитаван имот'] as const).map((n): [Row, string, string] => [v.fields.get(n)!, 'Стойност', ''])));
	}} /> Следим годишна вноска</label>
	{#if annual || annualOpen}
		<div class="fields">
			<Cell field={cell('Обитаван имот (€)', 'money', 'Годишна вноска, обитаван имот')} of="Годишна вноска" onset={(d) => r.change(d)} />
			<Cell field={cell('Необитаван имот (€)', 'money', 'Годишна вноска, необитаван имот')} of="Годишна вноска" onset={(d) => r.change(d)} />
			<label class="field">Срок: до края на<select class="inp" value={String(st?.annual?.dueMonth ?? 6)} onchange={(e) => put('Срок за годишната вноска', MONTHS[Number(e.currentTarget.value) - 1])}>{#each MONTHS as m, i (m)}<option value={String(i + 1)}>{m}</option>{/each}</select></label>
		</div>
		{#if kinds.length > 1}<div class="row"><span class="muted small">Дължат я:</span><KindPicker {kinds} bind:value={() => kindsOf(field(v, 'Кои имоти дължат годишна вноска')), (k) => put('Кои имоти дължат годишна вноска', kindsCell(k))} label="Кои имоти дължат годишна вноска" /></div>{/if}
	{/if}
	<h3>При продажба на имот</h3>
	<label class="check"><input type="radio" name="{id}-sale" checked={st?.onSale !== 'reset'} onchange={() => put('При продажба на имот сметката', 'Остава към имота')} /> Сметката остава към имота: новият собственик поема дълга или надплатеното</label>
	<label class="check"><input type="radio" name="{id}-sale" checked={st?.onSale === 'reset'} onchange={() => put('При продажба на имот сметката', 'Нулира се')} /> Сметката се нулира: дългът или надплатеното остават на бившия собственик</label>
</section>
{#if SERVER && !settingsOnly}<FolkSees value={r.draft.sees ?? {}} onset={(x) => r.change({ ...r.draft, sees: { ...r.draft.sees, ...x } })} creating />{/if}
{#if several && !settingsOnly}<p class="muted small">{t.review.noDrop}</p>{/if}

<style>
	h2 {
		margin: 0;
		font-size: 1.125rem;
	}
	h3 {
		margin: 6px 0 0;
		font-size: 0.9375rem;
	}
	p {
		margin: 0;
	}
	.ent {
		align-items: end;
	}
	.ent .muted,
	.ent .btn {
		margin-bottom: 8px;
	}
	.short {
		width: 90px;
	}
	fieldset {
		display: grid;
		gap: 10px;
		margin: 0;
		padding: 12px;
		border: 1px solid var(--line);
		border-radius: var(--radius-sm);
	}
	legend {
		padding: 0 6px;
		font-weight: 600;
	}
	.cats {
		display: grid;
		gap: 14px;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.cats li {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 10px;
		padding-bottom: 14px;
		border-bottom: 1px solid var(--line);
	}
	.cats .field,
	.cats .inp,
	.two .inp {
		width: 100%;
	}
	.two {
		grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
	}
	.field {
		align-content: end;
		font-size: 0.8125rem;
	}
	.field .inp {
		padding: 7px 9px;
	}
	.fields {
		align-items: end;
		grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
	}
	@media (max-width: 520px) {
		.cats .fields {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}
	.notice ul {
		margin: 0;
		padding-left: 18px;
		display: grid;
		gap: 4px;
	}
</style>
