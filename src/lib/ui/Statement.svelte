<script lang="ts">
	import { formatEur } from '../core/money.ts';
	import { addMonths, lastDayOf, monthLabel } from '../core/months.ts';
	import type { MonthReport, Statement } from '../core/report.ts';
	import type { Book, Month } from '../core/types.ts';
	import { payOn } from '../core/bank.ts';
	import { t } from '../texts/index.ts';
	import { dateBg, low, unitDoc, unitFull, unitName } from './labels.ts';
	import PayInfo from './PayInfo.svelte';

	interface Props {
		book: Book;
		month: Month;
		s: Statement;
		report: MonthReport;
	}
	let { book, month, s, report }: Props = $props();
	const many = $derived(s.units.length > 1);
	/** Колона има само имот, който нещо дължи за месеца: мазето без дял не заема място. */
	const cols = $derived(s.units.filter((u) => s.fund.has(u.id) || s.bills.some((b) => b.shares.has(u.id))));
	const split = $derived(cols.length > 1);
	const name = $derived(s.units.map((u) => unitDoc(book, u)).join(', '));
	const share = (b: Statement['bills'][number]) => [...b.shares.values()].reduce((t, x) => t + x.amount, 0);
	const fund = $derived([...s.fund.values()].reduce((t, x) => t + x, 0));
	const num = (w: number) => w.toLocaleString('bg-BG', { maximumFractionDigits: 3 });
	/** „1 от 28“ — само когато е един имот. */
	const how = (b: Statement['bills'][number]) => {
		const x = cols.length === 1 && b.shares.get(cols[0].id);
		return x && x.totalWeight !== x.weight ? `${num(x.weight)} от ${num(x.totalWeight)}` : '';
	};
	/** На телефон колоните по имоти не се побират: кой имот колко, пише под името. */
	const whose = (of: Map<string, unknown>, sum: (id: string) => number) => {
		const list = cols.filter((u) => of.has(u.id));
		return list.length === 1 ? unitName(list[0]) : list.map((u) => `${unitName(u)}: ${formatEur(sum(u.id))}`).join(', ');
	};
</script>

<article class="st">
	<header>
		<div><strong>{book.settings.name}</strong>{#if book.settings.address}<br />{book.settings.address}{/if}</div>
		<div class="r">Извлечение за<br /><strong>{monthLabel(month)}</strong></div>
	</header>
	<h3>{name}</h3>
	<table>
		<thead><tr><th>Сметки на входа</th><th class="r">Цялата</th>{#if split}{#each cols as u (u.id)}<th class="r per">{unitFull(u)}</th>{/each}{/if}<th class="r">Вашият дял</th></tr></thead>
		<tbody>
			{#each s.bills as b (b.id)}
				<tr>
					<td>{b.name}{#if b.fromFund}{' '}<small>(платена от фонда)</small>{:else if how(b)}{' '}<small>{how(b)}</small>{/if}{#if split && b.shares.size}<small class="whose">{whose(b.shares, (id) => b.shares.get(id)!.amount)}</small>{/if}</td>
					<td class="r">{formatEur(b.total)}</td>
					{#if split}{#each cols as u (u.id)}<td class="r per">{b.shares.has(u.id) ? formatEur(b.shares.get(u.id)!.amount) : '—'}</td>{/each}{/if}
					<td class="r">{b.shares.size ? formatEur(share(b)) : '—'}</td>
				</tr>
			{:else}
				<tr><td>Няма сметки за този месец.</td><td></td>{#if split}{#each cols as u (u.id)}<td class="per"></td>{/each}{/if}<td></td></tr>
			{/each}
			{#if fund}<tr><td>Фонд „Ремонт“{#if split}<small class="whose">{whose(s.fund, (id) => s.fund.get(id)!)}</small>{/if}</td><td></td>{#if split}{#each cols as u (u.id)}<td class="r per">{s.fund.has(u.id) ? formatEur(s.fund.get(u.id)!) : '—'}</td>{/each}{/if}<td class="r">{formatEur(fund)}</td></tr>{/if}
		</tbody>
	</table>
	<table class="acc">
		<tbody>
			<tr><td>Лична сметка към {dateBg(lastDayOf(addMonths(month, -1)))}</td><td class="r">{formatEur(s.opening, { sign: true })}</td></tr>
			{#each s.payments as p (p.id)}<tr><td>Платено на {dateBg(p.date)}, разписка № {p.receipt}{many ? `, ${low(unitFull(s.units.find((u) => u.id === p.unitId)!))}` : ''}</td><td class="r">{formatEur(p.amount, { sign: true })}</td></tr>{/each}
			{#if s.charged}<tr><td>Дял за {monthLabel(month)}</td><td class="r">{formatEur(-s.charged)}</td></tr>{/if}
			{#if s.moved}<tr><td>Остава на бившия собственик</td><td class="r">{formatEur(s.moved, { sign: true })}</td></tr>{/if}
			<tr class="total"><td>Лична сметка към {dateBg(lastDayOf(month))}</td><td class={['r', s.closing < 0 && 'due']}>{formatEur(s.closing, { sign: true })}</td></tr>
		</tbody>
	</table>
	<p class="foot">{s.closing < 0 ? `Дължите ${formatEur(-s.closing)}.` : s.closing > 0 ? `Платили сте напред ${formatEur(s.closing)}.` : 'Сметката е платена.'} В касата на входа: {formatEur(report.cash.end)}{report.fund ? `, от тях във фонд „Ремонт“ ${formatEur(report.fund.end)}` : ''}.</p>
	{#if payOn(book)}<div class="how"><strong>{t.pay.howTo}</strong><PayInfo {book} units={s.units} amount={Math.max(0, -s.closing)} small /></div>{/if}
</article>

<style>
	.st {
		width: 100%;
		max-width: 640px;
		padding: 22px;
		border: 1px solid var(--line);
		border-radius: var(--radius-md);
		background: #fff;
		color: var(--ink);
		font-size: 0.875rem;
		break-inside: avoid;
	}
	header {
		display: flex;
		justify-content: space-between;
		gap: 16px;
		font-size: 0.8125rem;
	}
	h3 {
		margin: 12px 0 4px;
		font-size: 1.25rem;
	}
	table {
		width: 100%;
		margin-top: 10px;
		border-collapse: collapse;
	}
	th {
		text-align: left;
		font-size: 0.8125rem;
		color: var(--primary);
		border-bottom: 2px solid var(--primary);
	}
	th,
	td {
		padding: 5px 0;
		vertical-align: top;
	}
	td {
		border-top: 1px solid var(--line);
	}
	.r {
		padding-left: 12px;
		text-align: right;
		white-space: nowrap;
		font-variant-numeric: tabular-nums;
	}
	header .r {
		white-space: normal;
	}
	small {
		color: var(--muted);
	}
	.whose {
		display: none;
	}
	@media screen and (max-width: 640px) {
		.per {
			display: none;
		}
		.whose {
			display: block;
			color: var(--muted);
		}
	}
	.total td {
		font-weight: 700;
		font-size: 1rem;
		border-top: 2px solid var(--ink);
	}
	.foot {
		margin: 10px 0 0;
		font-size: 0.8125rem;
	}
	.how {
		display: grid;
		gap: 8px;
		margin-top: 12px;
		padding-top: 10px;
		border-top: 1px solid var(--line);
	}
	@media print {
		.st {
			max-width: none;
			margin-bottom: 8mm;
			padding: 0 0 8mm;
			border: 0;
			border-bottom: 1px dashed #999;
			border-radius: 0;
			font-size: 10.5pt;
		}
	}
</style>
