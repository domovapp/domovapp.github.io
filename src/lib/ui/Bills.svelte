<script lang="ts">
	import { waitingFor } from '../store/waiting.svelte.ts';
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { formatEur, parseEur } from '../core/money.ts';
	import { monthLabel, monthOf } from '../core/months.ts';
	import { holdersOf, isClosed, sharedKinds, type Op } from '../core/ops.ts';
	import { showIban } from '../core/paycode.ts';
	import { firstOpenMonth } from '../core/timeline.ts';
	import type { Book, Expense, FileRef, Scope } from '../core/types.ts';
	import { store } from '../store/book.svelte.ts';
	import { api } from '../store/remote.ts';
	import { t } from '../texts/index.ts';
	import FileLinks from './FileLinks.svelte';
	import { dateBg, todayIso } from './labels.ts';

	/** Сметки от доставчици по пощата (RG-139): предложените се проверяват тук, нищо не влиза само. */
	interface Sender {
		id: number;
		email: string;
		has: string;
		category: string;
		scope: Scope;
		last: string | null;
		skipped: number;
	}
	interface Bill {
		id: number;
		key: string;
		at: string;
		category?: string;
		scope?: Scope;
		from: string;
		name: string;
		subject: string;
		files: FileRef[];
		amount?: number;
		sure?: boolean;
		doc?: string;
		iban?: string;
		was?: string;
		same?: string;
		proven: boolean | null;
		big?: true;
	}
	interface View {
		ready: boolean;
		admin: boolean;
		box?: { user: string; host: string; port: number; at?: string; error?: string };
		senders: Sender[];
		list: Bill[];
	}
	let { book, id, canEdit, scopes, onmonth }: { book: Book; id: string; canEdit: boolean; scopes: Array<{ key: string; label: string; scope: Scope }>; onmonth: (m: string) => void } = $props();
	const b = t.bills;
	const at = $derived(`books/${encodeURIComponent(id)}`);
	const GMAIL = 'imap.gmail.com';
	const expenseId = (x: Bill) => `xm-${x.key}`;
	const catName = (c?: string) => book.categories.find((x) => x.id === c)?.name;
	const keyOf = (s?: Scope) => scopes.find((x) => JSON.stringify(x.scope) === JSON.stringify(s))?.key ?? 'all';
	const scopeOf = (k: string) => scopes.find((x) => x.key === k)!.scope;
	const holders = $derived(holdersOf(book.settings));

	let v = $state.raw<View | null>(null);
	$effect(() => void (v && (waitingFor.bills = v.list.length)));
	/** Докато няма какво да се проверява, картата стои най-долу и не пречи на месеца. */
	let low = $state(true);
	const find = () => requestAnimationFrame(() => document.getElementById('poshta')?.scrollIntoView({ block: 'start' }));
	let err = $state('');
	let msg = $state('');
	let busy = $state('');
	/** Попълненото за всяка сметка, докато не се запише. */
	interface Draft {
		category: string;
		amount: string;
		month: string;
		doc: string;
		scope: string;
		paid: boolean;
		paidOn: string;
		holder: string;
		shared: boolean;
	}
	let drafts = $state<Record<string, Draft>>({});
	function show(next: View) {
		for (const x of next.list) {
			if (drafts[x.key]) continue;
			const m = monthOf(x.at.slice(0, 10));
			drafts[x.key] = { category: catName(x.category) ? x.category! : '', amount: x.amount ? (x.amount / 100).toFixed(2).replace('.', ',') : '', month: m < book.settings.startMonth || isClosed(book, m) ? firstOpenMonth(book) : m, doc: x.doc ?? '', scope: keyOf(x.scope), paid: false, paidOn: todayIso(), holder: holders[0].id, shared: x.files.length > 0 && sharedKinds(book.settings).includes('invoice') };
		}
		if (low && next.list.length) {
			low = false;
			if (v) find();
		}
		v = next;
	}
	const call = (path: string, body?: unknown) => api<View>(body === undefined ? 'GET' : 'POST', `${at}/${path}`, body);
	onMount(async () => {
		try {
			let next = await call('bills');
			// Записана е, но връзката е прекъснала, преди писмото да се отбележи.
			if (canEdit) for (const x of next.list) if (book.expenses.some((e) => e.id === expenseId(x))) next = await call('bill', { id: x.id, ok: true });
			show(next);
			if (location.hash === '#poshta') find();
		} catch (e) {
			err = (e as Error).message;
		}
	});
	async function run(what: string, f: () => Promise<View | null | undefined>) {
		if (busy) return;
		busy = what;
		err = msg = '';
		try {
			const next = await f();
			if (next) show(next);
		} catch (e) {
			err = (e as Error).message;
		}
		busy = '';
	}

	const record = (e: SubmitEvent, x: Bill) => {
		e.preventDefault();
		const d = $state.snapshot(drafts[x.key]);
		return run(x.key, async () => {
			const amount = parseEur(d.amount);
			const what = catName(d.category) ?? '';
			const month = monthLabel(d.month);
			const holder = holders.length > 1 && d.paid ? d.holder : undefined;
			const r: Expense = { id: expenseId(x), month: d.month, categoryId: d.category, amount, scope: scopeOf(d.scope), doc: d.doc.trim() || undefined, ...(d.paid ? { paidOn: d.paidOn } : { unpaid: true }), paid: { from: 'cash', holder } };
			const items: Array<{ op: Op; text: string }> = [{ op: { t: 'put', c: 'expenses', r }, text: b.log(month, what, formatEur(amount), d.paid) }];
			if (x.files.length) {
				const title = t.docs.receiptName(what, month);
				items.push({ op: { t: 'put', c: 'docs', r: { id: `dm-${x.key}`, date: x.at.slice(0, 10), kind: 'invoice', title, files: x.files, expense: r.id, ...(d.shared ? { shared: true } : {}) } }, text: t.docs.log.add(t.docs.kinds.invoice, title) });
			}
			const bad = await store.run(items);
			if (bad) throw new Error(bad);
			const next = await call('bill', { id: x.id, ok: true });
			msg = b.done(what, formatEur(amount), month, d.paid);
			onmonth(d.month);
			return next;
		});
	};
	const refuse = (x: Bill) => confirm(b.noAsk) && run(x.key, () => call('bill', { id: x.id, ok: false }));

	// Доставчиците
	let form = $state<{ id?: number; email: string; has: string; category: string; scope: string; host: string; port: number } | null>(null);
	const edit = (s?: Sender) => (form = { id: s?.id, email: s?.email ?? '', has: s?.has ?? '', category: s?.category ?? '', scope: keyOf(s?.scope), host: v?.box?.host ?? '', port: v?.box?.port ?? 993 });
	const save = (e: SubmitEvent) => {
		e.preventDefault();
		const f = $state.snapshot(form)!;
		return run('sender', async () => {
			const own = v?.box?.host !== GMAIL;
			const next = await call('sender', { id: f.id, email: f.email, has: f.has, category: f.category, scope: scopeOf(f.scope), ...(own ? { host: f.host, port: Number(f.port) } : {}) });
			form = null;
			return next;
		});
	};
	const drop = (s: Sender) => confirm(b.dropAsk(s.email)) && run('sender', () => call('sender', { id: s.id, gone: true }));
	const when = (iso: string) => `${dateBg(todayIso(new Date(iso)))}, ${new Date(iso).toLocaleTimeString('bg-BG', { hour: '2-digit', minute: '2-digit' })}`;
</script>

{#if v && (v.list.length || canEdit)}
	<section class={['card', 'stack', low && 'low']} id="poshta">
		<div class="spread"><h2>{b.title}{v.list.length ? ` (${v.list.length})` : ''}</h2>{#if canEdit && v.senders.length}<button class="btn small" disabled={!!busy} onclick={() => run('check', () => call('billcheck', {}))}>{busy === 'check' ? b.checking : b.check}</button>{/if}</div>
		{#if err}<p class="notice err" role="alert">{err}</p>{:else if msg}<p class="notice" role="status">{msg}</p>{/if}
		{#if v.box?.error}<p class="notice warn">{b.error(v.box.error)}</p>{/if}

		{#each v.list as x (x.key)}
			{@render bill(x, drafts[x.key])}
		{:else}
			{#if v.senders.length}<p class="muted small">{b.none}{v.box?.at && !v.box.error ? ` ${b.last(when(v.box.at))}` : ''}</p>
			{:else}<p class="muted small">{b.lead}</p>{/if}
		{/each}

		{#if canEdit}
			{#if !v.ready}<p class="small">{b.noMail} {#if v.admin}<a href={resolve('/app/neighbors')}>{b.noMailLink}</a>{/if}</p>
			{:else if !v.admin}{#if !v.senders.length}<p class="muted small">{b.onlyAdmin}</p>{/if}
			{:else}
				{#if v.senders.length}
					<details>
						<summary>{b.senders} ({v.senders.length})</summary>
						<ul>
							{#each v.senders as s (s.id)}
								<li class="spread">
									<span><strong>{s.email}</strong> {s.has ? b.hasShow(s.has) : ''}<br /><span class="muted small">{[catName(s.category) ?? b.choose, scopes.length > 1 ? scopes.find((q) => q.key === keyOf(s.scope))?.label : '', s.last ? b.seen(dateBg(s.last.slice(0, 10))) : b.unseen, s.skipped ? b.skipped(s.skipped) : ''].filter(Boolean).join(', ')}</span></span>
									<span class="row"><button class="btn small" onclick={() => edit(s)}>{b.edit}</button><button class="btn small" disabled={!!busy} onclick={() => drop(s)}>{b.drop}</button></span>
								</li>
							{/each}
						</ul>
						<p class="muted small">{b.how}</p>
					</details>
				{/if}
				{#if form}
					<form class="stack add" onsubmit={save}>
						<div class="fields">
							<label class="field">{b.sender}<input bind:value={form.email} placeholder={b.senderHint} autocomplete="off" autocapitalize="off" spellcheck="false" inputmode="email" maxlength="200" required /></label>
							<label class="field">{b.category}<select bind:value={form.category} required><option value="" disabled>{b.choose}</option>{#each book.categories as c (c.id)}<option value={c.id}>{c.name}</option>{/each}</select></label>
							{#if scopes.length > 1}<label class="field">{b.scope}<select bind:value={form.scope}>{#each scopes as sc (sc.key)}<option value={sc.key}>{sc.label}</option>{/each}</select></label>{/if}
							<label class="field">{b.has}<input bind:value={form.has} maxlength="60" autocomplete="off" /></label>
							{#if v.box?.host !== GMAIL}
								<label class="field">{b.host}<input bind:value={form.host} autocomplete="off" autocapitalize="off" spellcheck="false" required /></label>
								<label class="field">{b.port}<input type="number" min="1" max="65535" bind:value={form.port} required /></label>
							{/if}
						</div>
						<p class="muted small">{b.senderHelp} {b.hasHelp}</p>
						<div class="row"><button class="btn primary" disabled={!!busy}>{busy === 'sender' ? b.saving : b.save}</button><button type="button" class="btn" onclick={() => (form = null)}>{t.user.cancel}</button></div>
					</form>
				{:else}<div><button class="btn" onclick={() => edit()}>{b.add}</button></div>{/if}
			{/if}
		{/if}
	</section>
{:else if err}<p class="notice err" role="alert">{err}</p>{/if}

{#snippet bill(x: Bill, d: Draft)}
	<article class="stack">
		<div>
			<h3>{x.subject || x.name || x.from}</h3>
			<p class="muted small">{[x.name, x.from, dateBg(x.at.slice(0, 10))].filter(Boolean).join(', ')}</p>
		</div>
		{#if x.proven === false}<p class="notice err">{b.fake}</p>{/if}
		{#if x.was}<p class="notice err">{b.otherBank(showIban(x.iban!), showIban(x.was))}</p>{/if}
		{#if x.same}<p class="notice warn">{b.same(x.doc!, monthLabel(x.same))}</p>{/if}
		{#if x.files.length}<FileLinks book={id} files={x.files} title={x.subject || b.title} />{:else}<p class="notice">{x.big ? b.big : b.noFile}</p>{/if}
		{#if canEdit}
			<form class="stack" onsubmit={(e) => record(e, x)}>
				<div class="fields top">
					<label class="field">{b.amount}<input inputmode="decimal" bind:value={d.amount} placeholder="52,50" required /><span class={['small', x.amount && x.sure ? 'muted' : 'look']}>{x.amount ? (x.sure ? b.sure : b.unsure) : b.unread}</span></label>
					<label class="field">{b.category}<select bind:value={d.category} required><option value="" disabled>{b.choose}</option>{#each book.categories as c (c.id)}<option value={c.id}>{c.name}</option>{/each}</select></label>
					<label class="field">{b.month}<input type="month" bind:value={d.month} min={book.settings.startMonth} required /></label>
					<label class="field">{b.doc}<input bind:value={d.doc} maxlength="40" /></label>
					{#if scopes.length > 1}<label class="field">{b.scope}<select bind:value={d.scope}>{#each scopes as sc (sc.key)}<option value={sc.key}>{sc.label}</option>{/each}</select></label>{/if}
				</div>
				<label class="check"><input type="checkbox" bind:checked={d.paid} /> {b.paid}</label>
				{#if d.paid}
					<div class="fields">
						<label class="field">{b.paidOn}<input type="date" bind:value={d.paidOn} max={todayIso()} required /></label>
						{#if holders.length > 1}<label class="field">{b.paidBy}<select bind:value={d.holder}>{#each holders as h (h.id)}<option value={h.id}>{h.name}</option>{/each}</select></label>{/if}
					</div>
				{/if}
				{#if x.files.length}<label class="check"><input type="checkbox" bind:checked={d.shared} /> {t.docs.receiptShared}</label>{#if d.shared}<p class="muted small">{t.docs.sharedHint}</p>{/if}{/if}
				<div class="row"><button class="btn primary" disabled={!!busy}>{b.yes}</button><button type="button" class="btn" disabled={!!busy} onclick={() => refuse(x)}>{b.no}</button></div>
			</form>
		{/if}
	</article>
{/snippet}

<style>
	h2,
	h3,
	p {
		margin: 0;
	}
	h2 {
		font-size: 1.125rem;
	}
	h3 {
		font-size: 1rem;
		overflow-wrap: anywhere;
	}
	article,
	.add {
		padding-top: 14px;
		border-top: 1px solid var(--line);
	}
	ul {
		list-style: none;
		margin: 8px 0;
		padding: 0;
	}
	li {
		padding: 10px 0;
		border-top: 1px solid var(--line);
		overflow-wrap: anywhere;
	}
	.low {
		order: 1;
	}
	.fields.top {
		align-items: start;
	}
	.look {
		color: var(--due);
	}
	summary {
		cursor: pointer;
		font-weight: 600;
	}
</style>
