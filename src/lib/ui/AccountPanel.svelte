<script lang="ts">
	import { t } from '../texts/index.ts';
	import { annualStatus, chargesAhead, fundIsSeparate, type Account } from '../core/ledger.ts';
	import { formatEur } from '../core/money.ts';
	import { monthLabel, monthOf } from '../core/months.ts';
	import { sharesAt, unitAt } from '../core/timeline.ts';
	import type { Book, Charge } from '../core/types.ts';
	import { ANNUAL_TEXT, dateBg, low, STATUS_SIGN, STATUS_TEXT, todayIso, unitLabel, unitName } from './labels.ts';

	interface Props {
		book: Book;
		account: Account;
		charges: Charge[];
		unitId: string;
		/** Сумата вече е казана по-горе на екрана. */
		brief?: boolean;
	}
	let { book, account, charges, unitId, brief = false }: Props = $props();

	const unit = $derived(unitAt(book.units.find((u) => u.id === unitId)!, monthOf(new Date())));
	const annual = $derived(annualStatus(book, unit, new Date().getFullYear(), todayIso()));
	const catName = $derived(new Map(book.categories.map((c) => [c.id, c.name])));
	/** „Дължи 27,36 €“: думата вече казва накъде е, затова сумата е без минус (RG-165). */
	const word = $derived(account.balance < 0 ? t.balance.owes : account.balance > 0 ? t.balance.ahead : '');
	/** Значката остава, когато казва друго: освободен, обща сметка на собственика, нула. */
	const said = $derived(!brief && account.status === (account.balance < 0 ? 'owes' : 'paid') && !!word);
	const fmtW = (w: number) => (Number.isInteger(w) ? String(w) : w.toLocaleString('bg-BG', { maximumFractionDigits: 3 }));

	const months = $derived.by(() => {
		const out = new Map<string, { total: number; items: { name: string; amount: number; how: string }[] }>();
		for (const c of charges.filter((c) => c.unitId === unitId)) {
			const m = out.get(c.month) ?? { total: 0, items: [] };
			m.total += c.amount;
			const name = c.source === 'fund' ? 'Фонд „Ремонт“' : (catName.get(c.categoryId ?? '') ?? 'Разход');
			const how = c.floor ? t.law.floored : c.totalWeight > 1 || c.weight !== 1 ? `${fmtW(c.weight)} от ${fmtW(c.totalWeight)} × ${formatEur(c.base)}` : '';
			m.items.push({ name, amount: c.amount, how });
			out.set(c.month, m);
		}
		return [...out.entries()].sort(([a], [b]) => b.localeCompare(a));
	});
	/** Платено предварително: влиза в сметката, когато месецът започне. */
	const soon = $derived.by(() => {
		const out = new Map<string, number>();
		for (const c of chargesAhead(book)) if (c.unitId === unitId) out.set(c.month, (out.get(c.month) ?? 0) + c.amount);
		return [...out];
	});
	const payments = $derived(book.payments.filter((p) => p.unitId === unitId).sort((a, b) => b.date.localeCompare(a.date)));
	const separate = $derived(fundIsSeparate(book));
	const others = $derived(unit.owner ? book.units.filter((u) => u.owner === unit.owner && u.id !== unit.id) : []);
	const ownExpenses = $derived(book.expenses.filter((e) => e.paid.from === 'unit' && e.paid.unitId === unitId));
</script>

<div class="acc">
	<div class="spread">
		<h2>{unitLabel(book, unit)}</h2>
		{#if !said}<span class={['badge', account.status]}>{STATUS_SIGN[account.status]} {STATUS_TEXT[account.status]}</span>{/if}
	</div>
	{#if !brief}<p class={['bal', 'num', account.status]}>{#if word}<span class="word">{word}</span>{' '}{/if}<span class="whole">{formatEur(Math.abs(account.balance))}</span></p>{/if}
	{#if others.length}<p class="muted small">Общ собственик с {others.map((u) => low(unitName(u))).join(', ')}. Статусът е според общата им сметка.</p>{/if}
	{#if separate}<p class="small">Поддръжка: <strong class={['num', account.balance - account.fundBalance < 0 && 'due']}>{formatEur(account.balance - account.fundBalance, { sign: true })}</strong> · Фонд „Ремонт“: <strong class={['num', account.fundBalance < 0 && 'due']}>{formatEur(account.fundBalance, { sign: true })}</strong></p>{/if}
	{#if unit.exempt}<p class="muted small">{unit.exempt.reason}. Не плаща вноски. Делът му {sharesAt(book.settings, monthOf(new Date())).exempt === 'cash' ? 'остава за касата' : 'се поема от останалите'}.</p>{/if}
	{#if annual.state !== 'none'}
		<p class={['annual', annual.state]}>{ANNUAL_TEXT[annual.state]} ({annual.year}): {formatEur(annual.paid)} от {formatEur(annual.expected)}{annual.state === 'pending' ? `, срок ${dateBg(annual.due)}` : ''}</p>
	{/if}
	<dl class="rows">
		<div><dt>Пренесено при старта</dt><dd class="num">{formatEur(account.opening, { sign: true })}</dd></div>
		<div><dt>Платено</dt><dd class="num">{formatEur(account.paid, { sign: true })}</dd></div>
		{#if account.paidExpenses}<div><dt>Платени лично разходи на входа</dt><dd class="num">{formatEur(account.paidExpenses, { sign: true })}</dd></div>{/if}
		<div><dt>Дял от сметките на входа</dt><dd class="num">{formatEur(-account.charged)}</dd></div>
		{#if account.fund}<div><dt>Фонд „Ремонт“</dt><dd class="num">{formatEur(-account.fund)}</dd></div>{/if}
		{#if account.moved}<div><dt>Остава на бивш собственик</dt><dd class="num">{formatEur(account.moved, { sign: true })}</dd></div>{/if}
		{#each soon as [m, sum] (m)}<div class="soon"><dt>{t.unit.soon(monthLabel(m))}</dt><dd class="num">{formatEur(-sum)}</dd></div>{/each}
	</dl>

	{#each months as [month, m] (month)}
		<details class="month">
			<summary><span>{monthLabel(month)}</span><span class="num">{formatEur(m.total)}</span></summary>
			<ul>
				{#each m.items as it, i (i)}
					<li>
						<span>{it.name}{#if it.how}<small class="how">{it.how}</small>{/if}</span>
						<span class="num">{formatEur(it.amount)}</span>
					</li>
				{/each}
			</ul>
		</details>
	{/each}

	{#if payments.length || ownExpenses.length}
		<h3>Плащания</h3>
		<ul class="pays">
			{#each payments as p (p.id)}
				<li class={[p.reversed && 'off']}>
					<span>№ {p.receipt}, {dateBg(p.date)}, {p.method === 'cash' ? 'в брой' : 'по банка'}{p.forFund ? ', за фонда' : ''}{p.forYear ? `, за ${p.forYear} г.` : ''}{p.reversed ? ' (сторнирано)' : ''}</span>
					<span class="num">{formatEur(p.amount, { sign: true })}</span>
				</li>
			{/each}
			{#each ownExpenses as e (e.id)}
				<li><span>Платен лично разход: {catName.get(e.categoryId)} ({monthLabel(e.month)})</span><span class="num">{formatEur(e.amount, { sign: true })}</span></li>
			{/each}
		</ul>
	{/if}
</div>

<style>
	h2 {
		margin: 0;
		font-size: 1.25rem;
	}
	h3 {
		margin: 16px 0 6px;
		font-size: 0.9375rem;
	}
	.bal {
		margin: 8px 0 4px;
		font-size: 2.25rem;
		font-weight: 700;
		letter-spacing: -1px;
	}
	/* Думата е над сумата: така сумата е винаги цяла, и на тесен телефон (RG-176). */
	.word {
		display: block;
		font-size: 1.375rem;
		letter-spacing: -0.2px;
	}
	.bal.owes {
		color: var(--due);
	}
	.bal.paid {
		color: var(--paid-ink);
	}
	.bal.exempt {
		color: var(--muted);
	}
	.annual {
		margin: 4px 0;
		font-size: 0.875rem;
		font-weight: 600;
	}
	.annual.paid {
		color: var(--paid-ink);
	}
	.annual.pending {
		color: var(--muted);
	}
	.annual.late {
		color: var(--ink);
	}
	.annual.late::before {
		content: "● ";
		color: var(--accent);
	}
	.rows {
		margin: 12px 0 4px;
		padding: 0;
	}
	.rows div,
	.month summary,
	.month li,
	.pays li {
		display: flex;
		justify-content: space-between;
		gap: 12px;
		padding: 7px 0;
		font-size: 0.875rem;
	}
	.rows div {
		border-top: 1px solid var(--line);
	}
	.rows dt {
		color: var(--muted);
	}
	.rows dd {
		margin: 0;
		font-weight: 600;
	}
	.soon dd {
		font-weight: 400;
		color: var(--muted);
	}
	.month {
		border-top: 1px solid var(--line);
	}
	.month summary {
		cursor: pointer;
		font-weight: 600;
		list-style: none;
	}
	.month summary::-webkit-details-marker {
		display: none;
	}
	.month summary span:first-child::before {
		content: '▸ ';
		color: var(--muted);
	}
	.month[open] summary span:first-child::before {
		content: '▾ ';
	}
	.month ul,
	.pays {
		list-style: none;
		margin: 0;
		padding: 0 0 6px 14px;
	}
	.pays {
		padding-left: 0;
	}
	.month li,
	.pays li {
		padding: 4px 0;
		color: var(--muted);
	}
	.how {
		display: block;
		font-size: 0.75rem;
		color: var(--muted);
	}
	li.off {
		text-decoration: line-through;
	}
</style>
