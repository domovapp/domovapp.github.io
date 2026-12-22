<script lang="ts">
	import { bankHolders } from '../core/bank.ts';
	import type { Cents } from '../core/money.ts';
	import { formatEur } from '../core/money.ts';
	import { showIban, transferQr } from '../core/paycode.ts';
	import type { Book, Unit } from '../core/types.ts';
	import { t } from '../texts/index.ts';
	import Qr from './Qr.svelte';

	/** „Как да платите“ (RG-72): сметка, код и QR за имотите на един собственик. */
	let { book, units, amount = 0, small = false }: { book: Book; units: Unit[]; amount?: Cents; small?: boolean } = $props();
	const account = $derived(bankHolders(book)[0]?.bank);
	const code = $derived(units.map((u) => book.payCodes[u.id]).filter(Boolean).join(' '));
</script>

{#if account && code}
	<div class={['pay', small && 'small']}>
		<Qr text={transferQr({ title: account.title, iban: account.iban, amount, text: code })} label={t.pay.qr} size={small ? 118 : 150} />
		<dl>
			<dt>{t.pay.to}</dt><dd>{account.title}</dd>
			<dt>{t.pay.iban}</dt><dd class="num">{showIban(account.iban)}</dd>
			<dt>{units.length > 1 ? t.pay.codes : t.pay.code}</dt><dd class="code num">{code}</dd>
			{#if amount > 0}<dt>{t.pay.cols.amount}</dt><dd class="num">{formatEur(amount)}</dd>{/if}
		</dl>
	</div>
{/if}

<style>
	.pay {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 10px 18px;
		break-inside: avoid;
	}
	dl {
		flex: 1 1 190px;
		margin: 0;
		font-size: 0.875rem;
	}
	dt {
		color: var(--muted);
		font-size: 0.8125rem;
	}
	dd {
		margin: 0 0 6px;
		overflow-wrap: anywhere;
	}
	.code {
		font-size: 1.125rem;
		font-weight: 700;
	}
	.small dl {
		flex-basis: 130px;
		font-size: 0.75rem;
	}
	.small dt {
		font-size: 0.6875rem;
	}
	.small dd {
		margin-bottom: 3px;
	}
	.small .code {
		font-size: 1rem;
	}
</style>
