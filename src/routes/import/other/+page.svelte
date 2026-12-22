<script lang="ts">
	import { resolve } from '$app/paths';
	import { parseEur, formatEur } from '#lib/core/money.ts';
	import { addMonths, monthLabel, monthOf } from '#lib/core/months.ts';
	import type { SharesRule } from '#lib/core/timeline.ts';
	import type { FundMethod, Method } from '#lib/core/types.ts';
	import { importBook, type Issue } from '#lib/import/importer.ts';
	import { readTemplateText } from '#lib/import/ai.ts';
	import letter from '#lib/import/letter.txt?raw';
	import { readFile, readText } from '#lib/import/read.ts';
	import { bodyStart, categoriesIn, compareBalances, compareDues, fieldsFor, firstMonth, guess, guessExempt, guessMethod, guessPayer, hasBalances, hasExtras, headMonth, isGrid, lastMonth, mapColumns, PAYER, TABLE_KIND, translate, type Payer, type Table, type TableKind, type Translated } from '#lib/import/tables.ts';
	import type { Cell, Sheet } from '#lib/import/xlsx.ts';
	import { t } from '#lib/texts/index.ts';
	import Brand from '#lib/ui/Brand.svelte';
	import CopyText from '#lib/ui/CopyText.svelte';
	import DropZone from '#lib/ui/DropZone.svelte';
	import ImportReview from '#lib/ui/ImportReview.svelte';
	import SharesPicker from '#lib/ui/SharesPicker.svelte';
	import { FUND, METHOD, parseFloors, todayIso } from '#lib/ui/labels.ts';

	const today = todayIso();
	let tables = $state.raw<Table[]>([]);
	let errors = $state<string[]>([]);
	let template = $state(false);
	let pasted = $state('');
	let serial = 0;

	// Какво не личи от таблиците
	let name = $state('');
	let start = $state('');
	let entrance = $state('А');
	let cash = $state('');
	let fundMethod = $state<FundMethod>('off');
	let fundAmount = $state('');
	let fundOpening = $state('');
	let fundSeparate = $state(false);
	let methods = $state<Record<string, Method>>({});
	let payers = $state<Record<string, Payer>>({});
	let extrasFund = $state(false);
	let perFloor = $state<number | null>(null);
	/** Само остатъците или и цялата история (RG-46). */
	let onlyBalances = $state(true);
	let exempt = $state<string | null>(null);
	let reason = $state('');
	let floors = $state<Record<string, string>>({});
	let shares = $state<SharesRule>({ exempt: 'others', excluded: 'others' });
	let formErr = $state('');

	const used = $derived(tables.filter((t) => t.kind !== 'skip'));
	const categories = $derived(categoriesIn(tables));
	const first = $derived(firstMonth(tables));
	const last = $derived(lastMonth(used));
	/** Има крайни остатъци до месеците — тогава старата история не е задължителна. */
	const balances = $derived(hasBalances(used));
	const only = $derived(balances && onlyBalances);
	const month = $derived(start || (only && last ? addMonths(last, 1) : first) || monthOf(today));
	const freed = $derived(exempt ?? guessExempt(used).join(', '));
	const anyFloors = $derived(categories.some((c) => floors[c]?.trim()));
	const extras = $derived(hasExtras(used));
	const noFloor = $derived(!used.some((t) => t.cols.includes('floor')));
	const method = (c: string) => methods[c] ?? guessMethod(c);
	const noEntrance = $derived(used.some((t) => (t.kind === 'units' || t.kind === 'payments' || t.kind === 'gridPay' || t.kind === 'gridDue') && !t.cols.includes('entrance')));

	let done = $state.raw<{ result: ReturnType<typeof importBook>; t: Translated } | null>(null);
	/** Всяка промяна по-горе изисква нова проверка. */
	const reset = () => (done = null);

	function addSheets(sheets: Sheet[], file: string) {
		if (sheets.some((s) => s.name === 'Обекти') && sheets.some((s) => s.name === 'Сграда')) template = true;
		const year = Number(today.slice(0, 4));
		tables = [...tables, ...sheets.map((s) => guess(s.rows, [file, s.name].filter(Boolean).join(', '), `t${++serial}`, year))];
		reset();
	}
	async function open(files: File[]) {
		errors = [];
		template = false;
		for (const f of files) {
			try {
				if (f.size > 20_000_000) throw new Error(`„${f.name}“ е твърде голям (над 20 MB).`);
				addSheets(readFile(f.name, new Uint8Array(await f.arrayBuffer())), f.name);
			} catch (e) {
				errors.push((e as Error).message);
			}
		}
	}
	function paste() {
		errors = [];
		if (readTemplateText(pasted).some((s) => s.name === 'Обекти')) return (errors = ['Това е отговор на AI по нашата чернова. Поставете го в „С помощта на AI“, стъпка 3.']);
		const sheets = readText(pasted, `Поставена таблица ${serial + 1}`);
		if (!sheets.length || sheets[0].rows.every((r) => r.length < 2)) return (errors = ['Не виждам колони. Копирайте самата таблица заедно със заглавния ѝ ред.']);
		addSheets(sheets, '');
		pasted = '';
	}

	function set(id: string, patch: Partial<Table>, remap = false) {
		tables = tables.map((t) => {
			if (t.id !== id) return t;
			const n = { ...t, ...patch };
			return remap ? { ...n, cols: mapColumns(n.rows, n.head, n.kind, n.year) } : n;
		});
		reset();
	}
	const setCol = (t: Table, i: number, f: string) => set(t.id, { cols: t.cols.map((x, n) => (n === i ? f : x === f && !f.startsWith('m:') ? '' : x)) });
	const remove = (id: string) => {
		tables = tables.filter((t) => t.id !== id);
		reset();
	};
	const show = (c: Cell | undefined) => (c === null || c === undefined ? '' : typeof c === 'object' ? ('date' in c ? c.date.split('-').reverse().join('.') : 'percent' in c ? `${c.percent}%` : c.error) : typeof c === 'number' ? c.toLocaleString('bg-BG', { maximumFractionDigits: 4 }) : String(c));
	/** Месецът над колоната; при слети клетки е в някоя вляво. */
	function monthAbove(t: Table, i: number): string | null {
		for (let n = i; n >= 0; n--) {
			const c = t.rows[t.head]?.[n];
			if (c !== null && c !== undefined && c !== '') return headMonth(c, t.year);
		}
		return null;
	}

	function check(e: SubmitEvent) {
		e.preventDefault();
		formErr = '';
		done = null;
		const eur = (v: string) => (v.trim() ? parseEur(v.replace('−', '-')) : 0);
		try {
			for (const c of categories) if (!parseFloors(floors[c] ?? '')) throw new Error(`„${c}“: етажите се пишат с числа, напр. 1.`);
			if (freed.trim() && !reason.trim()) throw new Error('Напишете защо имотът е освободен, например „Домоуправител“.');
			const t = translate(tables, {
				name,
				startMonth: month,
				cash: eur(cash),
				entrance: entrance.trim() || 'А',
				fund: { method: fundMethod, amount: fundMethod === 'fixed' || fundMethod === 'idealParts' ? eur(fundAmount) : 0, separate: fundSeparate, opening: fundMethod === 'off' ? 0 : eur(fundOpening) },
				methods: $state.snapshot(methods),
				payers: $state.snapshot(payers),
				extrasFund,
				perFloor: perFloor || undefined,
				balancesOnly: only,
				exempt: { units: freed, reason },
				floors: $state.snapshot(floors),
				shares: { exempt: shares.exempt, excluded: anyFloors ? shares.excluded : 'others' },
				today
			});
			done = { t, result: importBook(t.sheets, today) };
		} catch (x) {
			formErr = (x as Error).message;
		}
	}

	const OURS: Record<string, string> = { Сграда: 'Основни данни', Обекти: 'Имоти', Хора: 'Хора', 'Начални салда': 'Салда' };
	function where(i: Issue): string {
		const o = done?.t.origin(i.sheet, i.row);
		return o ? `${o.source}, ред ${o.row}` : (OURS[i.sheet] ?? i.sheet);
	}
	/** Липсващи листове от шаблона не значат нищо тук. */
	const result = $derived(done && { ...done.result, issues: done.result.issues.filter((i) => !/^Листът/.test(i.text)).map((i) => ({ ...i, text: i.text.replace(/ в лист „Обекти“/, ' сред имотите').replace(/ в лист „[^“]+“/, '') })) });
	const compared = $derived(done?.result.book ? [compareDues(done.result.book, done.t.dues), compareBalances(done.result.book, done.t.balances, last)].filter((x) => x !== null) : []);
	const notes = $derived([...(done?.t.notes ?? []), ...compared.map((c) => ({ ...c, origin: undefined }))].map((n) => ({ level: n.level, text: n.text, where: n.origin ? `${n.origin.source}${n.origin.row ? `, ред ${n.origin.row}` : ''}` : '' })));
</script>

<svelte:head><title>Данни от друго приложение — Domovapp</title></svelte:head>

<div class="wrap narrow">
	<header class="spread top"><Brand /><a class="btn" href={resolve('/import')}>Назад</a></header>
	<h1 class="title">Друго приложение или моя таблица</h1>
	<p class="muted">Domovapp разпознава колоните, а вие само проверявате. {t.place.nothingLeaves}</p>

	<div class="stack">
		<section class="card stack">
			<h2>1. Извадете данните</h2>
			<p>Стигат три неща: <strong>списък на имотите</strong>, <strong>кой колко дължи или е платил напред</strong> и <strong>колко пари има в касата</strong>. От следващия месец всичко се води в Domovapp, а старата история остава в старото приложение за справка.</p>
			<p class="muted small">Може и с историята: добавете справките за плащания и за сметки на входа. Тогава салдата трябва да са отпреди първия пренесен месец.</p>
			<details>
				<summary>Etaja.bg</summary>
				<ol>
					<li>„Дължими по обекти“: изтеглете я в Excel. В нея са имотите и какво дължат.</li>
					<li>За историята: „Плащания“ и „Разходи“ се изтеглят в Excel; справката „Матрица“ дава платеното по месеци.</li>
				</ol>
			</details>
			<details>
				<summary>Property-Manager.bg</summary>
				<ol>
					<li>В „Справки“ отбележете „Генериране на Excel файл“.</li>
					<li>Изтеглете „Обитатели (домова книга)“ и „Общи задължения на абонатите“.</li>
					<li>За историята: „Приходи и разходи“ и „Плащания по начин на плащане“.</li>
				</ol>
			</details>
			<details>
				<summary>LIVO</summary>
				<ol>
					<li>В модула „Принтиране“ изтеглете списъка с длъжници и плащанията в Excel.</li>
				</ol>
			</details>
			<details>
				<summary>еДомоуправител, Homie или друго</summary>
				<ol>
					<li>Потърсете „Експорт“, „Excel“ или „CSV“ в справките.</li>
					<li>Ако няма, отворете справката на екрана, изберете таблицата с мишката, копирайте я и я поставете по-долу.</li>
					<li>Ако и това не става, поискайте данните с готовото писмо.</li>
				</ol>
			</details>
			<details>
				<summary>Нямам достъп: готово писмо до фирмата</summary>
				<div class="stack in">
					<p class="small">Данните са на етажната собственост. Ако сменяте управителя, старият предава книгите и документите в 15 дни (чл. 23, ал. 7 от ЗУЕС). Писмото е образец, а не правен съвет.</p>
					<CopyText text={letter} label="Копирай писмото" />
				</div>
			</details>
			<p class="muted small">Упътванията са по публичните страници на приложенията към декември 2026 г. Менютата може вече да са други.</p>
		</section>

		<section class="card stack">
			<h2>2. Добавете таблиците</h2>
			<DropZone accept=".xlsx,.ods,.csv,.txt,.tsv,.xls,.html,.htm" multiple title="Изберете файлове .xlsx, .ods или .csv" hint="или ги пуснете тук, може няколко наведнъж" onfiles={open} />
			<label class="field">Или поставете копирана таблица
				<textarea rows="4" bind:value={pasted} placeholder={'Имот\tИме\tДължи\n1\tИван Примеров\t12,50'}></textarea>
			</label>
			<div><button class="btn small" onclick={paste} disabled={!pasted.trim()}>Добави поставената таблица</button></div>
			{#each errors as e (e)}<p class="notice err" role="alert">{e}</p>{/each}
			{#if template}<p class="notice warn">Това прилича на шаблона на Domovapp. Отворете го от <a href={resolve('/import/excel')}>„Excel шаблон“</a>, за да се прочете целият.</p>{/if}
		</section>

		{#if tables.length}
			<section class="card stack">
				<h2>3. Проверете какво е всяка таблица</h2>
				<p class="muted small">Над всяка колона пише като какво ще се внесе. Сменете го, ако не е познато.</p>
				{#each tables as t (t.id)}
					<fieldset class="t">
						<div class="spread">
							<strong>{t.source}</strong>
							<div class="row">
								<select class="inp" value={t.kind} onchange={(e) => set(t.id, { kind: e.currentTarget.value as TableKind }, true)} aria-label="Какво има в {t.source}">
									{#each Object.entries(TABLE_KIND) as [k, l] (k)}<option value={k}>{l}</option>{/each}
								</select>
								<button class="btn small" onclick={() => remove(t.id)}>Махни</button>
							</div>
						</div>
						{#if t.kind !== 'skip'}
							<div class="row opts">
								<label class="small">Заглавният ред е № <input class="inp n" type="number" min="1" max={t.rows.length} value={t.head + 1} onchange={(e) => set(t.id, { head: Math.min(t.rows.length, Math.max(1, Number(e.currentTarget.value) || 1)) - 1 }, true)} /></label>
								{#if isGrid(t.kind)}<label class="small">Година, ако не е написана <input class="inp y" type="number" min="2000" max="2100" value={t.year} onchange={(e) => set(t.id, { year: Number(e.currentTarget.value) || t.year }, true)} /></label>{/if}
								{#if t.cols.some((c) => ['amount', 'owes', 'ahead', 'balance', 'opening', 'paid'].includes(c) || c.startsWith('m:'))}
									<label class="check small"><input type="checkbox" checked={t.bgn} onchange={(e) => set(t.id, { bgn: e.currentTarget.checked })} /> Сумите са в лева</label>
								{/if}
								{#if t.cols.includes('opening') && !t.bgn}
									<label class="check small"><input type="checkbox" checked={t.bgnOpening} onchange={(e) => set(t.id, { bgnOpening: e.currentTarget.checked })} /> Само „Остатък отпреди“ е в лева</label>
								{/if}
								{#if t.cols.includes('balance') || t.cols.includes('opening')}
									<label class="small">Минус в {t.kind === 'units' ? 'салдото' : 'остатъка'} значи <select class="inp" value={t.minus} onchange={(e) => set(t.id, { minus: e.currentTarget.value as Table['minus'] })}><option value="owes">дължи</option><option value="ahead">платил е напред</option></select></label>
								{/if}
							</div>
							{#if t.kind === 'gridPay'}<p class="small">Внася се като <strong>платено</strong>. Ако числата са колко се пада на имота, изберете „Начислено по месеци“.</p>
							{:else if t.kind === 'gridDue'}<p class="small">Месеците не се внасят: дяловете Domovapp смята от сметките на входа и после ги сравнява с тази таблица.</p>{/if}
							<div class="tbl-wrap">
								<table class="tbl prev">
									<thead>
										<tr>
											{#each t.cols as f, i (i)}
												<th>
													<select class={['inp', f && 'on']} value={f} onchange={(e) => setCol(t, i, e.currentTarget.value)} aria-label="Колона {show(t.rows[t.head]?.[i]) || i + 1}">
														<option value="">— пропусни —</option>
														{#each fieldsFor(t.kind) as x (x.id)}<option value={x.id}>{x.label}</option>{/each}
														{#if isGrid(t.kind) && monthAbove(t, i)}<option value="m:{monthAbove(t, i)}">{monthLabel(monthAbove(t, i)!)}</option>{/if}
													</select>
												</th>
											{/each}
										</tr>
									</thead>
									<tbody>
										{#each t.rows.slice(t.head, bodyStart(t) + 4) as r, n (n)}
											<tr class={[n < bodyStart(t) - t.head && 'h']}>{#each t.cols as f, i (i)}<td class={[!f && 'skip']}>{show(r[i])}</td>{/each}</tr>
										{/each}
									</tbody>
								</table>
							</div>
							<p class="muted small">{t.rows.length - bodyStart(t) === 1 ? '1 ред' : `${t.rows.length - bodyStart(t)} реда`}. Редовете „Общо“ се пропускат.</p>
						{/if}
					</fieldset>
				{/each}
			</section>
		{/if}

		{#if used.length}
			<form class="card stack" onsubmit={check} oninput={reset}>
				<h2>4. Допълнете останалото</h2>
				{#if balances}
					<fieldset class="pick">
						<legend>Какво да се внесе?</legend>
						<label class="check"><input type="radio" bind:group={onlyBalances} value={true} /> <span><strong>Само остатъците</strong>{last ? ` след ${monthLabel(last)}` : '.'} Препоръчваме го: започвате на чисто, а старата таблица остава за справка.</span></label>
						<label class="check"><input type="radio" bind:group={onlyBalances} value={false} /> <span><strong>И старата история</strong>{first ? ` от ${monthLabel(first)}` : ''}: сметките, платеното и остатъкът отпреди. Domovapp смята всичко наново и го сравнява с вашите остатъци.</span></label>
					</fieldset>
				{/if}
				<div class="fields">
					<label class="field">Име на етажната собственост<input bind:value={name} placeholder="бл. 23, вх. А" required /></label>
					<label class="field">Първи месец в Domovapp<input type="month" bind:value={() => month, (v) => (start = v)} required /></label>
					<label class="field">Пари в касата преди него (€)<input inputmode="decimal" bind:value={cash} placeholder="0,00" /></label>
					{#if noFloor}<label class="field">Апартаменти на етаж<input type="number" min="1" max="50" bind:value={perFloor} placeholder="по желание" /></label>{/if}
					{#if noEntrance}<label class="field">Вход, където не е посочен<input bind:value={entrance} /></label>{/if}
				</div>
				<p class="muted small">{only ? `Пребройте касата към края на ${last ? monthLabel(last) : 'последния месец'} и напишете колко пари има наистина.` : `Салдата и касата са към деня преди първия месец.${first ? ` В таблиците най-ранният запис е от ${monthLabel(first)}.` : ''}`}</p>
				<div class="fields">
					<label class="field wide">Фонд „Ремонт“<select bind:value={fundMethod}>{#each Object.entries(FUND) as [k, l] (k)}<option value={k}>{l}</option>{/each}</select></label>
					{#if fundMethod === 'fixed' || fundMethod === 'idealParts'}<label class="field">{fundMethod === 'fixed' ? 'На имот на месец (€)' : 'Общо на месец (€)'}<input inputmode="decimal" bind:value={fundAmount} required /></label>{/if}
					{#if fundMethod !== 'off'}<label class="field">Събрано досега (€)<input inputmode="decimal" bind:value={fundOpening} placeholder="0,00" /></label>{/if}
				</div>
				{#if fundMethod !== 'off'}
					<label class="check small"><input type="checkbox" bind:checked={fundSeparate} /> Събира се отделно и има своя сметка</label>
					{#if extras}<label class="check small"><input type="checkbox" bind:checked={extrasFund} /> Плащат го и гаражите, паркоместата и мазетата</label>{/if}
				{/if}
				{#if categories.length}
					<div class="spread"><h3>Как се делят сметките</h3><button type="button" class="btn small" onclick={() => ((methods = Object.fromEntries(categories.map((c) => [c, 'equal']))), reset())}>Всичко по равно на имот</button></div>
					<div class="tbl-wrap">
						<table class="tbl rules">
							<thead><tr><th>Категория</th><th>Как се дели</th>{#if extras}<th>Кой плаща</th>{/if}<th>Етажи, които не плащат</th></tr></thead>
							<tbody>
								{#each categories as c (c)}
									<tr>
										<td>{c}</td>
										<td><select class="inp" aria-label="Как се дели {c}" bind:value={() => method(c), (v) => (methods[c] = v)}>{#each Object.entries(METHOD) as [k, l] (k)}<option value={k}>{l}</option>{/each}</select></td>
										{#if extras}<td><select class="inp" aria-label="Кой плаща {c}" bind:value={() => payers[c] ?? guessPayer(c, method(c)), (v) => (payers[c] = v)}>{#each Object.entries(PAYER) as [k, l] (k)}<option value={k}>{l}</option>{/each}</select></td>{/if}
										<td><input class="inp fl" placeholder="напр. 1" aria-label="Етажи, които не плащат {c}" bind:value={() => floors[c] ?? '', (v) => (floors[c] = v)} /></td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
					<p class="muted small">{only ? 'Тези правила важат за новите сметки.' : 'Дяловете се смятат наново по тези правила. Ако досега сте делили иначе, числата ще се различават.'}{noFloor && !perFloor ? ' За етажите попълнете и „Апартаменти на етаж“.' : ''}</p>
				{/if}
				<h3>Имоти, които не плащат</h3>
				<div class="fields">
					<label class="field">Освободени имоти<input bind:value={() => freed, (v) => (exempt = v)} placeholder="напр. 29" /></label>
					{#if freed.trim()}<label class="field">Причина<input bind:value={reason} placeholder="Домоуправител" /></label>{/if}
				</div>
				{#if exempt === null && freed}<p class="muted small">Предложен е, защото в таблицата няма нищо начислено. Изтрийте го, ако плаща.</p>{/if}
				{#if freed.trim() || anyFloors}<SharesPicker bind:value={shares} floors={anyFloors} />{/if}
				{#if formErr}<p class="notice err" role="alert">{formErr}</p>{/if}
				<div><button class="btn primary">Провери данните</button></div>
			</form>
		{/if}

		{#if result}
			{#key result}<ImportReview {result} step={5} {notes} {where} fix="Поправете го горе или във файла и проверете пак." />{/key}
			{#if result.ok && !notes.some((n) => n.level === 'error') && result.book}
				<p class="muted small">В началото: дължат общо {formatEur(result.book.units.reduce((s, u) => s + Math.max(0, -u.opening), 0))}, платили са напред {formatEur(result.book.units.reduce((s, u) => s + Math.max(0, u.opening), 0))}, в касата {formatEur(result.book.settings.openingCash)}. Сравнете ги със старите си записки.</p>
			{/if}
		{/if}
	</div>
</div>

<style>
	.narrow {
		max-width: 960px;
	}
	.top {
		margin-bottom: 18px;
	}
	h2 {
		margin: 0;
		font-size: 1.125rem;
	}
	h3 {
		margin: 4px 0 0;
		font-size: 0.9375rem;
	}
	p {
		margin: 0;
	}
	h1 + p {
		margin: 8px 0 18px;
	}
	summary {
		cursor: pointer;
		color: var(--primary);
		font-weight: 500;
	}
	ol {
		margin: 8px 0 4px;
		padding-left: 22px;
		display: grid;
		gap: 4px;
	}
	.in {
		margin-top: 10px;
	}
	textarea {
		resize: vertical;
		font-family: inherit;
	}
	.t {
		display: grid;
		gap: 10px;
		padding: 14px;
		border: 1px solid var(--line);
		border-radius: var(--radius-md);
	}
	.opts {
		gap: 8px 18px;
	}
	.inp.n {
		width: 66px;
		padding: 5px 8px;
	}
	.inp.y {
		width: 82px;
		padding: 5px 8px;
	}
	.pick {
		margin: 0;
		padding: 0;
		border: 0;
		display: grid;
		gap: 8px;
	}
	.pick legend {
		padding: 0;
		margin-bottom: 8px;
		font-weight: 600;
	}
	.pick .check {
		align-items: flex-start;
	}
	.fl {
		width: 90px;
		padding: 6px 8px;
	}
	.wide {
		grid-column: span 2;
	}
	.rules select {
		padding: 6px 8px;
		font-size: 0.875rem;
	}
	.prev th {
		padding: 4px 6px 4px 0;
	}
	.prev th select {
		max-width: 170px;
		padding: 5px 6px;
		font-size: 0.8125rem;
		color: var(--muted);
	}
	.prev th select.on {
		border-color: var(--primary);
		color: var(--primary);
		font-weight: 600;
	}
	.prev td {
		max-width: 200px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		padding: 5px 8px;
		font-size: 0.8125rem;
	}
	.prev .h td {
		font-weight: 600;
	}
	.prev td.skip {
		color: #9aa7af;
	}
	@media (max-width: 520px) {
		.wide {
			grid-column: auto;
		}
	}
</style>
