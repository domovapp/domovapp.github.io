<script lang="ts">
	import { tick } from 'svelte';
	import { resolve } from '$app/paths';
	import { bankHolders, context, movementState, payOn, planExact, planImport, suggest, waiting, type Decision } from '#lib/core/bank.ts';
	import { accounts } from '#lib/core/ledger.ts';
	import { formatEur } from '#lib/core/money.ts';
	import { apply, newId, type Op } from '#lib/core/ops.ts';
	import type { Movement, Unit } from '#lib/core/types.ts';
	import { readFile } from '#lib/import/read.ts';
	import { BANK_COLS, findTable, readMovements, type BankCol, type Found } from '#lib/import/statement.ts';
	import { store } from '#lib/store/book.svelte.ts';
	import { log } from '#lib/store/log.ts';
	import { t } from '#lib/texts/index.ts';
	import { decisionItems, describeAll } from '#lib/ui/bank.ts';
	import DropZone from '#lib/ui/DropZone.svelte';
	import { dateBg, entranceName, low, unitName } from '#lib/ui/labels.ts';
	import MoveCard from '#lib/ui/MoveCard.svelte';
	import PayInfo from '#lib/ui/PayInfo.svelte';
	import { printNode } from '#lib/ui/print.ts';

	const p = t.pay;
	const book = $derived(store.book!);
	const banks = $derived(bankHolders(book));
	const x = $derived(context(book));
	const byUnit = $derived(accounts(book, x.charges));
	const wait = $derived(waiting(book).map((m) => ({ m, s: suggest(book, m, x, byUnit) })));
	const exact = $derived(wait.filter((w) => w.s.why === 'exact').length);
	const settled = $derived(book.movements.filter((m) => movementState(book, m) !== 'waiting').sort((a, b) => b.date.localeCompare(a.date)));

	let file = $state.raw<Found | null>(null);
	let cols = $state<BankCol[]>([]);
	let into = $state('');
	let err = $state('');
	let msg = $state('');
	const ready = $derived(cols.includes('date') && (cols.includes('amount') || cols.includes('in') || cols.includes('out')));
	const read = $derived(file && ready ? readMovements({ ...file, cols }, into || banks[0].id, book.settings.pay!.prefix) : null);
	const cell = (c: unknown) => (c === null || c === undefined ? '' : typeof c === 'object' ? ('date' in c ? dateBg(String(c.date)) : '') : String(c));

	async function open([f]: File[]) {
		err = msg = '';
		file = null;
		try {
			const found = findTable(readFile(f.name, new Uint8Array(await f.arrayBuffer())), $state.snapshot(book.settings.pay?.columns));
			if (!found) return (err = p.noTable);
			file = found;
			cols = [...found.cols];
			log('file', `Отворено извлечение, ${found.rows.length} реда`);
		} catch (e) {
			err = (e as Error).message;
		}
	}
	async function doImport() {
		if (!read || !file) return;
		const plan = planImport(book, read.list, x);
		const items = describeAll(book, plan.items);
		const pay = book.settings.pay!;
		// Колоните се помнят само ако човекът ги е сменил или са нови.
		if (JSON.stringify(pay.columns?.[file.key]) !== JSON.stringify(cols) && plan.items.length) items.push({ op: { t: 'settings', settings: { pay: { ...$state.snapshot(pay), columns: { ...$state.snapshot(pay.columns), [file.key]: [...cols] } } } }, text: p.logCols });
		if (items.length) {
			const bad = await store.run(items);
			if (bad) return (err = bad);
		}
		msg = p.result(plan.added, plan.exact, plan.known, plan.early);
		err = '';
		file = null;
	}

	async function confirm(m: Movement, d: Decision, newFee: boolean): Promise<string | null> {
		const first: Array<{ op: Op; text: string }> = [];
		let b = book;
		if (newFee && d.as === 'expense') {
			const c = { id: newId('c'), name: p.feeName, method: 'none' as const, group: '5' as const };
			first.push({ op: { t: 'put', c: 'categories', r: c }, text: `Категория „${c.name}“` });
			b = apply(b, first[0].op);
			d = { ...d, categoryId: c.id };
		}
		const items = decisionItems(b, $state.snapshot(m) as Movement, d);
		msg = '';
		return typeof items === 'string' ? items : store.run([...first, ...items]);
	}
	async function confirmExact() {
		err = msg = '';
		err = (await store.run(describeAll(book, planExact(book, x)))) ?? '';
	}
	async function back(m: Movement) {
		const { ignored: _, ...r } = $state.snapshot(m) as Movement;
		err = (await store.run([{ op: { t: 'put', c: 'movements', r }, text: p.logBack(dateBg(m.date), formatEur(m.amount, { sign: true })) }])) ?? '';
	}
	const doneAs = (m: Movement) => (m.ignored ? `${p.doneAs.ignored}: ${m.ignored}` : book.payments.some((v) => v.bank === m.id && !v.reversed) ? p.doneAs.payment : book.incomes.some((v) => v.bank === m.id) ? p.doneAs.income : book.expenses.some((v) => v.bank === m.id) ? p.doneAs.expense : p.doneAs.transfer);

	/** Бележките: по една за собственик, иначе по имот. */
	const groups = $derived.by(() => {
		const by = new Map<string, Unit[]>();
		for (const u of book.units) by.set(u.owner ?? u.id, [...(by.get(u.owner ?? u.id) ?? []), u]);
		return [...by.values()];
	});
	let printing = $state(false);
	let sheet = $state<HTMLElement>();
	async function printNotes() {
		printing = true;
		await tick();
		if (sheet) printNode(sheet);
		printing = false;
	}
</script>

<svelte:head><title>{p.tab} — Domovapp</title></svelte:head>

{#if !payOn(book)}
	<p class="notice">{p.off} <a href={resolve('/app/settings')}>{p.toSettings}</a></p>
{:else}
	<div class="stack">
		{#if err}<p class="notice err" role="alert">{err}</p>{:else if msg}<p class="notice" role="status">{msg}</p>{/if}

		<section class="card stack">
			<h1 class="title">{p.importTitle}</h1>
			<p class="muted small">{p.importLead}</p>
			{#if banks.length > 1}<label class="field narrow">{p.into}<select bind:value={() => into || banks[0].id, (v) => (into = v)}>{#each banks as b (b.id)}<option value={b.id}>{b.name}</option>{/each}</select></label>{/if}
			{#if !file}
				<DropZone onfiles={open} accept=".xlsx,.ods,.csv,.txt,.xls,.html" title={p.drop} hint={p.dropHint} />
			{:else}
				<p class="small">{file.known ? p.colsKnown : p.colsLead}</p>
				<div class="tbl-wrap">
					<table class="tbl">
						<thead>
							<tr>{#each cols as _, i (i)}<th><select class="inp" bind:value={cols[i]} aria-label={p.colOf(cell(file.rows[file.head][i]) || String(i + 1))}>{#each BANK_COLS as c (c)}<option value={c}>{p.cols[c]}</option>{/each}</select></th>{/each}</tr>
							<tr>{#each cols as _, i (i)}<th>{cell(file.rows[file.head][i])}</th>{/each}</tr>
						</thead>
						<tbody>{#each file.rows.slice(file.head + 1, file.head + 5) as r, n (n)}<tr>{#each cols as c, i (i)}<td class={[c === 'skip' && 'muted']}>{cell(r[i])}</td>{/each}</tr>{/each}</tbody>
					</table>
				</div>
				{#if !ready}<p class="notice warn">{p.needCols}</p>{/if}
				{#each read?.bad.slice(0, 5) ?? [] as b (b.row)}<p class="muted small">{p.badRow(b.row, p.bad[b.why])}</p>{/each}
				<div class="row">
					<button class="btn primary" disabled={!read?.list.length} onclick={doImport}>{p.doImport(read?.list.length ?? 0)}</button>
					<button class="btn" onclick={() => (file = null)}>{p.cancel}</button>
				</div>
			{/if}
		</section>

		<section class="card">
			<div class="spread"><h2>{p.waiting} ({wait.length})</h2>{#if exact}<button class="btn primary small act" onclick={confirmExact}>{p.exactAll(exact)}</button>{/if}</div>
			{#each wait as w (`${w.m.id}|${w.s.why}`)}
				<div inert={!store.canEdit}><MoveCard {book} m={w.m} s={w.s} accounts={byUnit} onconfirm={(d, fee) => confirm(w.m, d, fee)} /></div>
			{:else}
				<p class="muted">{p.none}</p>
			{/each}
		</section>

		{#if settled.length}
			<section class="card">
				<details>
					<summary><h2>{p.done} ({settled.length})</h2></summary>
					<ul>
						{#each settled as m (m.id)}
							<li class="spread">
								<span>{dateBg(m.date)}, <strong class="num">{formatEur(m.amount, { sign: true })}</strong> <span class="muted small">{[m.name, m.text].filter(Boolean).join(' — ')}</span></span>
								<span class="row"><span class="badge grey">{doneAs(m)}</span>{#if m.ignored}<button class="btn small act" onclick={() => back(m)}>{p.back}</button>{/if}</span>
							</li>
						{/each}
					</ul>
				</details>
			</section>
		{/if}

		<section class="card stack">
			<h2>{p.notes}</h2>
			<p class="muted small">{p.notesLead}</p>
			<PayInfo {book} units={groups[0] ?? []} />
			<p class="muted small">{p.qrHint}</p>
			<div><button class="btn" onclick={printNotes}>{p.print} ({groups.length})</button></div>
		</section>
	</div>
	{#if printing}
		<div hidden><div bind:this={sheet} class="notes">
			{#each groups as g (g[0].id)}
				<div class="note">
					<strong>{book.settings.name}, {g.map((u) => low(unitName(u))).join(', ')}{book.entrances.length > 1 ? `, ${entranceName(book.entrances.find((e) => e.id === g[0].entranceId))}` : ''}</strong>
					<p>{p.howTo}</p>
					<PayInfo {book} units={g} small />
					<p class="hint">{p.qrHint}</p>
				</div>
			{/each}
		</div></div>
	{/if}
{/if}

<style>
	h2 {
		display: inline;
		margin: 0;
		font-size: 1.125rem;
	}
	.narrow {
		max-width: 300px;
	}
	.tbl .inp {
		padding: 5px 6px;
		font-size: 0.8125rem;
	}
	ul {
		margin: 10px 0 0;
		padding: 0;
		list-style: none;
	}
	li {
		padding: 7px 0;
		border-top: 1px solid var(--line);
		font-size: 0.875rem;
		overflow-wrap: anywhere;
	}
	.notes {
		display: grid;
		grid-template-columns: 1fr 1fr;
	}
	.note {
		padding: 5mm;
		border: 1px dashed #999;
		font-size: 9pt;
		break-inside: avoid;
	}
	.note p {
		margin: 1.5mm 0;
	}
	.note .hint {
		font-size: 7.5pt;
	}
</style>
