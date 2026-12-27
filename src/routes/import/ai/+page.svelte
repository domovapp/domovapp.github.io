<script lang="ts">
	import { onMount } from 'svelte';
	import { asset, resolve } from '$app/paths';
	import { addContacts, aiPrompt, issuesForAi, readAnswer, readTemplate, type Contacts } from '#lib/import/ai.ts';
	import { readFile, readText } from '#lib/import/read.ts';
	import type { Sheet } from '#lib/import/xlsx.ts';
	import Brand from '#lib/ui/Brand.svelte';
	import Avatar from '#lib/ui/Avatar.svelte';
	import CopyText from '#lib/ui/CopyText.svelte';
	import DropZone from '#lib/ui/DropZone.svelte';
	import ImportReview from '#lib/ui/ImportReview.svelte';
	import { Review } from '#lib/ui/review/state.svelte.ts';

	const prompt = aiPrompt();
	const TABLES = '.xlsx,.ods,.csv,.txt';

	let answer = $state('');
	let error = $state('');
	/** Прочетеният отговор. След презареждане продължава оттам, докъдето е стигнал. */
	let review = $state.raw<Review | null>(null);
	onMount(() => void (review = Review.restore('ai')));
	/** Списъкът с контакти се добавя тук и не отива при AI. */
	let contacts = $state.raw<Contacts | null>(null);
	let peopleText = $state('');
	let peopleErr = $state('');
	const toFix = $derived(review?.view.result.issues.some((i) => i.level !== 'info') ?? false);

	function take(read: () => Sheet[], name: string) {
		error = '';
		contacts = null;
		try {
			review = new Review('ai', name, read());
		} catch (e) {
			error = (e as Error).message;
		}
	}
	async function open(f: File) {
		if (f.size > 20_000_000) return (error = 'Файлът е твърде голям (над 20 MB).');
		const data = new Uint8Array(await f.arrayBuffer());
		take(() => readTemplate(f.name, data), f.name);
	}
	function add(lists: Sheet[]) {
		if (!review) return;
		contacts = addContacts(review.base.sheets, lists, Number(review.today.slice(0, 4)));
		if (contacts.count) review.rebase(contacts.sheets);
	}
	async function openPeople(f: File) {
		peopleErr = '';
		try {
			add(readFile(f.name, new Uint8Array(await f.arrayBuffer())));
		} catch (e) {
			peopleErr = (e as Error).message;
		}
	}
	function pastePeople() {
		peopleErr = '';
		add(readText(peopleText));
	}
</script>

<svelte:head><title>С помощта на AI — Domovapp</title></svelte:head>

<div class={['wrap', !review && 'narrow']}>
	<header class="spread top"><Brand /><a class="btn" href={resolve('/import')}>Назад</a><Avatar /></header>
	{#if review}
		<div class="stack">
			<p class="notice warn">AI греши в цифри, особено от ръкопис. Сравнете касата, броя на имотите и няколко сметки с вашите записки, преди да продължите.</p>
			<details class="card">
				<summary><strong>Контакти на съседите</strong> <span class="muted">(по желание)</span></summary>
				<div class="stack inner">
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
				</div>
			</details>
			{#if toFix}
				<details class="card">
					<summary><strong>Много е за поправяне?</strong> Върнете бележките на AI</summary>
					<div class="stack inner">
						<p class="muted small">Поставете ги в същия разговор, а новия отговор отворете с „Друг файл“.</p>
						<CopyText text={issuesForAi(review.view.result.issues)} label="Копирай бележките за AI" />
					</div>
				</details>
			{/if}
			{#key review}<ImportReview r={review} onclose={() => ((review = null), (contacts = null))} />{/key}
		</div>
	{:else}
	<h1 class="title">С помощта на AI</h1>
	<p class="muted">Имате таблица, списък или снимки, подредени по ваш начин? AI помощник ги пренарежда по черновата на Domovapp, а вие внасяте резултата тук.</p>

	<div class="stack">
		<p class="notice warn">Така данните ви отиват при външна услуга (ChatGPT, Gemini, Claude или друга). Махнете ЕГН и пароли. Имената и телефоните не са нужни за сметките: добавете ги след това тук, те остават в този браузър. Ако таблицата ви е обикновена, <a href={resolve('/import/other')}>опитайте първо без AI</a>.</p>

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
			<div class="row"><button class="btn primary" disabled={!answer.trim()} onclick={() => take(() => readAnswer(answer), 'отговорът на AI')}>Провери текста</button></div>
			<DropZone accept={TABLES} title="Или изберете файла от AI" hint=".xlsx, .ods, .csv, .txt" onfiles={([f]) => open(f)} />
			{#if error}<p class="notice err" role="alert">{error}</p>{/if}
		</section>
	</div>
	{/if}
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
	summary {
		cursor: pointer;
	}
	.inner {
		margin-top: 14px;
	}
	textarea {
		width: 100%;
		resize: vertical;
	}
</style>
