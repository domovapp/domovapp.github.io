<script lang="ts">
	import { resolve } from '$app/paths';
	import { ownerAccounts, type Account } from '../core/ledger.ts';
	import { formatEur } from '../core/money.ts';
	import type { Book, Charge } from '../core/types.ts';
	import { unitName } from './labels.ts';

	interface Props {
		book: Book;
		accounts: Map<string, Account>;
		charges: Charge[];
		unitId: string;
	}
	let { book, accounts, charges, unitId }: Props = $props();

	const group = $derived(ownerAccounts(book, accounts).find((g) => g.unitIds.includes(unitId)));
	const units = $derived((group?.unitIds ?? []).map((id) => book.units.find((u) => u.id === id)!));
	const years = $derived([...new Set(charges.map((c) => c.month.slice(0, 4)))].sort().reverse());
	let year = $state('all');

	/** За всеки имот: колко е платено по категории (ток, почистване, фонд…). */
	const rows = $derived.by(() => {
		const names = new Map(book.categories.map((c) => [c.id, c.name]));
		const out = new Map<string, Map<string, number>>();
		for (const c of charges) {
			if (!group?.unitIds.includes(c.unitId) || (year !== 'all' && !c.month.startsWith(year))) continue;
			const name = c.source === 'fund' ? 'Фонд „Ремонт“' : (names.get(c.categoryId ?? '') ?? 'Друго');
			const row = out.get(name) ?? new Map<string, number>();
			row.set(c.unitId, (row.get(c.unitId) ?? 0) + c.amount);
			out.set(name, row);
		}
		return [...out.entries()];
	});
	const sum = (row: Map<string, number>) => [...row.values()].reduce((s, v) => s + v, 0);
	const column = (id: string) => rows.reduce((s, [, r]) => s + (r.get(id) ?? 0), 0);
</script>

{#if group && units.length > 1}
	<div class="spread">
		<p>
			Обща сметка: <strong class={['num', group.owes ? 'due' : 'ok']}>{formatEur(group.balance, { sign: true })}</strong>
			<span class="muted small">Парите се гледат общо за имотите на собственика.</span>
		</p>
		{#if years.length > 1}
			<select class="inp" bind:value={year} aria-label="Година"><option value="all">Всички години</option>{#each years as y (y)}<option value={y}>{y}</option>{/each}</select>
		{/if}
	</div>
	<div class="tbl-wrap">
		<table class="tbl">
			<thead><tr><th>За какво</th>{#each units as u (u.id)}<th class="r">{#if u.id === unitId}{unitName(u)}{:else}<a href="{resolve('/app/unit')}?id={u.id}">{unitName(u)}</a>{/if}</th>{/each}<th class="r">Общо</th></tr></thead>
			<tbody>
				{#each rows as [name, row] (name)}
					<tr><td>{name}</td>{#each units as u (u.id)}<td class="r">{row.has(u.id) ? formatEur(row.get(u.id)!) : '—'}</td>{/each}<td class="r">{formatEur(sum(row))}</td></tr>
				{/each}
				<tr class="total"><td>Дял общо</td>{#each units as u (u.id)}<td class="r">{formatEur(column(u.id))}</td>{/each}<td class="r">{formatEur(units.reduce((s, u) => s + column(u.id), 0))}</td></tr>
				<tr><td>Сметка на имота</td>{#each units as u (u.id)}<td class="r">{formatEur(accounts.get(u.id)!.balance, { sign: true })}</td>{/each}<td class="r">{formatEur(group.balance, { sign: true })}</td></tr>
			</tbody>
		</table>
	</div>
{/if}

<style>
	p {
		margin: 0;
	}
	a {
		color: var(--primary);
	}
	.total td {
		font-weight: 700;
	}
</style>
