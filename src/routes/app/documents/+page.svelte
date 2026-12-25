<script lang="ts">
	import { onMount } from 'svelte';
	import { extOf, fileKey, usedFiles } from '#lib/core/files.ts';
	import { DOC_KINDS, newId, sharedKinds, type Op } from '#lib/core/ops.ts';
	import type { Doc, DocKind } from '#lib/core/types.ts';
	import { readBackup } from '#lib/store/backup.ts';
	import { store } from '#lib/store/book.svelte.ts';
	import { addFile, fileKeys, restoreFiles } from '#lib/store/files.ts';
	import { SERVER } from '#lib/store/remote.ts';
	import { t } from '#lib/texts/index.ts';
	import FileLinks from '#lib/ui/FileLinks.svelte';
	import FilePicker from '#lib/ui/FilePicker.svelte';
	import { dateBg, todayIso } from '#lib/ui/labels.ts';

	const d = t.docs;
	const book = $derived(store.book!);
	const id = $derived(store.rec!.id);
	const canEdit = $derived(store.rec?.role !== 'auditor');
	const today = todayIso();
	let err = $state('');
	let msg = $state('');
	let busy = $state(false);

	// Списък
	let kind = $state<DocKind | ''>('');
	let find = $state('');
	const have = $derived(DOC_KINDS.filter((k) => book.docs.some((x) => x.kind === k)));
	const list = $derived(
		[...book.docs]
			.sort((a, b) => b.date.localeCompare(a.date))
			.filter((x) => (!kind || x.kind === kind) && (!find.trim() || `${x.title} ${x.note ?? ''}`.toLowerCase().includes(find.trim().toLowerCase())))
	);
	const rulingNo = (x: Doc) => book.rulings.find((r) => r.id === x.ruling)?.no;

	// Форма: нов документ или промяна
	let editing = $state.raw<Doc | null>(null);
	let open = $state(false);
	let f = $state({ kind: 'protocol' as DocKind, title: '', date: today, until: '', note: '', ruling: '', shared: false });
	let kept = $state.raw<Doc['files']>([]);
	let files = $state.raw<File[]>([]);
	/** Кои видове съседите виждат по начало (RG-133). */
	const forAll = (k: DocKind) => SERVER && sharedKinds(book.settings).includes(k);
	/** Скрити документи от видовете, които вече са за всички: показват се само след преглед. */
	const hidden = $derived(book.docs.filter((x) => !x.shared && forAll(x.kind)));
	async function setKind(k: DocKind, on: boolean) {
		const next = DOC_KINDS.filter((x) => (x === k ? on : forAll(x)));
		await run({ t: 'settings', settings: { docKinds: next } }, d.forAllLog(next.map((x) => d.kinds[x].toLowerCase()).join(', ')));
	}
	async function showOld() {
		if (!confirm(d.forAllAsk(hidden.length))) return;
		err = (await store.run(hidden.map((x) => ({ op: { t: 'put', c: 'docs', r: { ...($state.snapshot(x) as Doc), shared: true } } as Op, text: d.log.share(x.title, true) })))) ?? '';
	}
	function start(x: Doc | null) {
		err = msg = '';
		editing = x;
		f = x ? { kind: x.kind, title: x.title, date: x.date, until: x.until ?? '', note: x.note ?? '', ruling: x.ruling ?? '', shared: !!x.shared } : { kind: 'protocol', title: '', date: today, until: '', note: '', ruling: '', shared: forAll('protocol') };
		kept = x?.files ?? [];
		files = [];
		open = true;
		if (x) scrollTo({ top: 0, behavior: 'smooth' });
	}
	const run = async (op: Op, text: string) => !(err = (await store.run([{ op, text }])) ?? '');
	async function save(e: SubmitEvent) {
		e.preventDefault();
		if (busy) return;
		err = '';
		if (!kept.length && !files.length && !f.note.trim()) return void (err = d.needFile);
		busy = true;
		try {
			const added: Doc['files'] = [];
			for (const x of files) added.push(await addFile(id, x));
			const all = [...new Map([...kept, ...added].map((x) => [fileKey(x), x])).values()];
			const r: Doc = { id: editing?.id ?? newId('d'), date: f.date, kind: f.kind, title: f.title.trim(), note: f.note.trim() || undefined, files: all, until: f.until || undefined, ruling: f.ruling || undefined, expense: editing?.expense, shared: f.shared || undefined };
			if (await run({ t: 'put', c: 'docs', r }, editing ? d.log.edit(r.title) : d.log.add(d.kinds[r.kind], r.title))) open = false;
		} catch (x) {
			err = (x as Error).message;
		}
		busy = false;
	}
	const share = (x: Doc) => run({ t: 'put', c: 'docs', r: { ...x, shared: !x.shared || undefined } }, d.log.share(x.title, !x.shared));
	const remove = (x: Doc) => confirm(d.removeAsk(x.title)) && run({ t: 'del', c: 'docs', id: x.id }, d.log.gone(x.title));

	// Липсващи файлове: архив само с .json или друг браузър (RG-85)
	let lost = $state.raw<Set<string>>(new Set());
	/** Расте, когато са върнати файлове: списъкът ги търси пак. */
	let round = $state(0);
	async function check() {
		const used = usedFiles(book);
		if (!used.size) return void (lost = new Set());
		const here = await fileKeys(id).catch(() => null);
		if (here) lost = new Set([...used.keys()].filter((k) => !here.has(k)));
	}
	onMount(() => void check());
	async function bring(e: Event & { currentTarget: HTMLInputElement }) {
		const picked = [...(e.currentTarget.files ?? [])];
		e.currentTarget.value = '';
		err = msg = '';
		busy = true;
		try {
			const list: Array<{ ext: string; blob: Blob }> = [];
			for (const x of picked) {
				if (extOf(x.name) === 'zip') list.push(...(await readBackup(x)).files);
				else list.push({ ext: extOf(x.name), blob: x });
			}
			msg = t.files.restored(await restoreFiles(id, list, lost));
			await check();
			round++;
		} catch (x) {
			err = (x as Error).message;
		}
		busy = false;
	}
</script>

<svelte:head><title>{d.tab} — Domovapp</title></svelte:head>

<div class="stack">
	<div class="spread">
		<h1 class="title">{d.title}</h1>
		{#if canEdit && !open}<button class="btn primary" onclick={() => start(null)}>{d.add}</button>{/if}
	</div>
	<p class="muted">{d.lead}</p>
	{#if err}<p class="notice err" role="alert">{err}</p>{:else if msg}<p class="notice" role="status">{msg}</p>{/if}
	{#if lost.size && canEdit}
		<div class="notice warn stack"><span><strong>{t.files.lost(lost.size)}</strong> {t.files.lostHow}</span><div><label class="btn small">{t.files.restore}<input type="file" multiple accept="image/*,.zip,.pdf,.docx,.xlsx,.odt,.ods,.doc,.xls,.txt" onchange={bring} hidden /></label></div></div>
	{/if}

	{#if open}
		<form class="card stack" onsubmit={save}>
			<div class="fields">
				<label class="field">{d.kind}<select bind:value={f.kind} onchange={() => !editing && (f.shared = forAll(f.kind))}>{#each DOC_KINDS as k (k)}<option value={k}>{d.kinds[k]}</option>{/each}</select></label>
				<label class="field">{d.name}<input bind:value={f.title} maxlength="200" placeholder={d.nameHint} required /></label>
				<label class="field">{d.date}<input type="date" bind:value={f.date} max={today} required /></label>
				{#if f.kind === 'contract' || f.kind === 'insurance' || f.until}<label class="field">{d.until}<input type="date" bind:value={f.until} min={f.date} /></label>{/if}
				{#if book.rulings.length}<label class="field">{d.ruling}<select bind:value={f.ruling}><option value="">{d.none}</option>{#each [...book.rulings].sort((a, b) => b.no - a.no) as r (r.id)}<option value={r.id}>№ {r.no}, {r.title}</option>{/each}</select></label>{/if}
			</div>
			<p class="muted small">{d.names}</p>
			{#if kept.length}
				<div class="row">{#each kept as x (fileKey(x))}<span class="row"><FileLinks book={id} files={[x]} title={f.title} /><button type="button" class="btn small" onclick={() => (kept = kept.filter((y) => y !== x))}>{t.files.remove}</button></span>{/each}</div>
			{/if}
			<FilePicker bind:files max={10 - kept.length} />
			<p class="muted small">{t.files.hint}</p>
			<label class="field">{d.note}<textarea rows="2" bind:value={f.note} maxlength="1000"></textarea></label>
			{#if SERVER}<label class="check"><input type="checkbox" bind:checked={f.shared} /> {d.shared}</label>{#if f.shared && f.kind !== 'rules'}<p class="notice warn">{d.sharedHint}</p>{/if}{/if}
			<div class="row"><button class="btn primary" disabled={busy}>{busy ? t.files.saving : d.save}</button><button type="button" class="btn" onclick={() => (open = false)}>{t.user.cancel}</button></div>
		</form>
	{/if}

	{#if SERVER && canEdit && !open}
		<details class="card">
			<summary>{d.forAll}</summary>
			<div class="stack in">
				<p class="small">{d.forAllLead}</p>
				<div class="row kinds">{#each DOC_KINDS as k (k)}<label class="check"><input type="checkbox" checked={forAll(k)} onchange={async (e) => { const box = e.currentTarget; await setKind(k, box.checked); box.checked = forAll(k); }} /> {d.kinds[k]}</label>{/each}</div>
				<p class="notice warn">{d.forAllCare}</p>
				{#if hidden.length}<div class="notice spread"><span>{d.forAllOld(hidden.length)}</span><button class="btn small" onclick={showOld}>{d.forAllShow}</button></div>{/if}
			</div>
		</details>
	{/if}
	{#if book.docs.length > 5}
		<div class="row">
			<input class="inp" type="search" bind:value={find} placeholder={d.find} aria-label={d.find} />
			{#if have.length > 1}<select class="inp" bind:value={kind} aria-label={d.kind}><option value="">{d.all}</option>{#each have as k (k)}<option value={k}>{d.kinds[k]}</option>{/each}</select>{/if}
		</div>
	{/if}
	{#each list as x (x.id)}
		<article class="card stack">
			<div class="spread top">
				<div><h2>{x.title}</h2><p class="muted small">{d.kinds[x.kind]}, {dateBg(x.date)}{x.until ? `, ${x.until < today ? d.over(dateBg(x.until)) : d.valid(dateBg(x.until))}` : ''}{rulingNo(x) ? `, ${d.toRuling(rulingNo(x)!)}` : ''}{x.expense && book.expenses.some((e) => e.id === x.expense) ? `, ${d.toExpense}` : ''}</p></div>
				{#if x.shared}<span class="badge">{d.shared}</span>{/if}
			</div>
			{#key round}<FileLinks book={id} files={x.files} title={x.title} />{/key}
			{#if x.note}<p class="small txt">{x.note}</p>{/if}
			{#if canEdit}<div class="row"><button class="btn small" onclick={() => start(x)}>{d.edit}</button>{#if SERVER}<button class="btn small" onclick={() => share(x)}>{x.shared ? t.issues.hide : t.issues.show}</button>{/if}<button class="btn small" onclick={() => remove(x)}>{d.remove}</button></div>{/if}
		</article>
	{:else}<p class="muted">{book.docs.length ? d.nothing : d.empty}</p>{/each}
</div>

<style>
	h2 {
		margin: 0;
		font-size: 1.0625rem;
		overflow-wrap: anywhere;
	}
	p {
		margin: 0;
	}
	.top {
		align-items: flex-start;
	}
	summary {
		font-weight: 600;
		cursor: pointer;
	}
	.in {
		margin-top: 12px;
	}
	.kinds {
		gap: 10px 20px;
	}
	.txt {
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
</style>
