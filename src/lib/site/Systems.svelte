<script lang="ts">
	import { site } from '#lib/texts/index.ts';
	import Icon from './Icon.svelte';
	import { SYSTEMS, type System } from './system.ts';

	/** Изборът на система: на началната страница и на „Изтегляне“. */
	let { system = $bindable(), onpick }: { system: System; onpick?: () => void } = $props();
	const d = site.download;
</script>

<div class="systems" role="group" aria-label={d.system}>
	{#each SYSTEMS as s (s.id)}
		<button type="button" aria-pressed={system === s.id} onclick={() => { system = s.id; onpick?.(); }}><Icon name={s.icon} size={38} tone={system === s.id ? '' : 'light'} />{s.id === 'phone' ? d.phone : s.id}</button>
	{/each}
</div>

<style>
	.systems {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(5.75rem, 1fr));
		gap: 10px;
	}
	.systems button {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 6px;
		min-height: 98px;
		padding: 12px 4px;
		border: 2px solid var(--tone);
		border-radius: 18px;
		background: none;
		color: #fff;
		font-weight: 600;
		cursor: pointer;
		transition: background 0.15s ease;
	}
	.systems button:hover {
		background: rgba(133, 206, 209, 0.16);
	}
	.systems button[aria-pressed='true'] {
		border-color: #fff;
		background: #fff;
		color: var(--primary);
	}
</style>
