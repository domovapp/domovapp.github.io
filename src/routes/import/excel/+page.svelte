<script lang="ts">
	import { asset, resolve } from '$app/paths';
	import { importBook, type ImportResult } from '#lib/import/importer.ts';
	import { readTemplate } from '#lib/import/ai.ts';
	import { t } from '#lib/texts/index.ts';
	import Brand from '#lib/ui/Brand.svelte';
	import DropZone from '#lib/ui/DropZone.svelte';
	import ImportReview from '#lib/ui/ImportReview.svelte';
	import { todayIso } from '#lib/ui/labels.ts';

	const TEMPLATE = 'shablon/domovapp-shablon.xlsx';
	const EXAMPLE = 'shablon/domovapp-primer-popalnen.xlsx';

	let fileName = $state('');
	let example = $state(false);
	let result = $state.raw<ImportResult | null>(null);
	let error = $state('');

	async function open(file: Blob, name: string, isExample = false) {
		error = '';
		result = null;
		fileName = name;
		example = isExample;
		try {
			if (file.size > 20_000_000) throw new Error('Файлът е твърде голям (над 20 MB).');
			result = importBook(readTemplate(name, new Uint8Array(await file.arrayBuffer())), todayIso());
		} catch (e) {
			error = (e as Error).message;
		}
	}
	async function openExample() {
		try {
			await open(await (await fetch(asset(EXAMPLE))).blob(), 'Попълнен пример', true);
		} catch {
			error = 'Примерът не се зареди. Изтеглете го и го отворете оттук.';
		}
	}
</script>

<svelte:head><title>Excel шаблон — Domovapp</title></svelte:head>

<div class="wrap narrow">
	<header class="spread top"><Brand /><a class="btn" href={resolve('/import')}>Назад</a></header>
	<h1 class="title">Excel шаблон</h1>
	<p class="muted">Прехвърлете домовата си книга наведнъж. {t.place.nothingLeaves}</p>

	<div class="stack">
		<section class="card stack primer">
			<div>
				<h2>Първо вижте попълнен пример</h2>
				<p class="muted small gap">Измислен блок с два входа, 14 имота и три месеца. Всеки лист е попълнен: хора, салда, категории, освободени, сметки, плащания.</p>
			</div>
			<div class="row">
				<a class="btn" href={asset(EXAMPLE)} download>Изтегли попълнения пример</a>
				<button class="btn" onclick={openExample}>Отвори примера тук</button>
			</div>
		</section>

		<section class="card stack">
			<h2>1. Попълнете празния шаблон</h2>
			<p class="muted small">За начало стигат листовете „Сграда“, „Входове“ и „Обекти“. Сметките и плащанията може да ги добавите във файла или после в Domovapp.</p>
			<div class="row"><a class="btn primary" href={asset(TEMPLATE)} download>Изтегли празния шаблон</a></div>
		</section>

		<section class="card stack">
			<h2>2. Отворете попълнения файл</h2>
			<DropZone
				accept=".xlsx,.ods,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
				title={fileName || 'Изберете файл .xlsx или .ods'}
				hint={fileName ? 'Натиснете, за да изберете друг или поправения файл' : 'или го пуснете тук'}
				onfiles={([f]) => open(f, f.name)}
			/>
			{#if error}<p class="notice err" role="alert">{error}</p>{/if}
			<p class="muted small">Таблицата ви е друга, не е по шаблона? <a href={resolve('/import/other')}>Внесете я като своя таблица</a> или <a href={resolve('/import/ai')}>дайте на AI да я пренареди</a>.</p>
		</section>

		{#if result}
			{#if example}<p class="notice">Това е примерът с измислени данни. Може да го внесете, за да разгледате приложението, и после да го изтриете от „Настройки“.</p>{/if}
			{#key result}<ImportReview {result} step={3} {example} />{/key}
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
	.primer {
		background: var(--tone-tint);
		border-color: var(--tone-line);
	}
	.gap {
		margin-top: 6px;
	}
</style>
