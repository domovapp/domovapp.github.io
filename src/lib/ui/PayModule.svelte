<script lang="ts">
	import { bankHolders, cashHolders } from '../core/bank.ts';
	import { holdersOf, newId, type Op } from '../core/ops.ts';
	import { cleanIban, isIban, newPrefix, showIban } from '../core/paycode.ts';
	import type { AccountOwner, Book, Holder } from '../core/types.ts';
	import { t } from '../texts/index.ts';

	/** Включване и настройки на модула „Плащания по банка“ (RG-67). */
	interface Props {
		book: Book;
		run: (items: Array<{ op: Op; text: string }>) => Promise<string | null>;
	}
	let { book, run }: Props = $props();
	const p = t.pay;
	const pay = $derived(book.settings.pay);

	interface Row {
		id: string;
		name: string;
		iban: string;
		title: string;
		owner: AccountOwner;
	}
	const blank = (): Row => ({ id: newId('h'), name: p.nameDefault, iban: '', title: book.settings.name, owner: 'condo' });
	const rows = (): Row[] => {
		const l = bankHolders(book).map((h) => ({ id: h.id, name: h.name, iban: showIban(h.bank!.iban), title: h.bank!.title, owner: h.bank!.owner }));
		return l.length ? l : [blank()];
	};
	let open = $state(false);
	let accounts = $state<Row[]>(rows());
	// svelte-ignore state_referenced_locally
	let auto = $state(pay?.auto ?? true);
	let err = $state('');
	let msg = $state('');

	async function save(on: boolean) {
		err = msg = '';
		const bad = accounts.find((a) => !isIban(a.iban));
		if (on && bad) return (err = `„${bad.name}“: ${p.iban}?`);
		const banks: Holder[] = accounts.map((a) => ({ id: a.id, name: a.name.trim(), bank: { iban: cleanIban(a.iban), title: a.title.trim(), owner: a.owner } }));
		// Първият е „у домоуправителя“: там отива всичко, за което не е казано друго.
		const holders = on ? [...cashHolders(book), ...banks] : holdersOf($state.snapshot(book.settings) as Book['settings']);
		const next = { on, auto, prefix: pay?.prefix ?? newPrefix(), columns: $state.snapshot(pay?.columns) };
		err = (await run([{ op: { t: 'settings', settings: { holders, pay: next } }, text: p.log(on, auto) }])) ?? '';
		if (err) return;
		msg = on ? p.saved : '';
		open = false;
	}
	const submit = (e: SubmitEvent) => {
		e.preventDefault();
		save(true);
	};
</script>

<section class="card stack">
	<h2>{p.module}</h2>
	<p class="muted small">{p.lead}</p>
	{#if err}<p class="notice err" role="alert">{err}</p>{:else if msg}<p class="notice" role="status">{msg}</p>{/if}
	{#if !pay?.on && !open}
		<div><button class="btn primary" onclick={() => { accounts = rows(); open = true; }}>{p.turnOn}</button></div>
	{:else}
		<form class="stack" onsubmit={submit}>
			{#each accounts as a, i (a.id)}
				<h3>{p.account(accounts.length > 1 ? i + 1 : 1)}</h3>
				<div class="fields">
					<label class="field">{p.name}<input bind:value={a.name} required /></label>
					<label class="field">{p.iban}<input bind:value={a.iban} placeholder="BG…" autocomplete="off" spellcheck="false" required /></label>
					<label class="field">{p.title}<input bind:value={a.title} maxlength="70" required /></label>
					<label class="field">{p.owner}<select bind:value={a.owner}>{#each Object.entries(p.owners) as [k, l] (k)}<option value={k}>{l}</option>{/each}</select></label>
				</div>
				<p class={['small', a.owner === 'person' ? 'notice warn' : 'muted']}>{p.ownerNote[a.owner]}</p>
				{#if accounts.length > 1}<div><button type="button" class="btn small" onclick={() => accounts.splice(i, 1)}>{p.remove}</button></div>{/if}
			{/each}
			<div><button type="button" class="btn small" onclick={() => accounts.push(blank())}>{p.addAccount}</button></div>
			<h3>{p.how}</h3>
			<label class="check"><input type="radio" name="pay-auto" value={true} bind:group={auto} /> {p.auto}</label>
			<label class="check"><input type="radio" name="pay-auto" value={false} bind:group={auto} /> {p.manual}</label>
			<p class="muted small">{p.howNote}</p>
			<div class="row">
				<button class="btn primary">{pay?.on ? p.save : p.turnOn}</button>
				{#if pay?.on}<button type="button" class="btn" onclick={() => save(false)}>{p.turnOff}</button>
				{:else}<button type="button" class="btn" onclick={() => (open = false)}>{p.cancel}</button>{/if}
			</div>
			{#if pay?.on}<p class="muted small">{p.offNote}</p>{/if}
		</form>
	{/if}
</section>

<style>
	h2 {
		margin: 0;
		font-size: 1.125rem;
	}
	h3 {
		margin: 6px 0 0;
		font-size: 0.9375rem;
	}
</style>
