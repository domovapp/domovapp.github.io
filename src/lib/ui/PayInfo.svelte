<script lang="ts">
	import { bankHolders } from '../core/bank.ts';
	import type { Cents } from '../core/money.ts';
	import { formatEur } from '../core/money.ts';
	import { showIban, transferQr } from '../core/paycode.ts';
	import type { Book, Unit } from '../core/types.ts';
	import { t } from '../texts/index.ts';
	import Qr from './Qr.svelte';

	/** „Как да платите“ (RG-72): сметка, код и QR за имотите на един собственик. */
	let { book, units, amount = 0, small = false, copy = false }: { book: Book; units: Unit[]; amount?: Cents; small?: boolean; /** На телефона QR кодът е на същия екран: данните се копират. */ copy?: boolean } = $props();
	const account = $derived(bankHolders(book)[0]?.bank);
	let copied = $state('');
	const take = (what: string, text: string) => navigator.clipboard.writeText(text).then(() => (copied = what), () => undefined);
	const code = $derived(units.map((u) => book.payCodes[u.id]).filter(Boolean).join(' '));
</script>

{#snippet button(what: string, text: string)}{#if copy}{' '}<button type="button" class="btn small" aria-label="{t.home.payCopy}: {what}" onclick={() => take(what, text)}>{copied === what ? `✓ ${t.home.payCopied}` : t.home.payCopy}</button>{/if}{/snippet}

{#if account && code}
	<div class={['pay', small && 'small']}>
		<Qr text={transferQr({ title: account.title, iban: account.iban, amount, text: code })} label={t.pay.qr} size={small ? 118 : 150} />
		<dl>
			<dt>{t.pay.to}</dt><dd>{account.title}{@render button(t.pay.to, account.title)}</dd>
			<dt>{t.pay.iban}</dt><dd class="num">{showIban(account.iban)}{@render button(t.pay.iban, account.iban)}</dd>
			<dt>{units.length > 1 ? t.pay.codes : t.pay.code}</dt><dd class="code num">{code}{@render button(t.pay.code, code)}</dd>
			{#if amount > 0}<dt>{t.pay.cols.amount}</dt><dd class="num">{formatEur(amount)}{@render button(t.pay.cols.amount, (amount / 100).toFixed(2))}</dd>{/if}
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
	dl dd {
		margin: 0 0 6px;
		overflow-wrap: anywhere;
		white-space: normal;
	}
	.btn {
		margin: 4px 0;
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
