<script lang="ts">
	import Icon from './Icon.svelte';
	import type { IconName } from './icons.ts';

	let { icon, text, white = false }: { icon: IconName; text: string[]; white?: boolean } = $props();
</script>

<div class="feature">
	<span class={['tile', { white }]}><Icon name={icon} size={29} /></span>
	<div>
		<h3>{text[0]}</h3>
		<p>{text[1]}</p>
	</div>
</div>

<style>
	.feature {
		display: flex;
		align-items: flex-start;
		gap: 16px;
	}
	.feature > div {
		min-width: 0;
	}
	h3 {
		margin: 2px 0;
		font-size: 1.1875rem;
		line-height: 1.3;
	}
	p {
		margin: 0;
		color: var(--soft);
	}
</style>
