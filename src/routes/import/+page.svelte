<script lang="ts">
	import { asset, resolve } from '$app/paths';
	import { page } from '$app/state';
	import { t } from '#lib/texts/index.ts';
	import Brand from '#lib/ui/Brand.svelte';
	import Avatar from '#lib/ui/Avatar.svelte';
	import { ALL } from '#lib/ui/launch.ts';

	/** Дошъл е от отворена сграда: данните се предлагат за нея. */
	const into = $derived(page.url.searchParams.has('into'));
	const q = $derived(into ? '?into=1' : '');
</script>

<svelte:head><title>Внасяне на данни — Domovapp</title></svelte:head>

<div class="wrap narrow">
	<header class="spread top"><Brand /><a class="btn" href={into ? resolve('/app') : resolve('/start') + ALL}>Отказ</a><Avatar /></header>
	<h1 class="title">Откъде идват данните ви?</h1>
	<p class="muted">Навсякъде първо виждате проверка и преглед. Нищо не се записва, преди да потвърдите. {t.place.nothingLeaves}</p>

	<ul class="ways">
		<li class="card">
			<h2><a href="{resolve('/import/other')}{q}">Друго приложение или моя таблица</a></h2>
			<p>Etaja, Property-Manager, LIVO, еДомоуправител или ваш Excel. Отваряте справките или поставяте копирана таблица, а Domovapp разпознава колоните.</p>
			<p class="muted small">.xlsx, .ods, .csv, копирано от Excel или Google Sheets</p>
		</li>
		<li class="card">
			<h2><a href="{resolve('/import/ai')}{q}">С помощта на AI</a></h2>
			<p>Вашите данни, както и да са подредени. AI ги пренарежда по нашата чернова с готов текст, а вие внасяте резултата.</p>
			<p class="muted small">Таблици, списъци с контакти, PDF, снимки, тетрадка</p>
		</li>
		<li class="card">
			<h2><a href="{resolve('/import/excel')}{q}">Excel шаблон на Domovapp</a></h2>
			<p>Попълвате нашия файл и го отваряте. Най-пълният начин: имоти, хора, салда, правила, сметки и плащания.</p>
			<p class="small"><a class="up" href={asset('shablon/domovapp-primer-popalnen.xlsx')} download>Попълнен пример (Excel)</a></p>
		</li>
		{#if !into}
		<li class="card">
			<h2><a href={resolve('/new')}>Въвеждам на ръка</a></h2>
			<p>За малък вход е най-бързо: казвате броя на имотите и правилата, после допълвате салдата.</p>
		</li>
		<li class="card">
			<h2><a href="{resolve('/start')}{ALL}">Архив от Domovapp</a></h2>
			<p>От друго устройство или от предишния домоуправител. На началната страница изберете „Отвори архив“.</p>
		</li>
		{/if}
	</ul>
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
	.ways {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
		gap: 14px;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.ways li {
		position: relative;
		display: grid;
		gap: 8px;
		align-content: start;
	}
	.ways li:hover {
		border-color: var(--tone-line);
	}
	.ways h2 a {
		color: var(--primary);
		text-decoration: none;
	}
	/* Цялата карта води натам. */
	.ways h2 a::after {
		content: '';
		position: absolute;
		inset: 0;
		border-radius: var(--radius-lg);
	}
	.ways h2 a:focus-visible::after {
		outline: 3px solid var(--primary);
	}
	.up {
		position: relative;
		z-index: 1;
	}
	@media (max-width: 380px) {
		.ways {
			grid-template-columns: 1fr;
		}
	}
</style>
