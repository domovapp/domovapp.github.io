<script lang="ts">
	import { formatEur } from '../core/money.ts';
	import type { MonthReport as Report } from '../core/report.ts';
	import type { ResidentView } from '../core/resident.ts';
	import type { SummaryTable as Year } from '../core/table.ts';
	import type { Book } from '../core/types.ts';
	import { t } from '../texts/index.ts';
	import { archive, kindName, search, type Group, type Item } from './archive.ts';
	import FileLinks from './FileLinks.svelte';
	import { dateBg } from './labels.ts';
	import MeetCard from './MeetCard.svelte';
	import MonthReport from './MonthReport.svelte';
	import PollResult from './PollResult.svelte';
	import { printNode } from './print.ts';
	import Receipt from './Receipt.svelte';
	import SummaryTable from './SummaryTable.svelte';

	interface Props {
		v: ResidentView;
		/** Книгата, от която са файловете, и откъде се взимат. */
		id: string;
		root: 'home' | 'books';
		today: string;
		month: (m: string) => Promise<Report>;
		year: (y: string) => Promise<Year>;
	}
	let { v, id, root, today, month, year }: Props = $props();
	const a = t.docs.archive;
	const PAGE = 30;
	let q = $state('');
	let group = $state<Group>('all');
	let y = $state('');
	let shown = $state(PAGE);
	let open = $state('');
	let err = $state('');
	let report = $state.raw<Report | null>(null);
	let whole = $state.raw<Year | null>(null);
	let sheet = $state<{ element: () => HTMLElement | undefined }>();

	const all = $derived(archive(v, today));
	const list = $derived(search(all, q, group, y));
	const years = $derived([...new Set(all.map((x) => x.date.slice(0, 4)))].sort().reverse());
	const groups = $derived((Object.keys(a.groups) as Group[]).filter((g) => g === 'all' || all.some((x) => x.group === g)));
	const doc = (x: Item) => v.docs.find((d) => d.id === x.id);

	async function toggle(x: Item) {
		err = '';
		if (open === x.key) return void (open = '');
		report = whole = null;
		open = x.key;
		try {
			if (x.kind === 'month') {
				const r = await month(x.id);
				if (open === x.key) report = r;
			} else if (x.kind === 'year') {
				const r = await year(x.id);
				if (open === x.key) whole = r;
			}
		} catch (e) {
			err = (e as Error).message;
		}
	}
	const print = () => {
		const el = sheet?.element();
		if (el) printNode(el);
	};
	const narrow = () => {
		shown = PAGE;
		open = '';
	};
</script>

<section class="stack">
	<p class="muted">{a.lead}</p>
	<input class="inp find" type="search" bind:value={q} oninput={narrow} placeholder={a.find} aria-label={a.find} />
	<div class="row">
		{#each groups as g (g)}<button class={['btn', 'small', group === g && 'primary']} aria-pressed={group === g} onclick={() => { group = g; narrow(); }}>{a.groups[g]}</button>{/each}
		{#if years.length > 1}<select class="inp" bind:value={y} onchange={narrow} aria-label={a.year}><option value="">{a.years}</option>{#each years as x (x)}<option value={x}>{x} г.</option>{/each}</select>{/if}
	</div>
	{#if list.length}
		<ul>
			{#each list.slice(0, shown) as x (x.key)}
				<li class="card">
					<button class="head" aria-expanded={open === x.key} onclick={() => toggle(x)}><span><strong>{x.title}</strong><small>{kindName(x.kind)}{x.kind === 'year' || x.kind === 'month' ? '' : `, ${dateBg(x.date)}`}</small></span><span class="sign" aria-hidden="true">{open === x.key ? '−' : '+'}</span></button>
					{#if open === x.key}
						<div class="stack body">
							{#if err}<p class="notice err" role="alert">{err}</p>{/if}
							{#if x.kind === 'month'}
								{#if report}<div><button class="btn small" onclick={print}>{a.print}</button></div><MonthReport bind:this={sheet} book={v.book} {report} full={false} />{:else if !err}<p class="muted">{t.login.loading}</p>{/if}
							{:else if x.kind === 'year'}
								{#if whole}
									<dl class="sum">
										<div class="edge"><dt>{a.start}</dt><dd class="num">{formatEur(whole.start.total)}</dd></div>
										{#each whole.income as r (r.label)}<div><dt>{r.label}</dt><dd class="num">+{formatEur(r.total)}</dd></div>{/each}
										{#each whole.expenses as r (r.label)}<div><dt>{r.label}</dt><dd class="num">−{formatEur(r.total)}</dd></div>{/each}
										{#if whole.notPaid.total}<div><dt>{whole.notPaid.label}</dt><dd class="num">+{formatEur(whole.notPaid.total)}</dd></div>{/if}
										{#if whole.earlier.total}<div><dt>{whole.earlier.label}</dt><dd class="num">−{formatEur(whole.earlier.total)}</dd></div>{/if}
										<div class="edge"><dt>{a.end}</dt><dd class="num">{formatEur(whole.end.total)}</dd></div>
									</dl>
									<div><button class="btn small" onclick={print}>{a.print}</button></div>
									<details><summary>{a.byMonths}</summary><SummaryTable bind:this={sheet} book={v.book as Book} t={whole} /></details>
								{:else if !err}<p class="muted">{t.login.loading}</p>{/if}
							{:else if x.kind === 'assembly'}
								{#each v.assemblies.filter((m) => m.a.id === x.id) as m (m.a.id)}<MeetCard v={m} book={v.book} {today} />{/each}
							{:else if x.kind === 'ruling'}
								<p class="txt">{v.rulings.find((r) => r.id === x.id)?.text ?? x.title}</p>
							{:else if x.kind === 'poll'}
								{#each v.polls.filter((p) => p.poll.id === x.id) as p (p.poll.id)}{#if p.poll.text}<p class="txt">{p.poll.text}</p>{/if}{#if p.count}<PollResult count={p.count} ideal={p.ideal} total={p.total} />{/if}<p class="small">{t.news.voted(p.voted, p.total)}. {t.news.notAssembly}</p>{/each}
							{:else if x.kind === 'receipt'}
								<Receipt book={v.book as Book} lines={x.lines!} own />
							{:else if doc(x)}
								{#if doc(x)!.until}<p class="muted small">{doc(x)!.until! < today ? t.docs.over(dateBg(doc(x)!.until!)) : t.docs.valid(dateBg(doc(x)!.until!))}</p>{/if}
								<FileLinks book={id} files={doc(x)!.files} title={x.title} {root} />
							{/if}
						</div>
					{/if}
				</li>
			{/each}
		</ul>
		{#if list.length > shown}<div><button class="btn" onclick={() => (shown += PAGE)}>{a.more(Math.min(PAGE, list.length - shown))}</button></div>{/if}
	{:else}<p class="muted" role="status">{all.length ? a.nothing : a.empty}</p>{/if}
</section>

<style>
	p {
		margin: 0;
	}
	.find {
		width: 100%;
		min-height: 52px;
		font-size: 1.0625rem;
	}
	ul {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 8px;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	li {
		padding: 0;
	}
	.head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		width: 100%;
		min-height: 60px;
		padding: 12px 18px;
		border: 0;
		border-radius: inherit;
		background: none;
		color: inherit;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	.head > span:first-child {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	small {
		display: block;
		color: var(--muted);
	}
	.sign {
		flex: none;
		font-size: 1.5rem;
		line-height: 1;
		color: var(--primary);
	}
	.body {
		padding: 4px 18px 18px;
	}
	.txt {
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	.sum {
		margin: 0;
	}
	.sum div {
		display: flex;
		justify-content: space-between;
		gap: 14px;
		padding: 7px 0;
		border-top: 1px solid var(--line);
	}
	.sum .edge {
		font-weight: 700;
	}
	.sum dt {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.sum dd {
		margin: 0;
		white-space: nowrap;
	}
	summary {
		padding: 6px 0;
		cursor: pointer;
	}
</style>
