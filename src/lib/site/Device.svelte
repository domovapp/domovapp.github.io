<script lang="ts">
	import type { Snippet } from 'svelte';

	/**
	 * Телефон или таблет, какъвто всеки познава, без да е на някоя марка: метален ръб, черна рамка, малка камера, бутони
	 * отстрани. Всичко е в части от ширината (cqw), за да е еднакво на всякаква големина. Вътре е снимка или живата програма.
	 */
	let { kind = 'phone', children }: { kind?: 'phone' | 'tablet'; children: Snippet } = $props();
</script>

<div class={['device', kind]}>
	<div class="case">
		<i class="key a"></i><i class="key b"></i>
		<div class="glass">
			<div class="screen">
				<div class="status" aria-hidden="true">
					<span>10:24</span>
					<svg viewBox="0 0 62 14" fill="currentColor"><path d="M0 10h3v4H0zM5 7h3v7H5zM10 4h3v10h-3zM15 1h3v13h-3z" /><path d="M32 3c-3 0-5.700 1.200-7.700 3l1.500 1.700C27.400 6.200 29.600 5.200 32 5.200s4.600 1 6.200 2.500L39.700 6C37.700 4.200 35 3 32 3zm0 4.500c-1.800 0-3.400.7-4.600 1.800l1.500 1.700a4.700 4.700 0 0 1 6.200 0l1.500-1.700A6.900 6.900 0 0 0 32 7.500zm0 4.100-1.900 1 1.900 1.400 1.900-1.400z" /><path fill-rule="evenodd" d="M45 2h13a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H45a2 2 0 0 1-2-2V4c0-1.100.9-2 2-2zm.4 1.500c-.5 0-.9.4-.9.9v6.200c0 .5.4.9.9.9h12.200c.5 0 .9-.4.9-.9V4.400c0-.5-.4-.9-.9-.9zM46 5h8.500v5H46zM60.800 5.500h1.200v4h-1.200z" /></svg>
				</div>
				<div class="view">{@render children()}</div>
				{#if kind === 'phone'}<i class="foot"></i>{/if}
			</div>
			<i class="cam"></i>
		</div>
	</div>
</div>

<style>
	.device {
		/* Части от ширината на устройството. */
		--edge: 1.15cqw;
		--bezel: 2.5cqw;
		--round: 13cqw;
		width: 100%;
		container-type: inline-size;
	}
	.case {
		position: relative;
		padding: var(--edge);
		border-radius: var(--round);
		background: linear-gradient(100deg, #59636a 0, #c3cbce 3%, #6c767d 8%, #4b555c 50%, #6c767d 92%, #c3cbce 97%, #59636a 100%);
		box-shadow:
			0 0 0 0.25cqw #2a3238,
			0 1.5cqw 3cqw rgb(19 33 43 / 0.18),
			0 9cqw 18cqw -4cqw rgb(19 33 43 / 0.42);
	}
	.key {
		position: absolute;
		z-index: -1;
		width: 1.4cqw;
		border-radius: 0.6cqw;
		background: linear-gradient(90deg, #39434a, #9aa4a9);
	}
	/* Сила на звука отляво, включване отдясно. */
	.key.a {
		left: -1cqw;
		top: 41cqw;
		height: 29cqw;
	}
	.key.b {
		right: -1cqw;
		top: 50cqw;
		height: 17cqw;
		transform: scaleX(-1);
	}
	.glass {
		position: relative;
		padding: var(--bezel);
		border-radius: calc(var(--round) - var(--edge));
		background: #0c1114;
	}
	.screen {
		position: relative;
		display: flex;
		flex-direction: column;
		aspect-ratio: 390 / 882;
		border-radius: calc(var(--round) - var(--edge) - var(--bezel));
		background: var(--bg);
		overflow: hidden;
		/* Заоблените ъгли режат и в Safari. */
		isolation: isolate;
	}
	.status {
		flex: none;
		display: flex;
		align-items: center;
		justify-content: space-between;
		height: 9cqw;
		padding: 1cqw 6.5cqw 0;
		color: var(--ink);
		font-size: 3.5cqw;
		font-weight: 600;
		line-height: 1;
		font-variant-numeric: tabular-nums;
	}
	.status svg {
		width: 15cqw;
		height: auto;
	}
	.view {
		flex: 1;
		min-height: 0;
		overflow: hidden;
	}
	.view > :global(img),
	.view > :global(iframe) {
		display: block;
		width: 100%;
		height: 100%;
		border: 0;
		object-fit: cover;
		object-position: 50% 0;
	}
	.cam {
		position: absolute;
		top: calc(var(--bezel) + 2.9cqw);
		left: 50%;
		width: 3.9cqw;
		height: 3.9cqw;
		border-radius: 50%;
		background: radial-gradient(circle at 38% 36%, #3f5f78 0 12%, #16232d 30%, #05080a 62%);
		transform: translateX(-50%);
	}
	/* Мястото за жеста „към началото“, под менюто на програмата. */
	.foot {
		flex: none;
		height: 4.8cqw;
		background: linear-gradient(#13212b, #13212b) 50% 38% / 30cqw 1cqw no-repeat #fff;
	}

	.tablet {
		--edge: 0.55cqw;
		--bezel: 2.6cqw;
		--round: 4.2cqw;
	}
	.tablet .case {
		box-shadow:
			0 0 0 0.12cqw #2a3238,
			0 0.8cqw 1.6cqw rgb(19 33 43 / 0.16),
			0 4cqw 9cqw -2cqw rgb(19 33 43 / 0.4);
	}
	.tablet .screen {
		aspect-ratio: 4 / 3;
	}
	.tablet .status {
		height: 3cqw;
		padding: 0.4cqw 2cqw 0;
		font-size: 1.4cqw;
	}
	.tablet .status svg {
		width: 6cqw;
	}
	/* При таблета камерата е в рамката. */
	.tablet .cam {
		top: 0.95cqw;
		width: 0.95cqw;
		height: 0.95cqw;
	}
	.tablet .key.a {
		left: 9cqw;
		top: -0.45cqw;
		width: 9cqw;
		height: 0.7cqw;
	}
	.tablet .key.b {
		right: -0.45cqw;
		top: 7cqw;
		width: 0.7cqw;
		height: 6cqw;
	}
</style>
