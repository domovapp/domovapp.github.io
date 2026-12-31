<script lang="ts">
	import { tick } from 'svelte';
	import { monthLater } from '../core/days.ts';
	import { gap, moneyNow, openMonths } from '../core/handover.ts';
	import { newId } from '../core/id.ts';
	import { formatEur, parseEur } from '../core/money.ts';
	import { monthLabel } from '../core/months.ts';
	import type { Book, Handover } from '../core/types.ts';
	import { downloadBackup } from '../store/backup.ts';
	import { store } from '../store/book.svelte.ts';
	import { api, SERVER } from '../store/remote.ts';
	import { session } from '../store/session.svelte.ts';
	import { t } from '../texts/index.ts';
	import CopyText from './CopyText.svelte';
	import HandoverPaper from './HandoverPaper.svelte';
	import { dateBg, todayIso, unitLabel } from './labels.ts';
	import { printNode } from './print.ts';

	let { book }: { book: Book } = $props();
	const h = t.hand;
	const today = todayIso();
	const id = $derived(store.rec!.id);
	const canEdit = $derived(store.rec?.role !== 'auditor');
	const pass = $derived(store.rec?.passing ?? null);
	const rec = $derived(pass && book.handovers.find((x) => x.id === pass.id));
	const past = $derived([...book.handovers].filter((x) => x.id !== pass?.id).sort((a, b) => b.date.localeCompare(a.date)));
	const people = $derived(book.units.filter((u) => u.contact?.name));

	let open = $state(false);
	let err = $state('');
	let msg = $state('');
	let link = $state('');
	let saved = $state(false);
	let busy = $state(false);

	let picked = $state('');
	let to = $state('');
	let email = $state('');
	let from = $state('');
	let date = $state(today);
	let counted = $state<string[]>([]);
	let items = $state<string[]>([]);
	let note = $state('');
	let stay = $state(false);
	let admin = $state(false);
	const money = $derived(moneyNow(book));
	const late = $derived(openMonths(book, today));
	function start() {
		err = msg = link = picked = to = email = note = '';
		saved = stay = admin = false;
		from = session.me?.name ?? '';
		date = today;
		counted = money.map((m) => (m.counted / 100).toLocaleString('bg-BG', { minimumFractionDigits: 2, useGrouping: false }));
		items = [];
		open = true;
	}
	function pick() {
		const c = book.units.find((u) => u.id === picked)?.contact;
		to = c?.name ?? '';
		email = c?.email ?? '';
	}
	/** Преброеното като центове; null, докато се пише. */
	const sums = $derived(
		counted.map((x) => {
			try {
				return parseEur(x || '0');
			} catch {
				return null;
			}
		})
	);
	const off = $derived(sums.every((x) => x !== null) ? gap({ money: money.map((m, i) => ({ ...m, counted: sums[i]! })) }) : null);

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		if (busy) return;
		err = msg = '';
		if (off === null) return void (err = h.badSum);
		if (!confirm(h.ask(to.trim()))) return;
		const r: Handover = { id: newId('h'), date, from: from.trim() || undefined, to: to.trim(), note: note.trim() || undefined, money: money.map((m, i) => ({ ...m, counted: sums[i]! })), items: h.ready.filter((x) => items.includes(x)) };
		if (!SERVER) {
			err = (await store.run([{ op: { t: 'put', c: 'handovers', r }, text: h.log.make(dateBg(date)) }])) ?? '';
			if (!err) [open, saved] = [false, true];
			return;
		}
		busy = true;
		try {
			const x = await api<{ error?: string; link: string | null; mailed: boolean }>('POST', `books/${encodeURIComponent(id)}/handover`, { name: to.trim(), email: email.trim(), record: r, stay: stay ? monthLater(today) : undefined, admin });
			if (x.error) err = x.error;
			else {
				open = false;
				link = x.link ? location.origin + x.link : '';
				msg = x.mailed ? h.mailed(email.trim()) : '';
				await store.refresh(id);
			}
		} catch (x) {
			err = (x as Error).message;
		}
		busy = false;
	}
	async function answer(path: 'accept' | 'nohandover') {
		if (path === 'nohandover' && !confirm(h.offAsk)) return;
		err = msg = link = '';
		const mine = pass?.me === 'to';
		try {
			await api('POST', `books/${encodeURIComponent(id)}/${path}`);
			await session.load();
			if (path === 'accept') msg = h.accepted;
			// Отказалият вече няма достъп до книгата.
			if (path === 'nohandover' && mine) return void location.assign('/');
			await store.refresh(id);
		} catch (x) {
			err = (x as Error).message;
		}
	}
	const remove = (x: Handover) => store.run([{ op: { t: 'del', c: 'handovers', id: x.id }, text: h.log.gone }]).then((r) => (err = r ?? ''));

	let printing = $state.raw<Handover | null>(null);
	let sheet = $state<HTMLElement>();
	async function print(x: Handover) {
		printing = x;
		await tick();
		if (sheet) printNode(sheet);
		printing = null;
	}
</script>

{#snippet list(x: Handover)}
	<dl>{#each x.money as m (m.holder)}<dt>{m.name}</dt><dd class="num">{formatEur(m.counted)}{#if m.counted !== m.book}<span class="muted small"> ({h.byBook.toLowerCase()} {formatEur(m.book)})</span>{/if}</dd>{/each}</dl>
	{#if x.items.length}<p class="small">{x.items.join(', ')}</p>{/if}
	{#if x.note}<p class="small txt">{x.note}</p>{/if}
{/snippet}

<section class="card stack" id="predavane">
	<h2>{h.title}</h2>
	{#if err}<p class="notice err" role="alert">{err}</p>{:else if msg}<p class="notice" role="status">{msg}</p>{/if}
	{#if link}<div class="notice stack"><span>{h.link(pass?.to ?? to)}</span><CopyText text={link} label={t.members.copy} /></div>{/if}

	{#if pass && rec}
		{#if pass.me === 'to'}
			<h3>{h.toMe(pass.from)}</h3>
			<p>{h.toMeText}</p>
			{@render list(rec)}
			<div class="row"><button class="btn primary" onclick={() => answer('accept')}>{h.accept}</button><button class="btn" onclick={() => print(rec)}>{h.print}</button><button class="btn" onclick={() => answer('nohandover')}>{h.refuse}</button></div>
		{:else}
			<p>{h.waiting(pass.to)}</p>
			{@render list(rec)}
			<div class="row"><button class="btn" onclick={() => print(rec)}>{h.print}</button>{#if canEdit}<button class="btn" onclick={() => answer('nohandover')}>{h.off}</button>{/if}</div>
		{/if}
	{:else if open}
		<form class="stack" onsubmit={submit}>
			{#if late.length}<p class="notice warn">{h.open(late.map(monthLabel).join(', '))}</p>{/if}
			<div class="fields">
				{#if people.length}<label class="field">{h.pick}<select bind:value={picked} onchange={pick}><option value="">{h.none}</option>{#each people as u (u.id)}<option value={u.id}>{u.contact!.name}, {unitLabel(book, u)}</option>{/each}</select></label>{/if}
				<label class="field">{h.who}<input bind:value={to} maxlength="100" required /></label>
				{#if SERVER}<label class="field">{h.email}<input type="email" bind:value={email} maxlength="200" required /></label>{/if}
				<label class="field">{h.from}<input bind:value={from} maxlength="100" required /></label>
				<label class="field">{h.date}<input type="date" bind:value={date} max={today} required /></label>
			</div>
			<h3>{h.money}</h3>
			<p class="muted small">{h.moneyHint}</p>
			{#each money as m, i (m.holder)}
				<div class="cash"><span><strong>{m.name}</strong><br /><span class="muted small">{h.byBook}: {formatEur(m.book)}</span></span><label class="field">{h.counted}<input inputmode="decimal" bind:value={counted[i]} required /></label></div>
			{/each}
			{#each money.filter((m) => m.book < 0) as m (m.holder)}<p class="notice warn">{h.minus(m.name, formatEur(-m.book))}</p>{/each}
			{#if off !== null}<p class={['notice', off !== 0 && 'warn']} role="status">{off === 0 ? h.even : h.gap(formatEur(Math.abs(off)), off > 0)}</p>{/if}
			<h3>{h.items}</h3>
			<div class="checks">{#each h.ready.filter((x) => SERVER || !x.startsWith('Поща')) as x (x)}<label class="check"><input type="checkbox" value={x} bind:group={items} /> {x}</label>{/each}</div>
			<label class="field">{h.note}<textarea rows="2" bind:value={note} maxlength="2000" placeholder={h.noteHint}></textarea></label>
			{#if SERVER}
				<label class="check"><input type="checkbox" bind:checked={stay} /> {h.stay}</label>
				{#if session.me?.admin}<label class="check"><input type="checkbox" bind:checked={admin} /> {h.admin}</label><p class="muted small">{h.adminHint}</p>{/if}
				{#if !session.me?.resident}<p class="muted small">{h.keep}</p>{/if}
			{/if}
			<div class="row"><button class="btn primary" disabled={busy}>{SERVER ? h.go : h.goLocal}</button><button type="button" class="btn" onclick={() => (open = false)}>{h.cancel}</button></div>
		</form>
	{:else}
		<p class="muted small">{h.lead} {h.law}</p>
		{#if saved}<div class="notice stack"><span>{h.local}</span><div class="row"><button class="btn small primary" onclick={() => downloadBackup(store.rec!)}>{h.localGo}</button><button class="btn small" onclick={() => print(past[0])}>{h.print}</button></div></div>{/if}
		{#if canEdit}<div><button class="btn" onclick={start}>{h.start}</button></div>{/if}
	{/if}
	{#if past.length}
		<details>
			<summary class="small">{h.past} ({past.length})</summary>
			<ul class="small">{#each past as x (x.id)}<li class="spread"><span>{h.row(dateBg(x.date), x.from ?? '', x.to ?? '')}</span><span class="row"><button class="btn small" onclick={() => print(x)}>{h.print}</button>{#if canEdit && !x.accepted}<button class="btn small" onclick={() => remove(x)}>{h.remove}</button>{/if}</span></li>{/each}</ul>
		</details>
	{/if}
</section>
{#if printing}<div hidden><div bind:this={sheet}><HandoverPaper {book} h={printing} entries={store.rec!.entries.length} /></div></div>{/if}

<style>
	h2 {
		margin: 0;
		font-size: 1.125rem;
	}
	h3 {
		margin: 4px 0 0;
		font-size: 1rem;
	}
	p {
		margin: 0;
	}
	.txt {
		white-space: pre-wrap;
	}
	.cash {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 150px;
		align-items: end;
		gap: 12px;
	}
	.checks {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
		gap: 8px 16px;
	}
	dl {
		display: grid;
		grid-template-columns: auto 1fr;
		gap: 4px 16px;
		margin: 0;
	}
	dd {
		margin: 0;
		font-weight: 600;
	}
	ul {
		display: grid;
		gap: 8px;
		margin: 10px 0 0;
		padding: 0;
		list-style: none;
	}
</style>
