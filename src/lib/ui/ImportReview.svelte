<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { accounts, cashOnHand, chargesNow, fundState, hasFund, unpaidExpenses } from '../core/ledger.ts';
	import { formatEur } from '../core/money.ts';
	import { monthLabel } from '../core/months.ts';
	import { newId } from '../core/ops.ts';
	import { toEntries } from '../core/setup.ts';
	import type { ImportResult, Issue, Level } from '../import/importer.ts';
	import { createBook } from '../store/book.svelte.ts';
	import { SERVER } from '../store/remote.ts';
	import { t } from '../texts/index.ts';
	import { entranceName, STATUS_SIGN, STATUS_TEXT, todayIso, unitName } from './labels.ts';

	interface Note {
		level: Level;
		where: string;
		text: string;
	}
	interface Props {
		result: ImportResult;
		/** Номерът на стъпката „Проверка“. */
		step: number;
		/** Бележки извън проверките на книгата. */
		notes?: Note[];
		/** Къде е бележката, с думи. */
		where?: (i: Issue) => string;
		fix?: string;
	}
	let { result, step, notes = [], where = (i) => `${i.sheet}${i.row ? `, ред ${i.row}` : ''}`, fix = 'Поправете файла и го отворете пак.' }: Props = $props();

	const SHOW = 20;
	const LEVELS: Array<{ id: Level; title: string; css: string }> = [
		{ id: 'error', title: 'За поправяне', css: 'notice err' },
		{ id: 'warn', title: 'Проверете', css: 'notice warn' },
		{ id: 'info', title: 'За сведение', css: 'notice' }
	];
	let error = $state('');
	let busy = $state(false);
	let all = $state<Record<Level, boolean>>({ error: false, warn: false, info: false });

	const list = $derived<Note[]>([...notes, ...result.issues.map((i) => ({ level: i.level, where: where(i), text: i.text }))]);
	const groups = $derived(LEVELS.map((l) => ({ ...l, items: list.filter((i) => i.level === l.id) })).filter((g) => g.items.length));
	const errors = $derived(list.filter((i) => i.level === 'error').length);

	const view = $derived.by(() => {
		const book = result.book;
		if (!book || errors) return null;
		const month = [todayIso().slice(0, 7), book.settings.startMonth].sort()[1];
		const byUnit = accounts(book, chargesNow(book));
		const entrance = new Map(book.entrances.map((e) => [e.id, e.name]));
		return {
			book,
			month,
			many: book.entrances.length > 1,
			cash: cashOnHand(book),
			fund: hasFund(book) ? fundState(book, byUnit).inHand : null,
			spent: book.expenses.reduce((s, e) => s + e.amount, 0),
			unpaid: unpaidExpenses(book).reduce((s, e) => s + e.amount, 0),
			paid: book.payments.reduce((s, p) => s + p.amount, 0),
			rows: book.units.map((u) => ({ u, a: byUnit.get(u.id)!, entrance: entrance.get(u.entranceId) }))
		};
	});

	async function save() {
		if (!view || busy) return;
		busy = true;
		try {
			await createBook(newId('es'), view.book.settings.name, toEntries(result.items));
			goto(resolve('/app'));
		} catch (e) {
			error = SERVER ? (e as Error).message : 'Записът не успя. Браузърът може да е в частен режим или без свободно място.';
			busy = false;
		}
	}
</script>

<section class="card stack">
	<h2>{step}. Проверка</h2>
	<p role="status">
		{#if errors}
			<strong class="due">! {errors === 1 ? 'Има 1 грешка.' : `Има ${errors} грешки.`}</strong> {fix} Нищо не е записано.
		{:else}
			<strong class="ok">✓ Данните могат да се внесат.</strong> {groups.some((g) => g.id === 'warn') ? 'Първо вижте бележките.' : ''}
		{/if}
	</p>
	{#each groups as g (g.id)}
		<div class={g.css}>
			<strong>{g.title} ({g.items.length})</strong>
			<ul>
				{#each all[g.id] ? g.items : g.items.slice(0, SHOW) as i, n (n)}
					<li>{#if i.where}<span class="where">{i.where}:</span>{' '}{/if}{i.text}</li>
				{/each}
			</ul>
			{#if g.items.length > SHOW && !all[g.id]}<button class="btn small" onclick={() => (all[g.id] = true)}>Покажи всички {g.items.length}</button>{/if}
		</div>
	{/each}
</section>

{#if view}
	<section class="card stack">
		<h2>{step + 1}. Преглед</h2>
		<p class="muted small">Така ще изглежда „{view.book.settings.name}“ към края на месеца ({monthLabel(view.month)}). Сравнете със старите си записки.</p>
		<dl>
			<div><dt>Имоти</dt><dd>{view.book.units.length}</dd></div>
			<div><dt>Разходи ({view.book.expenses.length})</dt><dd>{formatEur(view.spent)}</dd></div>
			{#if view.unpaid}<div><dt>От тях неплатени</dt><dd>{formatEur(view.unpaid)}</dd></div>{/if}
			<div><dt>Плащания ({view.book.payments.length})</dt><dd>{formatEur(view.paid)}</dd></div>
			<div><dt>Каса</dt><dd class={view.cash < 0 ? 'due' : ''}>{formatEur(view.cash)}</dd></div>
			{#if view.fund !== null}<div><dt>Фонд „Ремонт“</dt><dd class={view.fund < 0 ? 'due' : ''}>{formatEur(view.fund)}</dd></div>{/if}
		</dl>
		<div class="tbl-wrap units">
			<table class="tbl">
				<thead><tr><th>Имот</th><th class="r">Лична сметка</th><th></th><th class="r">Отпреди</th><th class="r">Платено</th><th class="r">Дял от разходите</th>{#if view.fund !== null}<th class="r">Фонд</th>{/if}</tr></thead>
				<tbody>
					{#each view.rows as { u, a, entrance } (u.id)}
						<tr>
							<td><strong>{unitName(u)}</strong>{#if view.many}<span class="muted small">{` ${entranceName({ name: entrance ?? '' })}`}</span>{/if}</td>
							<td class={['r', a.balance < 0 && 'due']}><strong>{formatEur(a.balance, { sign: true })}</strong></td>
							<td><span class={['badge', a.status]}>{STATUS_SIGN[a.status]} {STATUS_TEXT[a.status]}</span></td>
							<td class="r">{formatEur(a.opening)}</td>
							<td class="r">{formatEur(a.paid)}</td>
							<td class="r">{formatEur(a.charged)}</td>
							{#if view.fund !== null}<td class="r">{formatEur(a.fund)}</td>{/if}
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
		<p class="muted small">{t.place.others}</p>
		{#if error}<p class="notice err" role="alert">{error}</p>{/if}
		<div class="row"><button class="btn primary" onclick={save} disabled={busy}>Внеси {view.book.units.length} имота</button><a class="btn" href={resolve('/start')}>Отказ</a></div>
	</section>
{/if}

<style>
	h2 {
		margin: 0;
		font-size: 1.125rem;
	}
	p {
		margin: 0;
	}
	.notice ul {
		margin: 6px 0;
		padding-left: 18px;
		display: grid;
		gap: 4px;
	}
	.where {
		font-weight: 600;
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
	.units {
		max-height: 460px;
		overflow: auto;
	}
	.units th {
		position: sticky;
		top: 0;
		background: var(--card);
	}
	.units td {
		white-space: nowrap;
	}
</style>
