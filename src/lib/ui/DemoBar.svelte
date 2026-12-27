<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { store } from '../store/book.svelte.ts';
	import { DEMO, markDemo, restartDemo } from '../store/demo.ts';
	import { t } from '../texts/index.ts';

	/** Лентата над демото (RG-168): какво е това, другата гледна точка, отначало и изход. */
	let fresh = $state(false);
	async function again() {
		await restartDemo();
		await store.load(DEMO);
		await goto(resolve('/app'));
		fresh = true;
		setTimeout(() => (fresh = false), 4000);
	}
	function out() {
		markDemo(false);
		store.rec = null;
	}
</script>

<div class="bar">
	<div class="in">
		<p role="status">{fresh ? t.demo.fresh : t.demo.bar}</p>
		<div class="acts">
			<a href={resolve('/demo/neighbor')}>{t.demo.neighbor}</a>
			<button onclick={again}>{t.demo.again}</button>
			<a href={resolve('/demo')} onclick={out}>{t.demo.out}</a>
		</div>
	</div>
</div>

<style>
	.bar {
		background: var(--ink);
		color: #fff;
	}
	.in {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 4px 20px;
		max-width: 1180px;
		margin: 0 auto;
		padding: 6px 20px;
	}
	p {
		margin: 0;
		font-size: 0.9375rem;
		font-weight: 600;
	}
	.acts {
		display: flex;
		flex-wrap: wrap;
		gap: 0 18px;
		margin-left: -2px;
	}
	.acts > * {
		display: inline-flex;
		align-items: center;
		min-height: 40px;
		padding: 0 2px;
		border: 0;
		background: none;
		color: #a9dddf;
		font: inherit;
		font-size: 0.9375rem;
		font-weight: 600;
		text-decoration: underline;
		text-underline-offset: 3px;
		cursor: pointer;
	}
	.acts > :hover {
		color: #fff;
	}
	@media print {
		.bar {
			display: none;
		}
	}
</style>
