<script lang="ts">
	import type { Merge } from '../../import/merge.ts';
	import type { Row } from '../../import/draft.ts';
	import { t } from '../../texts/index.ts';
	import { context, rowName, say } from './fields.ts';
	import type { Review } from './state.svelte.ts';

	let { r, merged }: { r: Review; merged: Merge } = $props();
	const c = $derived(context(r.view));
	const rows = $derived((['Обекти', 'Разходи', 'Плащания'] as const).flatMap((s) => r.view.rows[s]).filter((x) => !x.gone && x.id && merged.rows.has(x.id)).map((x) => ({ x, s: merged.rows.get(x.id!)! })));
	const fresh = $derived(rows.filter((y) => y.s.state === 'new'));
	const changed = $derived(rows.filter((y) => y.s.state === 'changed'));
	const same = $derived(rows.length - fresh.length - changed.length);
	const issues = $derived(r.flags.filter((f) => f.level !== 'info' && !f.row));
	const nameOf = (x: Row) => rowName(c, x);
</script>

<section class="card stack">
	<p>{t.review.changesLead(merged.book.settings.name)}</p>
	{#if issues.length}<div class={issues.some((f) => f.level === 'error') ? 'notice err' : 'notice warn'}><ul>{#each issues as f (f.id)}<li>{say(f.text)}</li>{/each}</ul></div>{/if}
	<dl class="news">
		{#each Object.entries(t.into.counts) as [k, label] (k)}<div><dt>{label}</dt><dd>{merged.count[k as keyof typeof t.into.counts]}</dd></div>{/each}
	</dl>
	{#if merged.settings.length || changed.length}
		<div>
			<h3>{t.review.changedOnes}</h3>
			<ul>
				{#each merged.settings as x (x.what)}<li>{t.review.change(x.what, x.from, x.to)}</li>{/each}
				{#each changed as { x, s } (x.key + x.sheet)}<li><strong>{nameOf(x)}</strong>: {s.changes.map((y) => t.review.change(y.what, y.from, y.to)).join('; ')}</li>{/each}
			</ul>
		</div>
	{/if}
	{#if fresh.length}
		<details open={fresh.length <= 30}><summary><strong>{t.review.newOnes} ({fresh.length})</strong></summary><ul>{#each fresh as { x } (x.key + x.sheet)}<li>{nameOf(x)}</li>{/each}</ul></details>
	{/if}
	{#if same}<p class="muted">{t.review.stays(same)}</p>{/if}
	{#if merged.items.length}<details><summary class="small">{t.into.list(merged.items.length)}</summary><ul class="small">{#each merged.items as x, n (n)}<li>{x.text}</li>{/each}</ul></details>{:else}<p class="notice">{t.into.nothing}</p>{/if}
	<p class="muted small">{t.into.after}</p>
</section>

<style>
	h3 {
		margin: 0;
		font-size: 0.9375rem;
	}
	p {
		margin: 0;
	}
	ul {
		max-height: 420px;
		overflow: auto;
		margin: 6px 0 0;
		padding-left: 18px;
		display: grid;
		gap: 4px;
		overflow-wrap: anywhere;
	}
	summary {
		cursor: pointer;
	}
	dl {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
		gap: 12px;
		margin: 0;
	}
	dt {
		font-size: 0.8125rem;
		color: var(--muted);
	}
	dd {
		margin: 2px 0 0;
		font-size: 1.25rem;
		font-weight: 600;
		font-variant-numeric: tabular-nums;
	}
</style>
