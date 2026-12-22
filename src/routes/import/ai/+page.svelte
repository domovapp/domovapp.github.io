<script lang="ts">
	import { asset, resolve } from '$app/paths';
	import { addContacts, aiPrompt, checkAnswer, issuesForAi, readAnswer, readTemplate } from '#lib/import/ai.ts';
	import { readFile, readText } from '#lib/import/read.ts';
	import type { Sheet } from '#lib/import/xlsx.ts';
	import Brand from '#lib/ui/Brand.svelte';
	import CopyText from '#lib/ui/CopyText.svelte';
	import DropZone from '#lib/ui/DropZone.svelte';
	import ImportReview from '#lib/ui/ImportReview.svelte';
	import { todayIso } from '#lib/ui/labels.ts';

	const today = todayIso();
	const prompt = aiPrompt();
	const TABLES = '.xlsx,.ods,.csv,.txt';

	let answer = $state('');
	let source = $state('');
	let base = $state.raw<Sheet[] | null>(null);
	let error = $state('');
	/** Списъкът с контакти се добавя тук и не отива при AI. */
	let people = $state.raw<Sheet[]>([]);
	let peopleText = $state('');
	let peopleErr = $state('');

	const contacts = $derived(base && people.length ? addContacts(base, people, Number(today.slice(0, 4))) : null);
	const result = $derived(base ? checkAnswer(contacts?.sheets ?? base, today) : null);
	const toFix = $derived(result?.issues.some((i) => i.level !== 'info') ?? false);

	function take(read: () => Sheet[], name: string) {
		error = '';
		base = null;
		try {
			base = read();
			source = name;
		} catch (e) {
			error = (e as Error).message;
		}
	}
	async function open(f: File) {
		if (f.size > 20_000_000) return (error = 'Файлът е твърде голям (над 20 MB).');
		const data = new Uint8Array(await f.arrayBuffer());
		take(() => readTemplate(f.name, data), f.name);
	}
	async function openPeople(f: File) {
		peopleErr = '';
		try {
			people = readFile(f.name, new Uint8Array(await f.arrayBuffer()));
		} catch (e) {
			people = [];
			peopleErr = (e as Error).message;
		}
	}
	function pastePeople() {
		peopleErr = '';
		people = readText(peopleText);
	}
</script>

<svelte:head><title>С помощта на AI — Domovapp</title></svelte:head>

<div class="wrap narrow">
	<header class="spread top"><Brand /><a class="btn" href={resolve('/import')}>Назад</a></header>
	<h1 class="title">С помощта на AI</h1>
	<p class="muted">Имате таблица, списък или снимки, подредени по ваш начин? AI помощник ги пренарежда по черновата на Domovapp, а вие внасяте резултата тук.</p>

	<div class="stack">
		<p class="notice warn">Така данните ви отиват при външна услуга (ChatGPT, Gemini, Claude или друга). Махнете ЕГН и пароли. Имената и телефоните не са нужни за сметките: добавете ги после в стъпка 4, те остават в този браузър. Ако таблицата ви е обикновена, <a href={resolve('/import/other')}>опитайте първо без AI</a>.</p>

		<section class="card stack">
			<h2>1. Копирайте готовия текст</h2>
			<p class="muted small">В него са правилата и цялата чернова: кои листове и колони има и какво може да пише в тях.</p>
			<CopyText text={prompt} label="Копирай текста за AI" />
			<p class="muted small">Ако вашият AI прави Excel файлове, качете му и <a href={asset('shablon/domovapp-shablon.xlsx')} download>черновата като Excel</a>. Вижте и <a href={asset('shablon/domovapp-primer-popalnen.xlsx')} download>попълнен пример</a>.</p>
		</section>

		<section class="card stack">
			<h2>2. Дайте го на AI заедно с вашите данни</h2>
			<p class="muted small">Поставете текста и качете файла си: Excel, снимка или PDF. От Google Sheets изберете „Файл“, „Изтегляне“, „Microsoft Excel“ или просто копирайте клетките. Ако AI ви попита нещо, отговорете му.</p>
		</section>

		<section class="card stack">
			<h2>3. Върнете резултата тук</h2>
			<label class="field">Отговорът на AI като текст
				<textarea rows="6" bind:value={answer} placeholder={'### Сграда\nПоле;Стойност\nИме;бл. 7, вх. А\n…'}></textarea>
			</label>
			<div class="row"><button class="btn primary" disabled={!answer.trim()} onclick={() => take(() => readAnswer(answer), '')}>Провери текста</button></div>
			<DropZone accept={TABLES} title={source || 'Или изберете файла от AI'} hint=".xlsx, .ods, .csv, .txt" onfiles={([f]) => open(f)} />
			{#if error}<p class="notice err" role="alert">{error}</p>{/if}
		</section>

		{#if base && result}
			<section class="card stack">
				<h2>4. Контакти на съседите <span class="muted">(по желание)</span></h2>
				<p class="muted small">Списък с колони за имот, име, телефон и имейл. Чете се в този браузър и не отива при AI.</p>
				<DropZone accept={TABLES} title="Изберете списъка с контакти" hint="или го поставете отдолу" onfiles={([f]) => openPeople(f)} />
				<label class="field">Копирана таблица<textarea rows="3" bind:value={peopleText} placeholder="Апартамент	Име	Телефон	Имейл"></textarea></label>
				<div class="row"><button class="btn" disabled={!peopleText.trim()} onclick={pastePeople}>Добави контактите</button></div>
				{#if peopleErr}<p class="notice err" role="alert">{peopleErr}</p>{/if}
				{#if contacts}
					<p class={['notice', (!contacts.count || contacts.unknown.length) && 'warn']} role="status">
						{contacts.count ? `Добавени контакти за ${contacts.count === 1 ? '1 имот' : `${contacts.count} имота`}.` : 'Не намерих контакти. Трябва заглавен ред с „Апартамент“ и „Име“, „Телефон“ или „Имейл“.'}
						{contacts.unknown.length ? `Не намерих тези имоти или са в няколко входа: ${contacts.unknown.slice(0, 15).join(', ')}${contacts.unknown.length > 15 ? ` и още ${contacts.unknown.length - 15}` : ''}.` : ''}
					</p>
				{/if}
			</section>

			{#key result}<ImportReview {result} step={5} fix="Копирайте бележките, дайте ги на AI и поставете новия отговор в стъпка 3." />{/key}
			{#if toFix}
				<section class="card stack">
					<p class="muted small">Не поправяйте на ръка. Върнете бележките на AI в същия разговор.</p>
					<CopyText text={issuesForAi(result.issues)} label="Копирай бележките за AI" />
				</section>
			{/if}
			<p class="muted small">AI греши в цифри, особено от ръкопис. Сравнете касата, броя на имотите и няколко сметки с вашите записки, преди да внесете.</p>
		{/if}
	</div>
</div>

<style>
	.narrow {
		max-width: 860px;
	}
	.top {
		margin-bottom: 18px;
	}
	h2 {
		margin: 0;
		font-size: 1.125rem;
	}
	p {
		margin: 0;
	}
	h1 + p {
		margin: 8px 0 18px;
	}
	textarea {
		width: 100%;
		resize: vertical;
	}
</style>
