<script lang="ts">
	import { resolve } from '$app/paths';
	import { dropOps, spreadBill } from '#lib/core/fix.ts';
	import { billTotal, cashShare, chargesForMonth, checks, hasFund, partsOf, unpaidExpenses, wholeBills } from '#lib/core/ledger.ts';
	import { formatEur, parseEur } from '#lib/core/money.ts';
	import { addMonths, isMonth, lastDayOf, monthLabel, monthOf, monthRange, monthsText } from '#lib/core/months.ts';
	import { holderOrFirst, holdersOf, isClosed, isLocked, newId, type Op, sharedKinds } from '#lib/core/ops.ts';
	import { CATEGORY_RULE, categoryAt, changeCategory, diff, firstOpenMonth } from '#lib/core/timeline.ts';
	import type { Category, Doc, Expense, Scope } from '#lib/core/types.ts';
	import { store } from '#lib/store/book.svelte.ts';
	import { addFile } from '#lib/store/files.ts';
	import { SERVER } from '#lib/store/remote.ts';
	import { t } from '#lib/texts/index.ts';
	import { sendMonth } from '#lib/ui/month.ts';
	import Bills from '#lib/ui/Bills.svelte';
	import CategoryForm from '#lib/ui/CategoryForm.svelte';
	import FileLinks from '#lib/ui/FileLinks.svelte';
	import FilePicker from '#lib/ui/FilePicker.svelte';
	import FixForm from '#lib/ui/FixForm.svelte';
	import { askText } from '#lib/ui/ask.ts';
	import { role } from '#lib/store/role.svelte.ts';
	import { dateBg, entranceName, entrancesOf, floorsText, KIND, kindsIn, low, METHOD, todayIso, unitName } from '#lib/ui/labels.ts';

	const book = $derived(store.book!);
	let month = $state(monthOf(new Date()));
	$effect.pre(() => {
		if (month < book.settings.startMonth) month = book.settings.startMonth;
	});
	const closed = $derived(isClosed(book, month));
	/** Месецът още не е започнал (RG-169) или не е свършил (RG-36). */
	const future = $derived(month > monthOf(todayIso()));
	const running = $derived(todayIso() < lastDayOf(month));
	const lastClosed = $derived(closed && !isClosed(book, addMonths(month, 1)));
	const list = $derived(book.expenses.filter((e) => e.month === month));
	const total = $derived(list.reduce((s, e) => s + e.amount, 0));
	const issues = $derived(checks(book, month));
	const fromCash = $derived(cashShare(chargesForMonth(book, month)));
	const kinds = $derived(kindsIn(book.units));
	const catName = $derived(new Map(book.categories.map((c) => [c.id, c.name])));
	const monthPayments = $derived(book.payments.filter((p) => !p.reversed && monthOf(p.date) === month).reduce((s, p) => s + p.amount, 0));

	// Нова сметка
	let categoryId = $state('');
	let amount = $state('');
	let scopeKey = $state('all');
	let period = $state('');
	let note = $state('');
	let paidFrom = $state<'cash' | 'fund' | 'neighbor'>('cash');
	let neighbor = $state('');
	let holder = $state('');
	let doc = $state('');
	let receipt = $state.raw<File[]>([]);
	/** Бележката се вижда от съседите, ако фактурите са за всички (RG-133); тук може да се скрие само тя. */
	let receiptShared = $state(sharedKinds(store.book!.settings).includes('invoice'));
	/** Сметката, която се поправя на място. */
	let fixing = $state<string | null>(null);
	const papers = (x: Expense) => book.docs.filter((d) => partsOf(book, x).some((p) => p.id === d.expense));
	/** За кога е сметката: месец или няколко поред. */
	const forText = (x: Expense) => (x.span ? monthsText(monthRange(x.span.from, x.span.to)) : monthLabel(x.month));
	/** По кое решение е (RG-76). */
	let decision = $state('');
	/** За кой месец е и до кой, ако е за няколко (RG-169). Предлага месеца горе. */
	let forMonth = $state('');
	let toMonth = $state('');
	const from = $derived(forMonth || month);
	const until = $derived(toMonth || from);
	const spanned = $derived(isMonth(from) && isMonth(until) && until >= from ? monthRange(from, until < addMonths(from, 24) ? until : from) : []);
	/** Кога е платена (RG-40). Предлага днес, а за минал месец — последния му ден. */
	let paidOn = $state('');
	let unpaid = $state(false);
	const suggested = $derived(from >= monthOf(todayIso()) ? todayIso() : lastDayOf(from));
	/** По колко се пада на месец: „20,00 €“ или „33,33 €–33,34 €“. */
	const each = $derived.by(() => {
		try {
			const cents = parseEur(amount);
			return spanned.length > 1 && cents >= spanned.length ? t.bill.about(formatEur(Math.floor(cents / spanned.length)), formatEur(Math.ceil(cents / spanned.length))) : '';
		} catch {
			return '';
		}
	});
	let err = $state('');
	const holders = $derived(holdersOf(book.settings));
	const holderName = (id?: string) => holders.find((h) => h.id === holderOrFirst(book.settings, id))?.name ?? '';
	const unitNo = (id: string) => { const u = book.units.find((x) => x.id === id); return u ? low(unitName(u)) : ''; };
	function paidText(x: Expense): string {
		const p = x.paid;
		if (p.from === 'unit') return `Съсед от ${unitNo(p.unitId)} (в негова полза)`;
		const who = holders.length > 1 ? `, ${holderName(p.holder)}` : '';
		if (x.unpaid) return p.from === 'cash' && p.refundTo ? `Съсед от ${unitNo(p.refundTo)}, още не са му върнати` : 'Още не е платена';
		if (p.from === 'fund') return `Фонд „Ремонт“${who}`;
		return p.refundTo ? `Каса — върнати на съсед от ${unitNo(p.refundTo)}${who}` : `Каса${who}`;
	}
	let msg = $state('');

	const scopes = $derived([
		{ key: 'all', label: 'Цялата етажна собственост', scope: { level: 'all' } as Scope },
		...(book.buildings.length > 1 ? book.buildings.map((b) => ({ key: `b:${b.id}`, label: `Сграда ${b.name}`, scope: { level: 'building', id: b.id } as Scope })) : []),
		...(book.entrances.length > 1
			? entrancesOf(book).map((e) => ({ key: `e:${e.id}`, label: `${book.buildings.find((b) => b.id === e.buildingId)?.name ?? ''}, ${entranceName(e)}`, scope: { level: 'entrance', id: e.id } as Scope }))
			: [])
	]);
	const scopeLabel = (sc: Scope) => scopes.find((x) => JSON.stringify(x.scope) === JSON.stringify(sc))?.label ?? '';

	async function add(e: SubmitEvent) {
		e.preventDefault();
		err = msg = '';
		if (!categoryId) return (err = 'Изберете категория.');
		let cents = 0;
		try {
			cents = parseEur(amount);
		} catch (x) {
			return (err = (x as Error).message);
		}
		if (paidFrom === 'neighbor' && !neighbor) return (err = 'Изберете кой съсед е платил.');
		const h = holders.length > 1 && !unpaid ? holder || holders[0].id : undefined;
		const paid: Expense['paid'] = paidFrom === 'fund' ? { from: 'fund', holder: h } : { from: 'cash', holder: h, refundTo: paidFrom === 'neighbor' ? neighbor : undefined };
		const parts = spreadBill({ categoryId, scope: scopes.find((s) => s.key === scopeKey)!.scope, period: period.trim() || undefined, note: note.trim() || undefined, doc: doc.trim() || undefined, decision: decision || undefined, ...(unpaid ? { unpaid: true } : { paidOn: paidOn || suggested }), paid }, cents, from, until);
		if (typeof parts === 'string') return (err = parts);
		const r = parts[0];
		const items = parts.map((x): { op: Op; text: string } => ({ op: { t: 'put', c: 'expenses', r: x }, text: `Сметка ${monthLabel(x.month)}: ${catName.get(categoryId)} ${formatEur(x.amount)}${x.span ? ` (${t.bill.part(formatEur(cents))} за ${forText(x)})` : ''} — ${paidText(x)}${x.paidOn ? `, на ${dateBg(x.paidOn)}` : ''}${x.doc ? `, бележка № ${x.doc}` : ''}` }));
		// Снимката на бележката става документ към сметката (RG-83).
		if (receipt.length) {
			try {
				const files: Doc['files'] = [];
				for (const f of receipt) files.push(await addFile(store.rec!.id, f));
				const title = t.docs.receiptName(catName.get(categoryId)!, forText(r));
				items.push({ op: { t: 'put', c: 'docs', r: { id: newId('d'), date: r.paidOn ?? todayIso(), kind: 'invoice', title, files, expense: r.id, ...(SERVER && receiptShared ? { shared: true } : {}) } }, text: t.docs.log.add(t.docs.kinds.invoice, title) });
			} catch (x) {
				return (err = (x as Error).message);
			}
		}
		const res = await store.run(items);
		if (res) return (err = res);
		receipt = [];
		msg = unpaid ? `Добавено в „Чака плащане“: ${catName.get(categoryId)} ${formatEur(cents)}` : paidFrom === 'neighbor' ? `Добавено. Върнете ${formatEur(cents)} на съседа от ${unitNo(neighbor)} от касата.` : t.bill.added(catName.get(categoryId)!, formatEur(cents), forText(r));
		// Добавеното се вижда веднага, дори да е за друг месец.
		if (!spanned.includes(month)) month = from;
		amount = period = note = doc = paidOn = decision = forMonth = toMonth = '';
		unpaid = false;
		neighbor = '';
	}

	// Чака плащане (RG-40)
	const waiting = $derived(wholeBills(unpaidExpenses(book)));
	let paying = $state<Expense | null>(null);
	let payOn = $state(todayIso());
	let payHolder = $state('');
	async function pay(e: SubmitEvent) {
		e.preventDefault();
		if (!paying) return;
		err = msg = '';
		const x = $state.snapshot(paying) as Expense;
		const paid = holders.length > 1 ? { ...x.paid, holder: payHolder || holders[0].id } : x.paid;
		const paidParts = ($state.snapshot(partsOf(book, x)) as Expense[]).filter((p) => p.unpaid).map((p): Expense => ({ ...p, unpaid: undefined, paidOn: payOn, paid }));
		const res = await store.run(paidParts.map((r) => ({ op: { t: 'put', c: 'expenses', r }, text: `Платена на ${dateBg(payOn)}: ${catName.get(r.categoryId)} ${monthLabel(r.month)}, ${formatEur(r.amount)} — ${paidText(r)}` })));
		if (res) return (err = res);
		msg = `Платена: ${catName.get(x.categoryId)} ${formatEur(billTotal(x))}`;
		paying = null;
	}
	async function unpay(x: Expense) {
		const res = await store.run(($state.snapshot(partsOf(book, x)) as Expense[]).map((p) => ({ op: { t: 'put', c: 'expenses', r: { ...p, paidOn: undefined, unpaid: true } }, text: `Не е платена: ${catName.get(p.categoryId)} ${monthLabel(p.month)}, ${formatEur(p.amount)}` })));
		if (res) err = res;
		else msg = 'Сметката е върната в „Чака плащане“.';
	}

	async function remove(x: Expense) {
		const reason = await askText(`Защо изтривате „${catName.get(x.categoryId)}“ ${formatEur(billTotal(x))}${x.span ? ` за ${forText(x)}` : ''}?`);
		if (!reason) return;
		const ops = dropOps(book, 'expenses', x.id, reason, new Date().toISOString());
		if (typeof ops === 'string') return void (err = ops);
		const res = await store.run(ops.map((op) => ({ op, text: `Изтрита сметка ${forText(x)}: ${catName.get(x.categoryId)} ${formatEur(billTotal(x))} (${reason})` })));
		if (res) err = res;
	}

	/** След приключването отчетът тръгва и към съседите. */
	let tell = $state(true);
	async function closeMonth() {
		if (!confirm(`Приключване на ${monthLabel(month)}: сметки ${formatEur(total)}. След това месецът се заключва. Продължавате ли?`)) return;
		const res = await store.run([{ op: { t: 'close', month, at: new Date().toISOString(), charges: chargesForMonth(book, month) }, text: `Приключен месец: ${monthLabel(month)}` }]);
		if (res) err = res;
		else {
			msg = `${monthLabel(month)} е приключен.`;
			if (SERVER && tell) {
				try {
					const r = await sendMonth(store.rec!.id, month);
					if (!r.sentOn) msg += ` ${t.month.done(r.people, r.mail, r.push)}`;
				} catch (e) {
					err = (e as Error).message;
				}
			}
		}
	}

	async function reopenMonth() {
		const reason = await askText(`Защо отваряте ${monthLabel(month)}? Дяловете за месеца ще се изчислят наново по сегашните данни за имотите.`);
		if (!reason?.trim()) return;
		err = msg = '';
		const res = await store.run([{ op: { t: 'reopen', month, at: new Date().toISOString(), reason }, text: `Отворен пак: ${monthLabel(month)} (${reason})` }]);
		if (res) err = res;
		else msg = `${monthLabel(month)} е отворен. Поправете грешката и го приключете пак.`;
	}

	// Категории
	let catOpen = $state(false);
	/** Правилата се виждат и променят от избрания месец (RG-39). */
	const ruleFrom = $derived(month > firstOpenMonth(book) ? month : firstOpenMonth(book));
	const rules = $derived(book.categories.map((c) => categoryAt(c, ruleFrom)));
	let editing = $state<Category | null>(null);
	const who = (c: Category) =>
		[
			c.onlyUnits?.length ? `само ${c.onlyUnits.map(unitNo).filter(Boolean).join(', ')}` : (c.onlyKinds?.map((k) => KIND[k]).join(', ') ?? 'всички имоти'),
			c.exceptFloors?.length ? `без етаж ${floorsText(c.exceptFloors)}` : ''
		]
			.filter(Boolean)
			.join('; ');
	async function saveCategory(c: Category) {
		err = msg = '';
		const old = book.categories.find((x) => x.id === c.id);
		let r = c;
		let since = '';
		if (old) {
			const cur = $state.snapshot(old) as Category;
			const rule = diff(categoryAt(cur, ruleFrom), c, CATEGORY_RULE);
			r = changeCategory({ ...cur, name: c.name, group: c.group }, rule, ruleFrom, book.settings.startMonth);
			if (Object.keys(rule).length && ruleFrom > book.settings.startMonth) since = `, от ${monthLabel(ruleFrom)}`;
		}
		const res = await store.run([{ op: { t: 'put', c: 'categories', r }, text: `${old ? 'Категория' : 'Нова категория'} „${c.name}“: ${METHOD[c.method].toLowerCase()}, ${who(c)}${c.decision ? `, решение ${c.decision}` : ''}${since}` }]);
		if (res) err = res;
		else editing = null;
	}
	async function delCategory(c: Category) {
		const res = await store.run([{ op: { t: 'del', c: 'categories', id: c.id, reason: 'премахната' }, text: `Изтрита категория „${c.name}“` }]);
		if (res) err = res;
		else editing = null;
	}
</script>

<svelte:head><title>Сметки — Domovapp</title></svelte:head>

<div class="stack">
	<div class="spread">
		<h1 class="title">Сметки на входа</h1>
		<div class="row">
			<button class="btn small" onclick={() => (month = addMonths(month, -1))} disabled={month <= book.settings.startMonth} aria-label="Предишен месец">‹</button>
			<input class="inp" type="month" bind:value={month} min={book.settings.startMonth} aria-label="Месец" />
			<button class="btn small" onclick={() => (month = addMonths(month, 1))} aria-label="Следващ месец">›</button>
		</div>
	</div>

	{#if err}<p class="notice err">{err}</p>{:else if msg}<p class="notice">{msg}</p>{/if}

	{#if SERVER && store.rec}<Bills {book} id={store.rec.id} canEdit={store.canEdit} {scopes} onmonth={(m) => (month = m)} />{/if}

	{#if waiting.length}
		<section class="card stack">
			<div class="spread"><h2>Чака плащане ({waiting.length})</h2><strong class="num">{formatEur(waiting.reduce((t, x) => t + billTotal(x), 0))}</strong></div>
			<ul class="plain">
				{#each waiting as x (x.id)}
					<li>
						<div class="spread">
							<span>{catName.get(x.categoryId)}, {forText(x)}{x.paid.from === 'cash' && x.paid.refundTo ? ` — да се върнат на съсед от ${unitNo(x.paid.refundTo)}` : ''}</span>
							<span class="row"><strong class="num">{formatEur(billTotal(x))}</strong>{#if paying?.id !== x.id}<button class="btn small act" onclick={() => ((paying = x), (payOn = todayIso()), (payHolder = ''))}>Платена</button>{/if}</span>
						</div>
						{#if paying?.id === x.id}
							<form class="row" onsubmit={pay}>
								<label class="field">Платена на<input type="date" bind:value={payOn} max={todayIso()} required /></label>
								{#if holders.length > 1}<label class="field">Платил<select bind:value={() => payHolder || holders[0].id, (v) => (payHolder = v)}>{#each holders as h (h.id)}<option value={h.id}>{h.name}</option>{/each}</select></label>{/if}
								<button class="btn small primary end">Запиши</button><button type="button" class="btn small end" onclick={() => (paying = null)}>Отказ</button>
							</form>
						{/if}
					</li>
				{/each}
			</ul>
			<p class="muted small">Вече са разделени по имотите, но парите за тях още са в касата.</p>
		</section>
	{/if}

	<section class="card stack">
		<div class="spread">
			<h2>{monthLabel(month)}</h2>
			<span class="row">{#if closed}<span class="badge grey">Приключен</span>{/if}<strong class="num">Общо {formatEur(total)}</strong></span>
		</div>
		{#if list.length}
			<div class="tbl-wrap">
				<table class="tbl">
					<thead><tr><th>Категория</th><th>{t.bill.when}</th>{#if scopes.length > 1}<th>Обхват</th>{/if}<th>{t.bill.paid}</th><th>Бележка</th><th class="r">Сума</th><th></th></tr></thead>
					<tbody>
						{#each list as x (x.id)}
							<tr>
								<td>{catName.get(x.categoryId)}</td>
								<td>{forText(x)}{#if x.span}<br /><small class="muted">{t.bill.part(formatEur(x.span.total))}</small>{/if}{#if x.period}<br /><small class="muted">{x.period}</small>{/if}</td>
								{#if scopes.length > 1}<td>{scopeLabel(x.scope)}</td>{/if}
								<td>{#if x.unpaid}<span class="badge owes">{paidText(x)}</span>{:else}{#if x.paidOn}<span class="nw">{dateBg(x.paidOn)}</span><br />{/if}<small class="muted">{paidText(x)}</small>{/if}</td>
								<td class="muted">{[x.doc ? `№ ${x.doc}` : '', x.note ?? '', x.decision ? t.news.byDecision(book.rulings.find((r) => r.id === x.decision)?.no) : ''].filter(Boolean).join(' · ')}{#each papers(x) as d (d.id)}<FileLinks book={store.rec!.id} files={d.files} title={d.title} />{/each}</td>
								<td class="r">{formatEur(x.amount)}</td>
								<td class="nw">{#if !closed}<button class="btn small act" aria-expanded={fixing === x.id} onclick={() => ((msg = err = ''), (fixing = fixing === x.id ? null : x.id))}>{t.fix.button}</button> <button class="btn small act" onclick={() => remove(x)}>Изтрий</button>{:else if x.paidOn && !isLocked(book, monthOf(x.paidOn))}<button class="btn small act" onclick={() => unpay(x)}>Не е платена</button>{/if}</td>
							</tr>
							{#if fixing === x.id && !closed}<tr><td colspan={scopes.length > 1 ? 7 : 6}><FixForm {book} kind="expenses" id={x.id} admin={role.admin} run={(items) => store.run(items)} done={(m) => { msg = m; fixing = null; }} cancel={() => (fixing = null)} /></td></tr>{/if}
						{/each}
					</tbody>
				</table>
			</div>
			{#if fromCash}<p class="muted small">Остава за касата: <strong class="num">{formatEur(fromCash)}</strong> — делът на имотите, които не плащат.</p>{/if}
		{:else}
			<p class="muted">Няма въведени сметки за този месец.</p>
		{/if}

		{#if future}<p class="muted small">{t.bill.notYet}</p>{/if}
		{#if !closed}
			<form class="add stack act" onsubmit={add}>
				<h3>Нова сметка</h3>
				<div class="fields">
					<label class="field">Категория<select bind:value={categoryId} required><option value="" disabled>Изберете</option>{#each book.categories as c (c.id)}<option value={c.id}>{c.name}</option>{/each}</select></label>
					<label class="field">Сума (€)<input inputmode="decimal" bind:value={amount} placeholder="7,91" required /></label>
					{#if !unpaid}<label class="field">{t.bill.paidOn}<input type="date" bind:value={() => paidOn || suggested, (v) => (paidOn = v)} max={todayIso()} /></label>{/if}
					<label class="field">{t.bill.from}<input type="month" bind:value={() => from, (v) => (forMonth = v)} min={book.settings.startMonth} required /></label>
					<label class="field">{t.bill.to}<input type="month" bind:value={toMonth} min={from} /></label>
					{#if scopes.length > 1}<label class="field">За кого<select bind:value={scopeKey}>{#each scopes as sc (sc.key)}<option value={sc.key}>{sc.label}</option>{/each}</select></label>{/if}
					<label class="field">Кой плати?
						<select bind:value={paidFrom}>
							<option value="cash">Касата</option>
							{#if hasFund(book)}<option value="fund">Фонд „Ремонт“</option>{/if}
							<option value="neighbor">Съсед със свои пари</option>
						</select>
					</label>
					{#if paidFrom === 'neighbor'}
						<label class="field">Съседът от имот
							<select bind:value={neighbor} required><option value="" disabled>Изберете</option>{#each book.units as u (u.id)}<option value={u.id}>{u.number}{u.contact?.name ? `, ${u.contact.name}` : ''}</option>{/each}</select>
						</label>
					{/if}
					{#if holders.length > 1 && !unpaid}<label class="field">{paidFrom === 'neighbor' ? 'Върнал му ги' : 'Платил'}<select bind:value={() => holder || holders[0].id, (v) => (holder = v)}>{#each holders as h (h.id)}<option value={h.id}>{h.name}</option>{/each}</select></label>{/if}
					<label class="field">№ на касовата бележка или фактурата<input bind:value={doc} placeholder="0042" /></label>
					<label class="field">{t.bill.period}<input bind:value={period} placeholder="15.11–14.12" /></label>
					<label class="field">Бележка<input bind:value={note} /></label>
					{#if book.rulings.length}<label class="field">{t.news.byRuling}<select bind:value={decision}><option value="">{t.news.noRuling}</option>{#each [...book.rulings].sort((p, q) => q.no - p.no) as r (r.id)}<option value={r.id}>№ {r.no}, {r.title}</option>{/each}</select></label>{/if}
				</div>
				{#if each}<p class="muted small">{t.bill.each(monthsText(spanned), each)}</p>{/if}
				{#if !unpaid && spanned.length && until > monthOf(todayIso()) && paidFrom !== 'fund'}<p class="muted small">{t.bill.ahead}</p>{/if}
				{#if !unpaid && (paidOn || suggested) < `${book.settings.startMonth}-01`}<p class="notice">{t.bill.before}</p>{/if}
				<div class="field">{t.docs.receipt}<FilePicker bind:files={receipt} max={3} />{#if SERVER && receipt.length}<label class="check small"><input type="checkbox" bind:checked={receiptShared} /> {t.docs.receiptShared}</label>{#if receiptShared}<span class="muted small">{t.docs.sharedHint}</span>{/if}{/if}</div>
				<label class="check"><input type="checkbox" bind:checked={unpaid} /> {paidFrom === 'neighbor' ? 'Още не са му върнати' : 'Още не е платена'}</label>
				{#if unpaid}<p class="muted small">Сумата се дели между имотите за {spanned.length ? monthsText(spanned) : monthLabel(month)}, но касата не намалява, докато не я отбележите като платена.</p>{/if}
				{#if paidFrom === 'fund'}<p class="muted small">Плаща се от събраното във фонда и не се дели пак между имотите. Ако фондът не стига, изберете „Касата“.</p>{/if}
				{#if paidFrom === 'neighbor'}<p class="muted small">Съседът дава касовата бележка, касата му връща парите. Разходът се дели между всички като обикновена сметка.</p>{/if}
				<div><button class="btn primary">Добави сметката</button></div>
			</form>
		{/if}
	</section>

	<section class="card stack">
		<h2>Приключване на месеца</h2>
		{#if closed}
			<p class="muted">Месецът е приключен. Дяловете са записани и не се преизчисляват.</p>
			<div><a class="btn primary" href="{resolve('/app/report')}?m={month}">Отчет за {monthLabel(month)}</a></div>
			{#if lastClosed}
				<p class="muted small act">Има грешка? Отворете месеца, поправете я и го приключете пак. Остава записано в историята.</p>
				<div class="act"><button class="btn small" onclick={reopenMonth}>Отвори пак {monthLabel(month)}</button></div>
			{:else}
				<p class="muted small">Отварят се поред, от последния приключен месец назад.</p>
			{/if}
		{:else}
			<p class="muted small">Сметки за месеца: {formatEur(total)}. Плащания през месеца: {formatEur(monthPayments)}. След приключване месецът се заключва.</p>
			{#if issues.length}<ul class="notice warn">{#each issues as i, n (n)}<li>{i.text}</li>{/each}</ul>{/if}
			{#if running}<p class="muted small">Може да се приключи от последния ден на месеца нататък.</p>{/if}
			{#if SERVER && !running}<label class="check act"><input type="checkbox" bind:checked={tell} /> {t.month.withClose}</label>{/if}
			<div class="act"><button class="btn" onclick={closeMonth} disabled={running}>Приключи {monthLabel(month)}</button></div>
		{/if}
	</section>

	<section class="card stack">
		<button class="btn small fit" onclick={() => (catOpen = !catOpen)}>{catOpen ? 'Скрий' : 'Покажи'} категориите и правилата</button>
		{#if catOpen}
			<p class="muted small">Правилата за {monthLabel(ruleFrom)}. Промяната важи от {monthLabel(ruleFrom)} нататък, а по-старите месеци остават както са били. За друг месец сменете месеца горе.</p>
			<div class="tbl-wrap">
				<table class="tbl">
					<thead><tr><th>Категория</th><th>Как се дели</th><th>Кой плаща</th><th>Решение</th><th></th></tr></thead>
					<tbody>
						{#each rules as c (c.id)}
							<tr>
								<td>{c.name}</td>
								<td>{METHOD[c.method]}{c.noPets ? `, ${t.law.noPets}` : ''}{#if c.past?.length}<br /><small class="muted">сменяно от {c.past.map((x) => monthLabel(x.before)).join(', ')}</small>{/if}</td>
								<td class="muted">{who(c)}</td>
								<td class="muted">{c.decision ?? ''}</td>
								<td><button class="btn small act" onclick={() => (editing = c)}>Промени</button></td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
			{#if editing}
				{#key editing.id + ruleFrom}
					<CategoryForm category={editing} units={book.units} {kinds} onsave={saveCategory} oncancel={() => (editing = null)} ondelete={catName.has(editing.id) ? () => editing && delCategory(editing) : undefined} />
				{/key}
			{:else}
				<div class="act"><button class="btn small" onclick={() => (editing = { id: newId('c'), name: '', method: 'equal' })}>+ Категория</button></div>
			{/if}
		{/if}
	</section>
</div>

<style>
	h2 {
		margin: 0;
		font-size: 1.125rem;
	}
	h3 {
		margin: 0;
		font-size: 0.9375rem;
	}
	.add {
		border-top: 1px solid var(--line);
		padding-top: 14px;
	}
	.fit {
		justify-self: start;
	}
	.plain {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.plain li {
		padding: 8px 0;
		border-top: 1px solid var(--line);
	}
	.end {
		align-self: end;
	}
	ul.notice {
		margin: 0;
		padding-left: 30px;
	}
</style>
