<script lang="ts">
	import { page } from '$app/state';
	import { annualStatus, fundIsSeparate, splitForOwner } from '#lib/core/ledger.ts';
	import { formatEur, parseEur } from '#lib/core/money.ts';
	import { monthOf } from '#lib/core/months.ts';
	import { holderOrFirst, holdersOf, isLocked, newId, nextReceipt, type Op } from '#lib/core/ops.ts';
	import { INCOME } from '#lib/core/report.ts';
	import type { Income, IncomeKind, Payment, Transfer } from '#lib/core/types.ts';
	import { store } from '#lib/store/book.svelte.ts';
	import { role } from '#lib/store/role.svelte.ts';
	import { t } from '#lib/texts/index.ts';
	import FixForm from '#lib/ui/FixForm.svelte';
	import { cap, dateBg, entranceName, entrancesOf, eurInput, low, todayIso, unitDoc, unitLabel, unitName } from '#lib/ui/labels.ts';
	import Receipt from '#lib/ui/Receipt.svelte';
	import { askText } from '#lib/ui/ask.ts';

	const book = $derived(store.book!);
	const s = $derived(store.sum!);
	const holders = $derived(holdersOf(book.settings));
	const holderName = (id?: string) => holders.find((h) => h.id === holderOrFirst(book.settings, id))?.name ?? '';

	// Ново плащане: един или няколко имота на една разписка (RG-22).
	interface Line {
		unitId: string;
		amount: string;
		forFund: boolean;
	}
	const blank = (unitId = ''): Line => ({ unitId, amount: '', forFund: false });
	let lines = $state<Line[]>([blank(page.url.searchParams.get('unit') ?? '')]);
	const separate = $derived(fundIsSeparate(book));
	let date = $state(todayIso());
	let method = $state<'cash' | 'bank'>('cash');
	let holder = $state('');
	/** По банка парите са в сметката, а в брой — при човек. */
	function setMethod(v: 'cash' | 'bank') {
		method = v;
		const fits = holders.filter((h) => !!h.bank === (v === 'bank'));
		if (fits.length && !fits.some((h) => h.id === (holder || holders[0].id))) holder = fits[0].id;
	}
	let note = $state('');
	let err = $state('');
	/** Коя разписка е отворена. */
	let shown = $state<number | null>(null);
	const receipt = $derived(shown === null ? [] : book.payments.filter((p) => p.receipt === shown));
	let q = $state('');

	const unit = (id: string) => book.units.find((u) => u.id === id);
	const label = (id: string) => {
		const u = unit(id);
		return u ? unitLabel(book, u) : '';
	};
	const year = $derived(Number(date.slice(0, 4)) || new Date().getFullYear());
	/** Наесен вноската често е вече за следващата година (RG-42). */
	let yearPick = $state<number | null>(null);
	const early = $derived(!!date && monthOf(date) < book.settings.startMonth);
	const annualYear = $derived.by(() => {
		if (yearPick) return yearPick;
		// Платено преди началото, напр. на 31 декември за книга от януари: за новата година е (RG-172).
		if (early) return Math.max(year, Number(book.settings.startMonth.slice(0, 4)));
		const u = unit(lines[0]?.unitId ?? '');
		return u && Number(date.slice(5, 7)) >= 11 && annualStatus(book, u, year, todayIso()).state === 'paid' ? year + 1 : year;
	});
	const balOf = (id: string) => s.accounts.get(id)?.balance ?? 0;
	const debtText = (id: string) => {
		const a = s.accounts.get(id);
		if (!a) return '';
		const one = (v: number, what: string) => (v < 0 ? `${what}дължи ${formatEur(-v)}` : `${what}платено, напред с ${formatEur(v)}`);
		return separate ? `${one(a.balance - a.fundBalance, 'Поддръжка: ')} · ${one(a.fundBalance, 'фонд: ')}` : one(a.balance, '').replace(/^./, (c) => c.toUpperCase());
	};
	/** Другите имоти на същия собственик (RG-33). */
	const siblings = (id: string) => {
		const owner = unit(id)?.owner;
		return owner ? book.units.filter((u) => u.owner === owner && u.id !== id) : [];
	};
	/** Разделя въведената сума между имотите на собственика. */
	function split(l: Line) {
		err = '';
		try {
			const parts = splitForOwner(book, s.accounts, l.unitId, parseEur(l.amount));
			lines = parts.map((p) => ({ unitId: p.unitId, amount: eurInput(p.amount), forFund: !!p.forFund }));
		} catch {
			err = 'Първо въведете цялата сума.';
		}
	}
	const annualText = (id: string) => {
		const u = unit(id);
		const an = u ? annualStatus(book, u, annualYear, todayIso()) : null;
		return an && an.state !== 'none' ? `Годишна вноска ${an.year}: внесени ${formatEur(an.paid)} от ${formatEur(an.expected)}` : '';
	};

	/** Плащанията, групирани по разписка; най-новите първи. */
	const receipts = $derived.by(() => {
		const map = new Map<number, Payment[]>();
		for (const p of book.payments) map.set(p.receipt, [...(map.get(p.receipt) ?? []), p]);
		return [...map.entries()]
			.sort(([a], [b]) => b - a)
			.map(([no, ps]) => ({ no, ps, total: ps.reduce((t, p) => t + p.amount, 0), reversed: ps.every((p) => p.reversed) }))
			.filter((r) => !q || String(r.no) === q.trim() || r.ps.some((p) => label(p.unitId).toLowerCase().includes(q.trim().toLowerCase())));
	});

	async function add(e: SubmitEvent) {
		e.preventDefault();
		err = '';
		shown = null;
		const filled = lines.filter((l) => l.unitId || l.amount);
		if (!filled.length || filled.some((l) => !l.unitId)) return (err = 'Изберете имот на всеки ред.');
		if (new Set(filled.map((l) => `${l.unitId}|${l.forFund}`)).size !== filled.length) return (err = 'Един имот е избран два пъти.');
		const no = nextReceipt(book);
		const h = holders.length > 1 ? holder || holders[0].id : undefined;
		const recs: Payment[] = [];
		try {
			for (const l of filled) recs.push({ id: newId('p'), unitId: l.unitId, date, amount: parseEur(l.amount), method, note: note.trim() || undefined, receipt: no, holder: h, forFund: (separate && l.forFund) || undefined, forYear: book.settings.annual && annualYear !== Number(date.slice(0, 4)) ? annualYear : undefined });
		} catch (x) {
			return (err = (x as Error).message);
		}
		const res = await store.run(
			recs.map((r) => ({ op: { t: 'put', c: 'payments', r } as Op, text: `Плащане № ${no}: ${low(label(r.unitId))}, ${formatEur(r.amount)}${r.forFund ? ' за фонда' : ''}${r.forYear ? `, за ${r.forYear} г.` : ''}${h ? `, прибрал ${holderName(h)}` : ''}` }))
		);
		if (res) return (err = res);
		shown = no;
		lines = [blank()];
		yearPick = null;
		note = '';
	}

	/** Разписката, която се поправя на място. */
	let fixing = $state<number | null>(null);
	let fixed = $state('');
	async function reverse(no: number, ps: Payment[]) {
		const open = ps.filter((p) => !p.reversed);
		const reason = await askText(`Сторно на разписка № ${no} (${formatEur(open.reduce((t, p) => t + p.amount, 0))}). Причина:`);
		if (!reason) return;
		const at = new Date().toISOString();
		const res = await store.run(open.map((p) => ({ op: { t: 'reverse', id: p.id, reason, at } as Op, text: `Сторно на разписка № ${no}, ${low(label(p.unitId))}: ${reason}` })));
		if (res) err = res;
	}

	// Приход, който не е вноска на имот (RG-51)
	let iKind = $state<IncomeKind>('rent');
	let iAmount = $state('');
	let iDate = $state(todayIso());
	let iHolder = $state('');
	let iFund = $state(false);
	let iNote = $state('');
	let iErr = $state('');
	async function income(e: SubmitEvent) {
		e.preventDefault();
		iErr = '';
		let amount = 0;
		try {
			amount = parseEur(iAmount);
		} catch (x) {
			return (iErr = (x as Error).message);
		}
		const r: Income = { id: newId('i'), date: iDate, kind: iKind, amount, toFund: iFund || undefined, holder: holders.length > 1 ? iHolder || holders[0].id : undefined, note: iNote.trim() || undefined };
		const res = await store.run([{ op: { t: 'put', c: 'incomes', r }, text: `${INCOME[iKind]}: ${formatEur(amount)}${iFund ? ' във фонд „Ремонт“' : ''}${r.note ? ` (${r.note})` : ''}` }]);
		if (res) return (iErr = res);
		iAmount = iNote = '';
	}
	async function delIncome(i: Income) {
		const reason = await askText(`Защо изтривате прихода ${formatEur(i.amount)}?`);
		if (!reason) return;
		const res = await store.run([{ op: { t: 'del', c: 'incomes', id: i.id, reason }, text: `Изтрит приход ${INCOME[i.kind].toLowerCase()} ${formatEur(i.amount)} (${reason})` }]);
		if (res) iErr = res;
	}

	// Предаване на пари между домоуправител и касиер (RG-20).
	let tFrom = $state('');
	let tTo = $state('');
	let tAmount = $state('');
	let tDate = $state(todayIso());
	let tNote = $state('');
	let tErr = $state('');
	async function transfer(e: SubmitEvent) {
		e.preventDefault();
		tErr = '';
		const from = tFrom || holders[0].id;
		const to = tTo || holders.find((h) => h.id !== from)!.id;
		let amount = 0;
		try {
			amount = parseEur(tAmount);
		} catch (x) {
			return (tErr = (x as Error).message);
		}
		const r: Transfer = { id: newId('t'), date: tDate, from, to, amount, note: tNote.trim() || undefined };
		const res = await store.run([{ op: { t: 'put', c: 'transfers', r }, text: `Предадени ${formatEur(amount)} от ${holderName(from)} на ${holderName(to)}` }]);
		if (res) return (tErr = res);
		tAmount = tNote = '';
	}
	async function delTransfer(t: Transfer) {
		const reason = await askText(`Защо изтривате предаването на ${formatEur(t.amount)}?`);
		if (!reason) return;
		const res = await store.run([{ op: { t: 'del', c: 'transfers', id: t.id, reason }, text: `Изтрито предаване ${formatEur(t.amount)} (${reason})` }]);
		if (res) tErr = res;
	}
</script>

<svelte:head><title>Плащания — Domovapp</title></svelte:head>

<div class={['grid', !store.canEdit && 'view']}>
	<section class="card stack act">
		<h1 class="title">Ново плащане</h1>
		<form class="stack" onsubmit={add}>
			{#each lines as l, i (i)}
				<div class="line">
					<div class="fields">
						<label class="field">Имот
							<select bind:value={l.unitId}>
								<option value="" disabled>Изберете имот</option>
								{#each entrancesOf(book) as en (en.id)}
									<optgroup label={book.entrances.length > 1 ? cap(entranceName(en)) : 'Имоти'}>
										{#each book.units.filter((u) => u.entranceId === en.id) as u (u.id)}
											<option value={u.id}>{unitName(u)}{u.contact?.name ? `, ${u.contact.name}` : ''} ({formatEur(s.accounts.get(u.id)?.balance ?? 0, { sign: true })})</option>
										{/each}
									</optgroup>
								{/each}
							</select>
						</label>
						<label class="field">Сума (€)<input inputmode="decimal" bind:value={l.amount} placeholder="35,00" required /></label>
						{#if separate}<label class="field">За какво<select bind:value={l.forFund}><option value={false}>Поддръжка</option><option value={true}>Фонд „Ремонт“</option></select></label>{/if}
						{#if lines.length > 1}<button type="button" class="btn small rm" onclick={() => lines.splice(i, 1)} aria-label="Махни реда">Махни</button>{/if}
					</div>
					{#if l.unitId}
						<p class="small hint">
							<span class={balOf(l.unitId) < 0 ? 'due' : 'ok'}>{debtText(l.unitId)}</span>
							{#if annualText(l.unitId)}<span class="muted"> · {annualText(l.unitId)}</span>{/if}
						</p>
						{#if lines.length === 1 && siblings(l.unitId).length}
							<p class="small hint row"><span class="muted">Собственикът има и {siblings(l.unitId).map((u) => low(label(u.id))).join(', ')}.</span><button type="button" class="btn small" onclick={() => split(l)}>Раздели сумата между имотите</button></p>
						{/if}
					{/if}
				</div>
			{/each}
			<div><button type="button" class="btn small" onclick={() => lines.push(blank())}>+ Още имот на същата разписка</button></div>
			<div class="fields">
				<label class="field">Дата<input type="date" bind:value={date} max={todayIso()} required /></label>
				<label class="field">Начин<select bind:value={() => method, setMethod}><option value="cash">В брой</option><option value="bank">По банка</option></select></label>
				{#if book.settings.annual}<label class="field">За коя година<select bind:value={() => annualYear, (v) => (yearPick = v)}>{#each [year - 1, year, year + 1] as y (y)}<option value={y}>{y}</option>{/each}</select></label>{/if}
				{#if holders.length > 1}<label class="field">Парите са при<select bind:value={() => holder || holders[0].id, (v) => (holder = v)}>{#each holders as h (h.id)}<option value={h.id}>{h.name}</option>{/each}</select></label>{/if}
			</div>
			<label class="field">Бележка<input bind:value={note} placeholder="годишна вноска {annualYear}" /></label>
			{#if early}<p class="muted small">{t.unit.early}</p>{/if}
			{#if isLocked(book, monthOf(date))}<p class="notice warn">Месецът на тази дата е приключен. Изберете дата в отворен месец.</p>{/if}
			{#if err}<p class="notice err">{err}</p>{/if}
			<div><button class="btn primary">Запиши плащането</button></div>
		</form>
		{#if receipt.length}
			<div aria-live="polite">
				<Receipt {book} lines={receipt} after={receipt[0].reversed ? '' : `Лична сметка сега: ${[...new Set(receipt.map((r) => r.unitId))].map((id) => `${unitDoc(book, unit(id)!)}: ${formatEur(s.accounts.get(id)?.balance ?? 0, { sign: true }).replace(' ', '\u00a0')}`).join('; ')}`} onclose={() => (shown = null)} />
			</div>
		{/if}
	</section>

	<div class="stack">
		<section class="card stack">
			<div class="spread"><h2>Разписки ({receipts.length})</h2><input class="inp" type="search" placeholder="№ имот или разписка" bind:value={q} aria-label="Търсене" /></div>
			{#if fixed}<p class="notice" role="status">{fixed}</p>{/if}
			{#if receipts.length}
				<div class="tbl-wrap">
					<table class="tbl">
						<thead><tr><th>№</th><th>Дата</th><th>Имот</th><th>Начин</th>{#if holders.length > 1}<th>Прибрал</th>{/if}<th class="r">Сума</th><th></th></tr></thead>
						<tbody>
							{#each receipts as r (r.no)}
								<tr class={[r.reversed && 'off']} title={r.ps[0].reversed ? `Сторно: ${r.ps[0].reversed.reason}` : (r.ps[0].note ?? '')}>
									<td><button type="button" class="link" onclick={() => (shown = r.no)} aria-label="Отвори разписка № {r.no}">{r.no}</button></td>
									<td class="nw">{dateBg(r.ps[0].date)}</td>
									<td>{[...new Set(r.ps.map((p) => label(p.unitId)))].join(', ')}</td>
									<td class="nw">{r.ps[0].method === 'cash' ? 'в брой' : 'банка'}</td>
									{#if holders.length > 1}<td>{holderName(r.ps[0].holder)}</td>{/if}
									<td class="r">{formatEur(r.total)}</td>
									<td class="nw">{#if !r.reversed && !isLocked(book, monthOf(r.ps[0].date))}<button class="btn small act" aria-expanded={fixing === r.no} onclick={() => ((err = ''), (fixing = fixing === r.no ? null : r.no))}>{t.fix.button}</button> <button class="btn small act" onclick={() => reverse(r.no, r.ps)}>Сторно</button>{/if}</td>
								</tr>
								{#if fixing === r.no && !r.reversed}
									{#each r.ps.filter((p) => !p.reversed) as p (p.id)}<tr><td colspan={holders.length > 1 ? 7 : 6}><FixForm {book} kind="payments" id={p.id} admin={role.admin} run={(items) => store.run(items)} done={(m) => { fixed = m; fixing = null; }} cancel={() => (fixing = null)} /></td></tr>{/each}
								{/if}
							{/each}
						</tbody>
					</table>
				</div>
			{:else}
				<p class="muted">Още няма плащания.</p>
			{/if}
		</section>

		<section class="card stack">
			<h2>Друг приход</h2>
			<p class="muted small">Пари, които не са вноска на имот: наем, реклама, дарение, субсидия. Влизат в касата, а не в нечия лична сметка.</p>
			<form class="stack act" onsubmit={income}>
				<div class="fields">
					<label class="field">От какво<select bind:value={iKind}>{#each Object.entries(INCOME) as [k, l] (k)}<option value={k}>{l}</option>{/each}</select></label>
					<label class="field">Сума (€)<input inputmode="decimal" bind:value={iAmount} required /></label>
					<label class="field">Дата<input type="date" bind:value={iDate} max={todayIso()} required /></label>
					{#if holders.length > 1}<label class="field">Прибрал<select bind:value={() => iHolder || holders[0].id, (v) => (iHolder = v)}>{#each holders as h (h.id)}<option value={h.id}>{h.name}</option>{/each}</select></label>{/if}
				</div>
				<label class="field">Бележка (вижда се в отчета)<input bind:value={iNote} placeholder="антена на покрива" /></label>
				{#if book.settings.fund.method !== 'off'}<label class="check small"><input type="checkbox" bind:checked={iFund} /> Отива във фонд „Ремонт“</label>{/if}
				{#if iErr}<p class="notice err">{iErr}</p>{/if}
				<div><button class="btn">Запиши прихода</button></div>
			</form>
			{#if book.incomes.length}
				<ul class="plain">
					{#each [...book.incomes].reverse() as i (i.id)}
						<li class="spread">
							<span>{dateBg(i.date)}: {INCOME[i.kind]}{i.note ? ` (${i.note})` : ''}{i.toFund ? ', във фонда' : ''}</span>
							<span class="row"><strong class="num">{formatEur(i.amount)}</strong>{#if !isLocked(book, monthOf(i.date))}<button class="btn small act" onclick={() => delIncome(i)}>Изтрий</button>{/if}</span>
						</li>
					{/each}
				</ul>
			{/if}
		</section>

		{#if holders.length > 1}
			<section class="card stack">
				<h2>Предаване на пари</h2>
				<p class="muted small">Например касиерът предава събраното на домоуправителя. Касата не се променя — само при кого са парите.</p>
				<p class="small">{#each holders as h, i (h.id)}{i ? ' · ' : ''}{h.name}: <strong class="num">{formatEur(s.cashByHolder.get(h.id) ?? 0)}</strong>{/each}</p>
				<form class="stack act" onsubmit={transfer}>
					<div class="fields">
						<label class="field">От<select bind:value={() => tFrom || holders[0].id, (v) => (tFrom = v)}>{#each holders as h (h.id)}<option value={h.id}>{h.name}</option>{/each}</select></label>
						<label class="field">На<select bind:value={() => tTo || holders.find((h) => h.id !== (tFrom || holders[0].id))!.id, (v) => (tTo = v)}>{#each holders as h (h.id)}<option value={h.id}>{h.name}</option>{/each}</select></label>
						<label class="field">Сума (€)<input inputmode="decimal" bind:value={tAmount} required /></label>
						<label class="field">Дата<input type="date" bind:value={tDate} required /></label>
					</div>
					<label class="field">Бележка<input bind:value={tNote} /></label>
					{#if tErr}<p class="notice err">{tErr}</p>{/if}
					<div><button class="btn">Запиши предаването</button></div>
				</form>
				{#if book.transfers.length}
					<ul class="plain">
						{#each [...book.transfers].reverse() as t (t.id)}
							<li class="spread">
								<span>{dateBg(t.date)}: {holderName(t.from)} → {holderName(t.to)}{t.note ? ` (${t.note})` : ''}</span>
								<span class="row"><strong class="num">{formatEur(t.amount)}</strong>{#if !isLocked(book, monthOf(t.date))}<button class="btn small act" onclick={() => delTransfer(t)}>Изтрий</button>{/if}</span>
							</li>
						{/each}
					</ul>
				{/if}
			</section>
		{/if}
	</div>
</div>

<style>
	.grid {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr);
		gap: 16px;
		align-items: start;
	}
	.grid.view {
		grid-template-columns: 1fr;
	}
	h2 {
		margin: 0;
		font-size: 1.125rem;
	}
	.line {
		border-bottom: 1px dashed var(--line);
		padding-bottom: 8px;
	}
	.rm {
		align-self: end;
	}
	.hint {
		margin: 6px 0 0;
	}
	.hint .due {
		color: var(--due);
		font-weight: 600;
	}
	.hint .ok {
		color: var(--paid-ink);
		font-weight: 600;
	}
	.plain {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.plain li {
		padding: 6px 0;
		border-top: 1px solid var(--line);
		font-size: 0.875rem;
	}
	.nw {
		white-space: nowrap;
	}
	.link {
		border: 0;
		padding: 4px 6px;
		background: none;
		color: var(--primary);
		text-decoration: underline;
		cursor: pointer;
	}
	@media (max-width: 900px) {
		.grid {
			grid-template-columns: 1fr;
		}
	}
</style>
