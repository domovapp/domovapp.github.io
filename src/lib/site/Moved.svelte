<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import Frame from './Frame.svelte';
	import Icon from './Icon.svelte';

	/** Старият адрес на част от „Изтегляне“. Каквото е след #, отива с човека: /install#mac отваря стъпките за Mac. */
	let { to, name, was = {} }: { to: string; name: string; was?: Record<string, string> } = $props();
	onMount(() => {
		const hash = location.hash.slice(1);
		void goto(`${resolve('/download')}#${was[hash] ?? (hash || to)}`, { replaceState: true });
	});
</script>

<svelte:head>
	<!-- eslint-disable-next-line svelte/no-at-html-tags — собствен адрес -->
	{@html `<noscript><meta http-equiv="refresh" content="0; url=${resolve('/download')}#${to}"></noscript>`}
</svelte:head>

<Frame here="/download">
	<section class="in">
		<h1 class="big">{name}</h1>
		<a class="go" href="{resolve('/download')}#{to}"><Icon name="arrow-right" size={22} tone="light" />{name}</a>
	</section>
</Frame>

<style>
	section {
		padding-top: 72px;
	}
</style>
