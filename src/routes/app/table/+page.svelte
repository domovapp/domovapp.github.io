<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { summaryTable, tableYears } from '#lib/core/table.ts';
	import { todayIso } from '#lib/core/months.ts';
	import { store } from '#lib/store/book.svelte.ts';
	import { clearLog, log, logRows, logText, readLog, type LogEvent, type LogRow } from '#lib/store/log.ts';
	import { role } from '#lib/store/role.svelte.ts';
	import DataTable from '#lib/ui/DataTable.svelte';
	import FixForm from '#lib/ui/FixForm.svelte';
	import { saveText, type Grid, type Row } from '#lib/ui/grid.ts';
	import { printNode } from '#lib/ui/print.ts';
	import { isFix, recordCount, recordGrid, RECORDS, type RecordKind } from '#lib/ui/records.ts';
	import SummaryTable from '#lib/ui/SummaryTable.svelte';
	import UnitTable from '#lib/ui/UnitTable.svelte';

	type View = 'summary' | 'units' | 'records' | 'log';
	const book = $derived(store.book!);
	const s = $derived(store.sum!);
	const asked = page.url.searchParams.get('v');
	let view = $state<View>(asked === 'units' || asked === 'records' ? asked : 'summary');
	const years = $derived(tableYears(book));
	let picked = $state(0);
	const year = $derived(years.includes(picked) ? picked : years[0]);
	const summary = $derived(view === 'summary' ? summaryTable(book, year) : null);

	let kind = $state<RecordKind>('expenses');
	const unitHref = (id: string) => `${resolve('/app/unit')}?id=${id}`;
	const grid = $derived(recordGrid(book, s.charges, kind, unitHref));
	/** Най-новите отгоре. */
	const firstSort = $derived(kind === 'units' || kind === 'categories' ? { col: 0, dir: 1 as const } : { col: 0, dir: -1 as const });
	let editing = $state<string | null>(null);
	let msg = $state('');
	const mayFix = (r: Row) => isFix(kind) && !r.off && (role.admin || !r.closed);

	const LOG_KIND: Record<LogRow['kind'], string> = { data: 'Промяна', app: 'Приложение', page: 'Страница', book: 'Книга', archive: 'Архив', file: 'Файл или печат', role: 'Режим', refused: 'Отказано', error: 'Грешка' };
	let events = $state.raw<LogEvent[]>([]);
	const lines = $derived(view === 'log' && store.rec ? logRows(store.rec.entries, events) : []);
	const logGrid = $derived<Grid>({
		cols: [{ label: 'Кога', kind: 'time' }, { label: 'Вид' }, { label: 'Кой' }, { label: 'Какво' }, { label: 'Технически', long: true }],
		rows: lines.map((r, i) => ({ id: String(i), cells: [r.at, LOG_KIND[r.kind], r.by, r.text, r.details] }))
	});

	async function show(v: View) {
		msg = '';
		editing = null;
		view = v;
		if (v === 'log' && store.rec) events = await readLog(store.rec.id);
	}
	function setRole(admin: boolean) {
		if (role.admin === admin) return;
		if (!admin) log('role', 'Изход от режим „Администратор“');
		role.admin = admin;
		if (admin) log('role', 'Вход в режим „Администратор“');
		else if (view === 'log') show('records');
	}

	let sheet = $state<{ element: () => HTMLElement | undefined; csv: () => string }>();
	let table = $state<{ csv: () => string }>();
	const file = (what: string, ext: string) => `domovapp-${what}-${todayIso()}.${ext}`;
	function excel() {
		const what = view === 'summary' ? `prihodi-razhodi-${year}` : view === 'units' ? `imoti-${year}` : view === 'log' ? 'log' : kind;
		const text = view === 'summary' || view === 'units' ? sheet?.csv() : table?.csv();
		if (!text) return;
		saveText(file(what, 'csv'), text);
		log('file', `Изтеглена таблица за Excel: ${what}`);
	}
	function print() {
		const el = sheet?.element();
		if (!el) return;
		printNode(el);
	}
	async function wipe() {
		if (!store.rec || !confirm('Да се изчистят ли действията от лога на това устройство? Промените по книгата остават, защото сметките се изчисляват от тях.')) return;
		await clearLog().catch(() => undefined);
		events = await readLog(store.rec.id);
	}
	function logFile() {
		saveText(file('log', 'log'), logText(lines), 'text/plain');
		log('file', `Изтеглен лог файл, ${lines.length} реда`);
	}
</script>

<svelte:head><title>Таблица — Domovapp</title></svelte:head>

<div class="stack">
	<div class="spread">
		<h1 class="title">Таблица</h1>
		<div class="row roles" role="group" aria-label="Режим">
			<button class={['btn', 'small', !role.admin && 'on']} aria-pressed={!role.admin} onclick={() => setRole(false)}>Домоуправител</button>
			<button class={['btn', 'small', role.admin && 'on']} aria-pressed={role.admin} onclick={() => setRole(true)}>Администратор</button>
		</div>
	</div>
	{#if role.admin}
		<p class="notice warn">Режим „Администратор“: пълни права. Поправяте всеки запис, и в приключен месец, без да пишете причина. Старата и новата стойност се записват в лога сами. Режимът важи в цялото приложение, докато не излезете от него или не презаредите страницата.</p>
	{/if}
	<div class="row" role="group" aria-label="Коя таблица">
		<button class={['btn', view === 'summary' && 'primary']} onclick={() => show('summary')}>Приходи и разходи</button>
		<button class={['btn', view === 'units' && 'primary']} onclick={() => show('units')}>По имоти</button>
		<button class={['btn', view === 'records' && 'primary']} onclick={() => show('records')}>Всички записи</button>
		{#if role.admin}<button class={['btn', view === 'log' && 'primary']} onclick={() => show('log')}>Лог</button>{/if}
	</div>

	<section class="card stack">
		<div class="spread">
			<div class="row">
				{#if view === 'summary' || view === 'units'}
					<select class="inp" value={year} onchange={(e) => (picked = Number(e.currentTarget.value))} aria-label="Година">{#each years as y (y)}<option value={y}>{y} г.</option>{/each}</select>
				{:else if view === 'records'}
					<select class="inp" bind:value={kind} onchange={() => (editing = msg = '')} aria-label="Кои записи">{#each Object.entries(RECORDS) as [k, l] (k)}<option value={k as RecordKind}>{l} ({recordCount(book, s.charges, k as RecordKind)})</option>{/each}</select>
				{/if}
			</div>
			<div class="row">
				{#if view === 'summary' || view === 'units'}<button class="btn small" onclick={print}>Печат или PDF</button>{/if}
				{#if view === 'log'}<button class="btn small primary" onclick={logFile}>Изтегли лог файл</button><button class="btn small danger" onclick={wipe}>Изчисти действията</button>{/if}
				<button class="btn small" onclick={excel}>Изтегли за Excel</button>
			</div>
		</div>

		{#if view === 'summary' && summary}
			<SummaryTable bind:this={sheet} {book} t={summary} />
			<p class="muted small">Приходите са парите, влезли през месеца, а разходите са сметките за месеца, както в месечния отчет. Началото плюс приходите минус разходите дава края. Ако сметка е платена в друг месец, разликата е на отделен ред.</p>
		{:else if view === 'units'}
			<UnitTable bind:this={sheet} {book} {year} href={unitHref} />
			<p class="muted small">Отпреди − дял + платено = остава. Натиснете заглавие на колона, за да подредите.</p>
		{:else if view === 'records'}
			{#if msg}<p class="notice" role="status">{msg}</p>{/if}
			{#key kind}
				<DataTable bind:this={table} {grid} sort={firstSort} action={isFix(kind) ? fixButton : undefined} below={isFix(kind) ? fixRow : undefined} />
			{/key}
			<p class="muted small">
				{#if isFix(kind)}{role.admin ? 'Поправката важи веднага и се вижда в лога.' : 'Поправката иска причина и остава в историята. Приключен месец се отваря от „Сметки“ или се поправя от Администратора.'}
				{:else if kind === 'charges'}Дяловете се смятат от сметките и не се пишат на ръка. За друг дял поправете сметката, имота или категорията.
				{:else if kind === 'units'}Имотите се променят в <a href={resolve('/app/units')}>„Имоти“</a>, защото промяната важи от избран месец.
				{:else if kind === 'categories'}Категориите се променят в <a href={resolve('/app/expenses')}>„Сметки“</a>, защото правилото важи от избран месец.
				{:else}Приключване и отваряне на месец — в <a href={resolve('/app/expenses')}>„Сметки“</a>.{/if}
			</p>
		{:else if view === 'log'}
			<DataTable bind:this={table} grid={logGrid} sort={{ col: 0, dir: -1 }} />
			<p class="muted small">Всички промени от началото на книгата и последните 20 000 действия в приложението на това устройство: отворени страници, архиви, файлове, отказани записи и грешки. Логът не се изпраща никъде и не влиза в архива.</p>
		{/if}
	</section>
</div>

{#snippet fixButton(r: Row)}
	{#if mayFix(r)}<button class="btn small" onclick={() => { msg = ''; editing = editing === r.id ? null : r.id; }}>Поправи</button>{:else if r.closed && !r.off}<span class="muted small">приключен</span>{/if}
{/snippet}
{#snippet fixRow(r: Row)}
	{#if editing === r.id && isFix(kind)}
		<tr><td colspan={grid.cols.length + 1}><FixForm {book} {kind} id={r.id} admin={role.admin} run={(items) => store.run(items)} done={(m) => { msg = m; editing = null; }} cancel={() => (editing = null)} /></td></tr>
	{/if}
{/snippet}

<style>
	.roles {
		gap: 0;
		padding: 3px;
		border: 1px solid var(--line);
		border-radius: 999px;
		background: #fff;
	}
	.roles .btn {
		border: 0;
		background: none;
	}
	.roles .on {
		background: var(--ink);
		color: #fff;
	}
</style>
