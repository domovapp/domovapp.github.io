<script lang="ts">
	import { bookDate, cashHolders, type Decision, type Suggestion } from '../core/bank.ts';
	import { fundIsSeparate, unpaidExpenses, type Account } from '../core/ledger.ts';
	import { formatEur, parseEur } from '../core/money.ts';
	import { monthLabel } from '../core/months.ts';
	import { billName, INCOME } from '../core/report.ts';
	import type { Book, IncomeKind, Movement } from '../core/types.ts';
	import { t } from '../texts/index.ts';
	import { dateBg, eurInput, unitLabel } from './labels.ts';

	/** Едно чакащо движение: предложението е попълнено, човекът поправя или потвърждава (RG-71). */
	interface Props {
		book: Book;
		m: Movement;
		s: Suggestion;
		accounts: Map<string, Account>;
		/** Връща текст на грешката или null. newFee: първо се прави категорията „Банкови такси“. */
		onconfirm: (d: Decision, newFee: boolean) => Promise<string | null>;
	}
	let { book, m, s, accounts, onconfirm }: Props = $props();
	const p = t.pay;
	const FEE = '+';
	// Картата е за едно движение: ключът ѝ в списъка е то, затова началните стойности не остаряват.
	// svelte-ignore state_referenced_locally
	const d = s.decision;
	// svelte-ignore state_referenced_locally
	const incoming = m.amount > 0;

	type As = Decision['as'];
	let as = $state<As>(d?.as ?? (incoming ? 'payment' : 'expense'));
	// svelte-ignore state_referenced_locally
	let lines = $state(d?.as === 'payment' ? d.lines.map((l) => ({ unitId: l.unitId, amount: eurInput(l.amount), forFund: !!l.forFund })) : [{ unitId: '', amount: eurInput(m.amount), forFund: false }]);
	let kind = $state<IncomeKind>('other');
	// svelte-ignore state_referenced_locally
	let categoryId = $state(d?.as === 'expense' ? d.categoryId : s.why === 'fee' ? FEE : '');
	let expenseId = $state(d?.as === 'bill' ? d.expenseId : '');
	// svelte-ignore state_referenced_locally
	let holder = $state(d?.as === 'transfer' ? d.holder : (cashHolders(book)[0]?.id ?? ''));
	let reason = $state('');
	let err = $state('');

	const bills = $derived(unpaidExpenses(book).filter((e) => !e.span && e.amount === -m.amount));
	const date = $derived(bookDate(book, m.date));
	const separate = $derived(fundIsSeparate(book));
	const cent = (v: string) => {
		try {
			return parseEur(v || '0');
		} catch {
			return 0;
		}
	};
	const left = $derived(as === 'payment' ? m.amount - lines.reduce((x, l) => x + cent(l.amount), 0) : 0);

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		err = '';
		const what: Decision =
			as === 'payment'
				? { as, lines: lines.map((l) => ({ unitId: l.unitId, amount: cent(l.amount), forFund: (separate && l.forFund) || undefined })) }
				: as === 'income'
					? { as, kind }
					: as === 'expense'
						? { as, categoryId }
						: as === 'bill'
							? { as, expenseId }
							: as === 'transfer'
								? { as, holder }
								: { as: 'ignore', reason };
		err = (await onconfirm(what, as === 'expense' && categoryId === FEE)) ?? '';
	}
</script>

<form class="mv" onsubmit={submit}>
	<div class="spread top">
		<span><strong class={['num', 'sum', incoming ? 'ok' : 'due']}>{formatEur(m.amount, { sign: true })}</strong> <span class="muted small">{dateBg(m.date)}</span></span>
		<span class={['badge', s.why !== 'exact' && 'grey']}>{s.why === 'exact' ? '✓' : '?'} {p.why[s.why]}</span>
	</div>
	<p class="small txt">{[m.name, m.text].filter(Boolean).join(' — ') || p.noText}</p>
	<div class="fields">
		<label class="field">{p.as}<select bind:value={as}>{#each Object.entries(incoming ? p.asIn : p.asOut) as [k, l] (k)}<option value={k}>{l}</option>{/each}</select></label>
		{#if as === 'income'}<label class="field">{p.kind}<select bind:value={kind}>{#each Object.entries(INCOME) as [k, l] (k)}<option value={k}>{l}</option>{/each}</select></label>{/if}
		{#if as === 'expense'}<label class="field">{p.category}<select bind:value={categoryId} required><option value="" disabled>{p.pick}</option>{#each book.categories as c (c.id)}<option value={c.id}>{c.name}</option>{/each}{#if !book.categories.some((c) => c.name === p.feeName)}<option value={FEE}>{p.feeCategory}</option>{/if}</select></label>{/if}
		{#if as === 'bill'}<label class="field">{p.bill}<select bind:value={expenseId} required><option value="" disabled>{bills.length ? p.pick : p.noBills}</option>{#each bills as b (b.id)}<option value={b.id}>{billName(book, b)}, {monthLabel(b.month)}</option>{/each}</select></label>{/if}
		{#if as === 'transfer'}<label class="field">{p.who}<select bind:value={holder}>{#each cashHolders(book) as h (h.id)}<option value={h.id}>{h.name}</option>{/each}</select></label>{/if}
		{#if as === 'ignore'}<label class="field">{p.reason}<input bind:value={reason} placeholder={p.reasonHint} required /></label>{/if}
	</div>
	{#if as === 'payment'}
		{#each lines as l, i (i)}
			<div class="fields">
				<label class="field">{p.unit}<select bind:value={l.unitId} required><option value="" disabled>{p.pick}</option>{#each book.units as u (u.id)}<option value={u.id}>{unitLabel(book, u)}{u.contact?.name ? `, ${u.contact.name}` : ''} ({formatEur(accounts.get(u.id)?.balance ?? 0, { sign: true })})</option>{/each}</select></label>
				<label class="field">{p.sum}<input inputmode="decimal" bind:value={l.amount} required /></label>
				{#if separate}<label class="check small"><input type="checkbox" bind:checked={l.forFund} /> {p.forFund}</label>{/if}
				{#if lines.length > 1}<button type="button" class="btn small rm" onclick={() => lines.splice(i, 1)}>{p.remove}</button>{/if}
			</div>
		{/each}
	{/if}
	{#if date !== m.date}<p class="notice warn">{p.closed(dateBg(date))}</p>{/if}
	{#if left && as === 'payment'}<p class="due small" role="status">{left > 0 ? p.rest(formatEur(left)) : p.over(formatEur(-left))}</p>{/if}
	{#if err}<p class="notice err" role="alert">{err}</p>{/if}
	<div class="row">
		<button class="btn small primary" disabled={as === 'payment' && left !== 0}>{p.confirm}</button>
		{#if as === 'payment'}<button type="button" class="btn small" onclick={() => lines.push({ unitId: '', amount: left > 0 ? eurInput(left) : '', forFund: false })}>{p.more}</button>{/if}
	</div>
</form>

<style>
	.mv {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 10px;
		padding: 14px 0;
		border-top: 1px solid var(--line);
	}
	.sum {
		font-size: 1.125rem;
	}
	.txt {
		margin: 0;
		overflow-wrap: anywhere;
	}
	.badge {
		white-space: normal;
		border-radius: var(--radius-sm);
	}
	.rm {
		align-self: end;
		justify-self: start;
	}
	.check {
		align-self: end;
		padding-bottom: 10px;
	}
	p {
		margin: 0;
	}
</style>
