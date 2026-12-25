<script lang="ts">
	import { tick } from 'svelte';
	import { formatEur, parseEur } from '../../core/money.ts';
	import { along, addRow, clearColumns, drop, filled, restore, rowKey, take, toFloors, type Row } from '../../import/draft.ts';
	import type { Flag } from '../../import/doubts.ts';
	import { nameKey, type SheetName } from '../../import/importer.ts';
	import { t } from '../../texts/index.ts';
	import { entranceName } from '../../core/names.ts';
	import Facade from '../Facade.svelte';
	import FloorPlan from '../FloorPlan.svelte';
	import { context, fieldsFor, newRow, rowName, say, TAB_SHEET, tabOf, type Line, type Tab } from './fields.ts';
	import RowCard from './RowCard.svelte';
	import type { Review } from './state.svelte.ts';

	let { r }: { r: Review } = $props();

	const TABS: Tab[] = ['units', 'bills', 'pays'];
	const PAGE = 100;
	const v = $derived(r.view);
	const c = $derived(context(v));
	const make = $derived(fieldsFor(c));
	const COLS = $derived({
		units: `${c.many ? 'minmax(84px, 0.5fr) ' : ''}60px 132px 52px 56px minmax(120px, 1fr) 88px 88px 100px 92px`,
		bills: '164px minmax(130px, 1fr) 96px minmax(130px, 1.2fr) 150px 92px',
		pays: '142px minmax(130px, 1fr) 96px 110px minmax(120px, 1fr) 92px'
	});

	let tab = $state<Tab>('units');
	let filter = $state<keyof typeof t.review.filters>('all');
	let query = $state('');
	let open = $state<Record<string, boolean>>({});
	let picking = $state(false);
	let picked = $state<Record<string, boolean>>({});
	let shown = $state(PAGE);
	let comparing = $state(false);
	let everything = $state<Record<string, boolean>>({});
	let entrance = $state<string | null>(null);
	/** Входът, на който се подреждат етажите (RG-132). Имотите са от файла, дори когато влизат в създадена сграда. */
	let moving = $state<string | null>(null);
	const houses = $derived((v.result.book?.entrances ?? []).map((e) => ({ id: e.id, name: [c.blocks && v.result.book!.buildings.find((b) => b.id === e.buildingId)?.name, entranceName(e)].filter(Boolean).join(', '), units: v.result.book!.units.filter((u) => u.entranceId === e.id) })).filter((e) => e.units.length));

	const byRow = $derived.by(() => {
		const m = new Map<string, Flag[]>();
		for (const f of r.flags) if (f.row && f.level !== 'info') m.set(rowKey(f.row), [...(m.get(rowKey(f.row)) ?? []), f]);
		return m;
	});
	const stateOf = (x: Row) => (x.id ? r.merged?.rows.get(x.id) : undefined);
	const line = (x: Row): Line => (x.sheet === 'Обекти' ? make.unitLine(x, x.id ? r.accounts.get(unitIn(x.id)) : undefined) : x.sheet === 'Разходи' ? make.billLine(x) : x.sheet === 'Плащания' ? make.payLine(x) : make.orphanLine(x));
	/** В създадена сграда имотът може да е с друг номер на записа: сметката му се търси по име. */
	const inBook = $derived(new Map((r.merged ? r.view.result.book?.units ?? [] : []).map((u) => [u.id, r.merged!.unitIds.get(u.id) ?? u.id])));
	const unitIn = (id: string) => inBook.get(id) ?? id;

	const all = $derived(v.rows[TAB_SHEET[tab]]);
	const orphans = $derived([...(c.people.get('') ?? []), ...(c.opening.get('') ?? []), ...(c.free.get('') ?? [])]);
	const test: Record<keyof typeof t.review.filters, (x: Row) => boolean> = {
		all: () => true,
		doubt: (x) => !x.gone && byRow.has(rowKey(x)),
		fixed: (x) => !x.gone && (x.added || x.was.size > 0),
		gone: (x) => x.gone,
		new: (x) => !x.gone && stateOf(x)?.state === 'new',
		changed: (x) => !x.gone && stateOf(x)?.state === 'changed',
		same: (x) => !x.gone && stateOf(x)?.state === 'same'
	};
	const filters = $derived((Object.keys(test) as Array<keyof typeof test>).map((id) => ({ id, n: all.filter(test[id]).length })).filter((f) => f.id === 'all' || f.id === filter || f.n));
	const words = $derived(nameKey(query).split(' ').filter(Boolean));
	const list = $derived(all.filter(test[filter]).map((x) => ({ k: rowKey(x), ...line(x) })).filter((l) => !words.length || words.every((w) => nameKey(l.find).includes(w))));
	const chosen = $derived(all.filter((x) => picked[rowKey(x)] && !x.gone));
	const live = (x: Tab) => v.rows[TAB_SHEET[x]].filter((y) => !y.gone).length;
	const waiting = (x: Tab) => new Set(r.flags.filter((f) => f.row && f.level !== 'info' && tabOf(f.sheet) === x).map((f) => rowKey(f.row!))).size;

	const errors = $derived(r.flags.filter((f) => f.level === 'error'));
	const warns = $derived(r.flags.filter((f) => f.level === 'warn'));
	const infos = $derived(r.flags.filter((f) => f.level === 'info'));
	const differ = $derived(r.merged?.differ ?? 0);

	function pickTab(x: Tab) {
		[tab, filter, query, shown, picking, picked] = [x, 'all', '', PAGE, false, {}];
	}
	/** Отваря реда, за който е бележката, и слага човека в него. */
	export async function reveal(f: { row?: Row; sheet: string }) {
		const to = f.row ? tabOf(f.row.sheet) : tabOf(f.sheet);
		if (!to) return r.go('build');
		pickTab(to);
		if (!f.row) return;
		const k = rowKey(f.row);
		shown = Math.max(PAGE, all.findIndex((x) => rowKey(x) === k) + 1);
		open[k] = true;
		await tick();
		const el = document.getElementById(`r-${f.row.sheet}-${f.row.key}`);
		el?.scrollIntoView({ block: 'center' });
		el?.querySelector<HTMLElement>('.main input, .main select')?.focus({ preventScroll: true });
	}
	const place = (f: Flag) => (f.row ? rowName(c, f.row) : f.sheet && tabOf(f.sheet) ? t.review.tabs[tabOf(f.sheet)!] : '');
	const origin = (x: Row) => (x.added ? t.review.added : (r.source ? (r.source.origins[`${x.sheet}|${x.n}`] ?? '') : t.review.row(x.sheet, x.n)));

	function remove(rows: Row[], what: string) {
		const more = rows.flatMap((x) => along(v, x)).length;
		if (more && !confirm(t.review.dropAlso(what, more))) return;
		r.change(drop(v, rows));
		picked = {};
	}
	function add() {
		const { draft, key } = addRow(v, TAB_SHEET[tab], newRow(c, tab, r.today));
		r.change(draft);
		filter = 'all';
		query = '';
		void reveal({ row: v.rows[TAB_SHEET[tab]].find((x) => x.key === key)!, sheet: TAB_SHEET[tab] });
	}
	function addEntrance(e: SubmitEvent) {
		e.preventDefault();
		const name = entrance?.trim();
		if (!name) return;
		r.change(addRow(v, 'Входове', { Сграда: c.places.at(-1)?.building ?? '', Вход: name }).draft);
		entrance = null;
	}
	const free = (x: Row) => r.change(make.newFree(x));

	/** Какво може да се махне наведнъж. */
	const tidy = $derived.by(() => {
		const clear = (label: string, sheet: SheetName, cols: string[]) => ({ label, n: filled(v, sheet, cols), run: () => r.change(clearColumns(v, sheet, cols)) });
		const L = t.review.clear;
		if (tab === 'units') {
			const others = v.rows.Обекти.filter((x) => !x.gone).flatMap((x) => {
				const people = c.people.get(rowKey(x)) ?? [];
				const first = people.find((p) => p.get('Основен контакт') === 'Да') ?? people[0];
				return people.filter((p) => p !== first);
			});
			return [clear(L.phones, 'Хора', ['Телефон', 'Имейл']), clear(L.names, 'Хора', ['Име']), { label: L.people, n: others.length, run: () => r.change(drop(v, others)) }, clear(L.areas, 'Обекти', ['Площ (м²)']), clear(L.kids, 'Обекти', ['Деца под 6 г.', 'Животни'])].filter((x) => x.n);
		}
		if (tab === 'pays') return [clear(L.payNotes, 'Плащания', ['Бележка'])].filter((x) => x.n);
		const cats = v.rows.Категории.filter((x) => !x.gone).map((x) => ({ x, n: along(v, x).filter((y) => y.sheet === 'Разходи').length })).filter((y) => y.n);
		return [clear(L.billNotes, 'Разходи', ['Бележка']), clear(L.docs, 'Разходи', ['Документ №', 'За период'])].filter((x) => x.n).concat(cats.map(({ x, n }) => ({ label: t.review.category(x.get('Категория')), n, run: () => remove([x], x.get('Категория')) })));
	});

	const S = t.review.sum;
	const sums = $derived((r.sums ? ([['units', String(r.sums.units), r.sums.units * 100], ['bills', formatEur(r.sums.bills), r.sums.bills], ['pays', formatEur(r.sums.pays), r.sums.pays], ['cash', formatEur(r.sums.cash), r.sums.cash], ['owes', formatEur(r.sums.owes), r.sums.owes], ['ahead', formatEur(r.sums.ahead), r.sums.ahead]] as Array<[keyof typeof S, string, number]>) : []).map(([k, text, n]) => ({ k, text, n, gap: off(k, n) })));
	/** Разликата с числото, което човекът е написал; null, ако не е число. */
	function off(k: string, ours: number): number | null {
		const s = r.draft.own[k]?.trim();
		if (!s) return null;
		try {
			return ours - parseEur(s.replace('−', '-'));
		} catch {
			return null;
		}
	}
	const own = (k: string, value: string) => r.change({ ...r.draft, own: { ...r.draft.own, [k]: value.trim() } });
	$effect(() => {
		if (Object.values(r.draft.own).some(Boolean)) comparing = true;
	});
	const marks = $derived(TABS.filter((x) => r.draft.checked[x]).length);
	const check = (x: Tab, on: boolean) => {
		const { [x]: _, ...rest } = r.draft.checked;
		r.change({ ...r.draft, checked: on ? { ...rest, [x]: true } : rest });
	};
	const right = (f: Flag) => r.change({ ...r.draft, right: { ...r.draft.right, [f.id]: true } });
</script>

<section class="card stack">
	<div class="spread">
		<h2>{t.review.sums}</h2>
		<button type="button" class="btn small" aria-pressed={comparing} onclick={() => (comparing = !comparing)}>{t.review.compare}</button>
	</div>
	{#if comparing}<p class="muted small">{t.review.compareHint}</p>{/if}
	<dl>
		{#each sums as { k, text, n, gap } (k)}
			<div>
				<dt>{S[k]}{#if k === 'bills' || k === 'pays'}{` (${live(k)})`}{/if}</dt>
				<dd class={[(k === 'cash' && n < 0) && 'due']}>{text}</dd>
				{#if comparing}
					<input class="inp" inputmode="decimal" autocomplete="off" value={r.draft.own[k] ?? ''} aria-label={t.review.mine(S[k])} onchange={(e) => own(k, e.currentTarget.value)} />
					{#if gap !== null}<span class={['small', gap ? 'due' : 'ok']}>{gap ? t.review.off(k === 'units' ? String(gap / 100) : formatEur(gap, { sign: true })) : t.review.same}</span>{/if}
				{/if}
			</div>
		{/each}
	</dl>
	{#if errors.length}<p class="muted small">{t.review.partial}</p>{/if}
</section>

<section class="card stack" aria-live="polite">
	{#if !errors.length && !warns.length}<p class="ok"><strong>{t.review.clean}</strong></p>{/if}
	{#each [{ id: 'errors', title: t.review.errors, css: 'notice err', items: errors }, { id: 'warns', title: t.review.doubts, css: 'notice warn', items: warns }] as g (g.id)}
		{#if g.items.length}
			<div class={g.css}>
				<strong>{g.title} ({g.items.length})</strong>
				<ul>
					{#each everything[g.id] ? g.items : g.items.slice(0, 6) as f (f.id)}
						<li>
							<span>{#if place(f)}<b>{place(f)}:</b>{' '}{/if}{say(f.text)}</span>
							<span class="row">
								{#if f.row || tabOf(f.sheet) || ['Сграда', 'Входове', 'Категории'].includes(f.sheet)}<button type="button" class="btn small" onclick={() => reveal(f)}>{t.review.show}</button>{/if}
								{#if f.row && tabOf(f.sheet)}<button type="button" class="btn small" aria-label="{t.review.dropRow}: {place(f)}" onclick={() => remove([f.row!], place(f))}>{t.review.drop}</button>{/if}
								{#if f.level === 'warn'}<button type="button" class="btn small" onclick={() => right(f)}>{t.review.right}</button>{/if}
							</span>
						</li>
					{/each}
				</ul>
				{#if g.items.length > 6 && !everything[g.id]}<button type="button" class="btn small" onclick={() => (everything[g.id] = true)}>{t.review.all(g.items.length)}</button>{/if}
			</div>
		{/if}
	{/each}
	{#if differ}
		<div class="notice spread"><span>{t.review.takeAll(differ)}</span><button type="button" class="btn small" onclick={() => r.change(take(v, Object.values(v.rows).flat().filter((x) => stateOf(x)?.state === 'same' && stateOf(x)!.changes.length)))}>{t.review.takeButton}</button></div>
	{/if}
	{#if infos.length}
		<details><summary class="small">{t.review.infos} ({infos.length})</summary><ul class="small">{#each infos as f (f.id)}<li>{say(f.text)}</li>{/each}</ul></details>
	{/if}
</section>

<section class="card stack">
	<div class="tabs" role="tablist">
		{#each TABS as x (x)}
			<button type="button" role="tab" aria-selected={tab === x} class={[tab === x && 'on']} onclick={() => pickTab(x)}>
				<span>{t.review.tabs[x]} <span class="muted">{live(x)}</span></span>
				{#if waiting(x)}<span class="n" aria-label="{t.review.filters.doubt}: {waiting(x)}">{waiting(x)}</span>{:else if r.draft.checked[x]}<span class="ok" aria-hidden="true">✓</span>{/if}
			</button>
		{/each}
	</div>

	{#if tab === 'units' && r.book?.units.length && r.book.units.length <= 300}
		<Facade book={r.book} accounts={r.accounts} onselect={(id) => {
			const row = v.byId.get(id) ?? v.byId.get([...inBook].find(([, y]) => y === id)?.[0] ?? '');
			if (row) void reveal({ row, sheet: row.sheet });
		}} />
	{/if}
	{#if tab === 'units' && houses.length}
		<div class="row">
			{#each houses as e (e.id)}<button type="button" class="btn small" aria-expanded={moving === e.id} onclick={() => (moving = moving === e.id ? null : e.id)}>{t.review.floorsOf(e.name, houses.length > 1)}</button>{/each}
			<span class="muted small">{t.review.floorsHint}</span>
		</div>
		{#each houses as e (e.id)}{#if moving === e.id}<FloorPlan units={e.units} onsave={(moved) => { r.change(toFloors(v, moved)); moving = null; }} oncancel={() => (moving = null)} />{/if}{/each}
	{/if}

	<div class="row">
		<input class="inp search" type="search" placeholder={t.review.search} aria-label="{t.review.search}: {t.review.tabs[tab]}" bind:value={query} />
		{#each filters as f (f.id)}
			<button type="button" class={['btn small', filter === f.id && 'primary']} aria-pressed={filter === f.id} onclick={() => ((filter = f.id), (shown = PAGE))}>{t.review.filters[f.id]} {f.n}</button>
		{/each}
	</div>
	<div class="row">
		<button type="button" class="btn small" onclick={add}>{t.review.add[tab]}</button>
		{#if tab === 'units'}
			{#if entrance === null}<button type="button" class="btn small" onclick={() => (entrance = '')}>{t.review.add.entrance}</button>
			{:else}<form class="row" onsubmit={addEntrance}><input class="inp short" bind:value={entrance} placeholder="Б" aria-label={t.review.entranceName} /><button class="btn small primary">{t.review.add.entrance}</button></form>{/if}
		{/if}
		{#if all.length > 1}<button type="button" class="btn small" onclick={() => ((picking = !picking), (picked = {}))}>{picking ? t.review.pickEnd : t.review.pick}</button>{/if}
		{#if picking}
			<button type="button" class="btn small" onclick={() => (picked = Object.fromEntries(list.filter((l) => !l.row.gone).map((l) => [l.k, true])))}>{t.review.pickAll}</button>
			<button type="button" class="btn small danger" disabled={!chosen.length} onclick={() => remove(chosen, t.review.dropPicked(chosen.length))}>{t.review.dropPicked(chosen.length)}</button>
		{/if}
	</div>
	{#if tidy.length}
		<details class="tidy">
			<summary>{t.review.tidy}</summary>
			<p class="muted small">{t.review.tidyHint}</p>
			<div class="row">{#each tidy as x (x.label)}<button type="button" class="btn small" onclick={x.run}>{x.label} ({x.n})</button>{/each}</div>
		</details>
	{/if}

	{#if tab === 'units' && orphans.length}
		<div>
			<h3>{t.review.orphans}</h3>
			<ul class="rows">
				{#each orphans as x (rowKey(x))}
					<RowCard line={line(x)} cols="minmax(160px, 260px) 92px" open={open[rowKey(x)] ?? true} flags={byRow.get(rowKey(x)) ?? []} origin={`${line(x).title}: ${line(x).sub}. ${origin(x)}`} picking={false} picked={false} ontoggle={() => (open[rowKey(x)] = !(open[rowKey(x)] ?? true))} onpick={() => {}} onset={(d) => r.change(d)} ondrop={(y) => remove([y], line(y).title)} onback={() => {}} onright={right} ontake={() => {}} />
				{/each}
			</ul>
		</div>
	{/if}

	{#if list.length}
		<div class="heads small muted" style:--cols={COLS[tab]} aria-hidden="true">{#each list[0].main as f (f.label)}<span class={f.type}>{f.label}</span>{/each}{#if tab === 'units'}<span class="money">{t.review.label.end}</span>{/if}</div>
		<ul class="rows">
			{#each list.slice(0, shown) as { k, ...l } (k)}
				<RowCard
					line={l}
					cols={COLS[tab]}
					end={tab === 'units'}
					open={!!open[k]}
					flags={byRow.get(k) ?? []}
					state={stateOf(l.row)}
					origin={origin(l.row)}
					{picking}
					picked={!!picked[k]}
					ontoggle={() => (open[k] = !open[k])}
					onpick={() => (picked[k] = !picked[k])}
					onset={(d) => r.change(d)}
					ondrop={(x) => remove([x], x === l.row ? l.title : t.review.drop)}
					onback={() => r.change(restore(v, l.row))}
					onright={right}
					onfree={tab === 'units' ? () => free(l.row) : undefined}
					ontake={() => r.change(take(v, [l.row]))}
				/>
			{/each}
		</ul>
		{#if list.length > shown}<div><button type="button" class="btn" onclick={() => (shown += PAGE)}>{t.review.all(list.length)}</button></div>{/if}
	{:else}<p class="muted">{all.length ? t.review.none : t.review.empty[tab]}</p>{/if}

	<label class="check done"><input type="checkbox" checked={!!r.draft.checked[tab]} onchange={(e) => check(tab, e.currentTarget.checked)} /> <strong>{t.review.checked[tab]}</strong> <span class="muted small">{t.review.progress(marks)}</span></label>
</section>

<style>
	h2 {
		margin: 0;
		font-size: 1.125rem;
	}
	h3 {
		margin: 0 0 8px;
		font-size: 0.9375rem;
	}
	p {
		margin: 0;
	}
	dl {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(104px, 1fr));
		gap: 12px;
		margin: 0;
	}
	dl > div {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		align-content: start;
		gap: 4px;
	}
	dt {
		font-size: 0.8125rem;
		color: var(--muted);
	}
	dd {
		margin: 0;
		font-size: 1.1875rem;
		font-weight: 600;
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}
	ul {
		margin: 6px 0;
		padding-left: 18px;
		display: grid;
		gap: 6px;
	}
	.notice ul {
		padding: 0;
		list-style: none;
	}
	.notice li {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 4px 12px;
	}
	.notice li > span:first-child {
		flex: 1 1 240px;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.tabs {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 4px;
		padding: 4px;
		border-radius: var(--radius-md);
		background: var(--off);
	}
	.tabs button {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: center;
		gap: 2px 8px;
		padding: 9px 4px;
		border: 0;
		border-radius: var(--radius-sm);
		background: none;
		font: inherit;
		font-size: 0.9375rem;
		color: var(--ink);
		cursor: pointer;
	}
	.tabs .on {
		background: #fff;
		font-weight: 600;
	}
	.n {
		min-width: 20px;
		padding: 1px 6px;
		border-radius: 999px;
		background: var(--accent);
		color: #13212b;
		font-size: 0.75rem;
		font-weight: 600;
		text-align: center;
	}
	.search {
		flex: 1 1 160px;
		max-width: 260px;
	}
	.short {
		width: 90px;
	}
	.tidy {
		padding: 12px 14px;
		border: 1px solid var(--line);
		border-radius: var(--radius-md);
	}
	.tidy p {
		margin: 8px 0;
	}
	summary {
		cursor: pointer;
	}
	.rows {
		margin: 0;
		padding: 0;
		gap: 0;
		list-style: none;
		border: 1px solid var(--line);
		border-radius: var(--radius-md);
		overflow: hidden;
	}
	.rows :global(> li:first-child) {
		border-top: 0;
	}
	.heads {
		display: grid;
		grid-template-columns: var(--cols);
		align-items: end;
		gap: 8px;
		margin-bottom: -10px;
		padding: 0 13px;
	}
	.heads .money,
	.heads .int {
		text-align: right;
	}
	.done {
		flex-wrap: wrap;
	}
	@media (max-width: 480px) {
		.tabs button {
			padding: 8px 0;
			font-size: 0.8125rem;
		}
	}
	@media (max-width: 859px) {
		.heads {
			display: none;
		}
	}
</style>
