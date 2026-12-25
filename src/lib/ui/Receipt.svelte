<script lang="ts">
	import { fundIsSeparate } from '../core/ledger.ts';
	import { formatEur } from '../core/money.ts';
	import { holderOrFirst, holdersOf } from '../core/ops.ts';
	import type { Book, Payment } from '../core/types.ts';
	import { dateBg, unitDoc } from './labels.ts';
	import { printNode } from './print.ts';

	interface Props {
		book: Book;
		/** Всички редове с един номер на разписка. */
		lines: Payment[];
		/** Допълнителен ред под сумата. */
		after?: string;
		/** При съседа: кой е взел парите и подписът са на хартиената разписка. */
		own?: boolean;
		onclose?: () => void;
	}
	let { book, lines, after = '', own = false, onclose }: Props = $props();

	let node = $state<HTMLElement>();
	const first = $derived(lines[0]);
	const total = $derived(lines.reduce((t, p) => t + p.amount, 0));
	const separate = $derived(fundIsSeparate(book));
	const cashier = $derived(holdersOf(book.settings).find((h) => h.id === holderOrFirst(book.settings, first.holder))?.name ?? '');
	const unit = (id: string) => book.units.find((u) => u.id === id);
	function label(id: string) {
		const u = unit(id);
		return u ? unitDoc(book, u) : '';
	}
	const payer = $derived([...new Set(lines.map((l) => unit(l.unitId)?.contact?.name).filter(Boolean))].join(', '));
</script>

<div class="box">
	<article bind:this={node} class="receipt">
		<header>
			<strong>{book.settings.name}</strong>
			{#if book.settings.address}<span>{book.settings.address}</span>{/if}
		</header>
		<h3>Разписка № {first.receipt}</h3>
		<p>{dateBg(first.date)}, {first.method === 'cash' ? 'в брой' : 'по банка'}</p>
		{#if first.reversed}<p class="void">СТОРНИРАНА: {first.reversed.reason}</p>{/if}
		{#if payer}<p>Платил: {payer}</p>{/if}
		<table>
			<tbody>
				{#each lines as l (l.id)}
					<tr><td>{label(l.unitId)}{#if separate}<br /><small>{l.forFund ? 'Фонд „Ремонт“' : 'Поддръжка'}</small>{/if}</td><td class="r">{formatEur(l.amount)}</td></tr>
				{/each}
				<tr class="sum"><td>Общо</td><td class="r">{formatEur(total)}</td></tr>
			</tbody>
		</table>
		{#if first.forYear}<p>Годишна вноска за {first.forYear} г.</p>{/if}
		{#if first.note}<p>За: {first.note}</p>{/if}
		{#if after}<p class="after">{after}</p>{/if}
		{#if !own}<p class="sign">Получил: {cashier} <span></span></p>{/if}
	</article>
	<div class="row">
		<button type="button" class="btn small" onclick={() => node && printNode(node)}>Печат</button>
		{#if onclose}<button type="button" class="btn small" onclick={onclose}>Затвори</button>{/if}
	</div>
</div>

<style>
	.box {
		display: grid;
		gap: 12px;
		justify-items: start;
	}
	.receipt {
		width: 100%;
		max-width: 380px;
		padding: 18px;
		border: 1px solid var(--line);
		border-radius: var(--radius-md);
		background: #fff;
		color: var(--ink);
		font-size: 0.875rem;
	}
	header {
		display: grid;
		font-size: 0.8125rem;
	}
	h3 {
		margin: 12px 0 2px;
		font-size: 1.1875rem;
	}
	p {
		margin: 4px 0;
	}
	table {
		width: 100%;
		margin: 12px 0;
		border-collapse: collapse;
	}
	td {
		padding: 6px 0;
		border-top: 1px solid var(--line);
		vertical-align: top;
	}
	.r {
		text-align: right;
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}
	.sum td {
		font-weight: 700;
		font-size: 1.0625rem;
	}
	small,
	.after {
		color: var(--muted);
	}
	.void {
		color: var(--due);
		font-weight: 700;
	}
	.sign {
		display: flex;
		gap: 8px;
		margin-top: 22px;
	}
	.sign span {
		flex: 1;
		border-bottom: 1px solid var(--muted);
	}
</style>
