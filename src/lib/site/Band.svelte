<script lang="ts">
	import type { Snippet } from 'svelte';

	/** Лента с текст вляво и снимка до края на екрана вдясно. */
	let { photo, alt, position = '50% 50%', eager = false, children }: { photo: string; alt: string; position?: string; eager?: boolean; children: Snippet } = $props();
</script>

<section class="band">
	<div class="txt"><div>{@render children()}</div></div>
	<img src={photo} {alt} width="1200" height="800" style:object-position={position} loading={eager ? 'eager' : 'lazy'} />
</section>

<style>
	.band {
		display: flex;
		flex-wrap: wrap-reverse;
		align-items: stretch;
		background: var(--primary);
		color: #fff;
	}
	.txt {
		flex: 1 1 420px;
		min-width: 0;
		display: flex;
		justify-content: flex-end;
	}
	.txt > div {
		align-self: center;
		width: 100%;
		max-width: 580px;
		padding: 56px 48px 56px 24px;
	}
	img {
		flex: 1 1 420px;
		min-width: 0;
		width: 100%;
		height: auto;
		min-height: 300px;
		max-height: 460px;
		object-fit: cover;
		display: block;
	}
	@media (max-width: 640px) {
		.txt,
		img {
			flex-basis: 100%;
		}
		.txt > div {
			padding: 44px 24px 52px;
		}
	}
</style>
