<script lang="ts">
	import { asset } from '$app/paths';

	const features = [
		{ img: 'brand/spot-all-paid.webp', title: 'Кой е платил', text: 'Всеки имот е прозорец: светъл, когато е платено, червен, когато дължи.' },
		{ img: 'brand/spot-empty-book.webp', title: 'Всичко е записано', text: 'Всяко плащане и всяка сметка остават в историята. Нищо не изчезва.' },
		{ img: 'brand/spot-vote.webp', title: 'Решения без събрание', text: 'Допитвания и гласуване за дребните неща, с протокол накрая. Скоро.' },
		{ img: 'brand/spot-report.webp', title: 'Месечен отчет', text: 'Щом сметките на месеца са въведени, всеки съсед вижда своя дял.' }
	] as const;
</script>

<ul class="features">
	{#each features as f (f.img)}
		<li class="card">
			<img src={asset(f.img)} alt="" width="110" height="110" loading="lazy" />
			<h3>{f.title}</h3>
			<p>{f.text}</p>
		</li>
	{/each}
</ul>

<style>
	.features {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: 16px;
	}
	li {
		text-align: center;
	}
	img {
		display: block;
		margin: 0 auto 8px;
	}
	h3 {
		margin: 0 0 6px;
		font-size: 1rem;
	}
	p {
		margin: 0;
		font-size: 0.875rem;
		line-height: 1.45;
		color: var(--muted);
	}
	@media (max-width: 900px) {
		.features {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}
	@media (max-width: 520px) {
		.features {
			grid-template-columns: 1fr;
		}
	}
</style>
