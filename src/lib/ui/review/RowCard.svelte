<script lang="ts">
	import type { Draft, Row } from '../../import/draft.ts';
	import type { Flag } from '../../import/doubts.ts';
	import type { RowState } from '../../import/merge.ts';
	import { t } from '../../texts/index.ts';
	import Cell from './Cell.svelte';
	import { say, type Line } from './fields.ts';

	interface Props {
		line: Line;
		/** Ширините на колоните на компютър. */
		cols: string;
		open: boolean;
		flags: Flag[];
		state?: RowState;
		/** Какво пише за произхода на реда. */
		origin: string;
		picking: boolean;
		picked: boolean;
		/** Само за имотите: крайната сметка е и отделна колона. */
		end?: boolean;
		ontoggle: () => void;
		onpick: () => void;
		onset: (d: Draft) => void;
		ondrop: (r: Row) => void;
		onback: () => void;
		onright: (f: Flag) => void;
		onfree?: () => void;
		ontake: () => void;
	}
	let { line, cols, open, flags, state: news, origin, picking, picked, end = false, ontoggle, onpick, onset, ondrop, onback, onright, onfree, ontake }: Props = $props();
	const r = $derived(line.row);
	const bad = $derived(flags.some((f) => f.level === 'error'));
</script>

<li class={['r', open && 'open', r.gone && 'gone', bad ? 'bad' : flags.length > 0 && 'doubt']} id="r-{r.sheet}-{r.key}" style:--cols={cols}>
	{#if r.gone}
		<div class="spread">
			<span><strong>{line.title}</strong> <span class="muted small">{line.sub} {line.amount}</span></span>
			<button type="button" class="btn small" onclick={onback}>{t.review.back}</button>
		</div>
	{:else}
		<div class="top">
			{#if picking}<input class="pick" type="checkbox" checked={picked} onchange={onpick} aria-label="{t.review.pick}: {line.title}" />{/if}
			<button type="button" class="sum" aria-expanded={open} onclick={ontoggle}>
				<span class="who"><strong>{line.title}</strong><span class="muted small">{line.sub}</span></span>
				<span class={['num', line.due && 'due']}>{line.amount}</span>
				<span class="arrow" aria-hidden="true">{open ? '▴' : '▾'}</span>
			</button>
			<div class="main">
				{#each line.main as f (f.label)}<Cell field={f} of={line.title} {onset} />{/each}
				{#if end}<span class={['end num', line.due && 'due']}><span class="l">{t.review.label.end}</span>{line.amount}</span>{/if}
				<span class="wide-only">
					<button type="button" class="btn small" aria-expanded={open} aria-label="{open ? t.review.less : t.review.more}: {line.title}" onclick={ontoggle}>{open ? t.review.less : t.review.more}</button>
					<button type="button" class="btn small x" aria-label="{t.review.drop}: {line.title}" title={t.review.drop} onclick={() => ondrop(r)}>✕</button>
				</span>
			</div>
		</div>
		{#each flags as f (f.id)}
			<p class={['flag small', f.level === 'error' ? 'due' : 'warn']}><span>! {say(f.text)}</span>{#if f.level === 'warn'}<button type="button" class="btn small" onclick={() => onright(f)}>{t.review.right}</button>{/if}</p>
		{/each}
		{#if news && news.changes.length}
			<p class="flag small"><span>{news.state === 'same' ? t.review.differs : t.review.will} {news.changes.map((c) => (news.state === 'same' ? t.review.gap(c.what, c.from, c.to) : t.review.change(c.what, c.from, c.to))).join('; ')}</span>{#if news.state === 'same'}<button type="button" class="btn small" onclick={ontake}>{t.review.take}</button>{/if}</p>
		{:else if news && news.state === 'new'}<p class="flag small"><span class="badge">{t.review.state.new}</span></p>{/if}
		{#if open}
			<div class="rest">
				{#each line.groups as g, i (g.row ? `${g.row.sheet}${g.row.key}` : i)}
					{#if g.title}
						<div class="spread sub">
							<strong class="small">{g.title}</strong>
							<span class="row">
								{#if g.main}<button type="button" class="btn small" onclick={() => onset(g.main!())}>{t.review.main}</button>{/if}
								{#if g.row}<button type="button" class="btn small" onclick={() => ondrop(g.row!)}>{t.review.drop}</button>{/if}
							</span>
						</div>
					{/if}
					{#if g.fields.length}<div class="grid">{#each g.fields as f (f.label)}<Cell field={f} of={line.title} {onset} />{/each}</div>{/if}
				{/each}
				<div class="spread">
					<span class="muted small">{origin}</span>
					<span class="row">
						{#if onfree}<button type="button" class="btn small" onclick={onfree}>{t.review.add.free}</button>{/if}
						<button type="button" class="btn small danger" onclick={() => ondrop(r)}>{t.review.drop}</button>
					</span>
				</div>
			</div>
		{/if}
	{/if}
</li>

<style>
	.r {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 8px;
		padding: 10px 12px;
		border-top: 1px solid var(--line);
		scroll-margin-top: 90px;
	}
	.r.doubt {
		box-shadow: inset 3px 0 0 var(--accent);
	}
	.r.bad {
		box-shadow: inset 3px 0 0 var(--due);
	}
	.r.open {
		background: var(--bg);
	}
	.gone strong {
		text-decoration: line-through;
		font-weight: 500;
	}
	.top {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 10px;
	}
	.top:has(.pick) {
		grid-template-columns: auto minmax(0, 1fr);
		align-items: center;
	}
	.pick {
		width: 20px;
		height: 20px;
	}
	.main :global(.l),
	.end .l {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
	.main {
		position: relative;
		display: grid;
		grid-template-columns: var(--cols);
		align-items: start;
		gap: 8px;
	}
	.wide-only {
		display: flex;
		gap: 4px;
		margin-top: 4px;
	}
	.wide-only .btn {
		padding-inline: 8px;
	}
	.x {
		color: var(--due);
	}
	.end {
		padding-top: 9px;
		font-size: 0.9375rem;
		font-weight: 600;
		text-align: right;
		white-space: nowrap;
	}
	.sum {
		display: none;
	}
	.flag {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px 10px;
		margin: 0;
	}
	.flag.warn {
		color: #8a4b0f;
	}
	.flag > span {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.rest {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 12px;
	}
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
		gap: 10px 12px;
	}
	.sub {
		padding-top: 8px;
		border-top: 1px dashed var(--line);
	}
	@media (max-width: 859px) {
		.sum {
			display: grid;
			grid-template-columns: minmax(0, 1fr) auto auto;
			align-items: center;
			gap: 10px;
			width: 100%;
			padding: 4px 0;
			border: 0;
			background: none;
			font: inherit;
			color: inherit;
			text-align: left;
			cursor: pointer;
		}
		.sum .num {
			font-weight: 600;
			white-space: nowrap;
		}
		.who {
			display: grid;
			gap: 2px;
			min-width: 0;
			overflow-wrap: anywhere;
		}
		.arrow {
			color: var(--muted);
		}
		.wide-only,
		.end {
			display: none;
		}
		.main {
			display: none;
			grid-column: 1 / -1;
		}
		.open .main {
			display: grid;
			grid-template-columns: repeat(auto-fill, minmax(130px, 1fr));
			gap: 10px 12px;
		}
		.main :global(.l) {
			position: static;
			width: auto;
			height: auto;
			clip-path: none;
		}
		.grid {
			grid-template-columns: repeat(auto-fill, minmax(130px, 1fr));
		}
	}
</style>
