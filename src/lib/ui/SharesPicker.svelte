<script lang="ts">
	import type { SharesRule } from '../core/timeline.ts';
	import { SHARE_TO } from './labels.ts';

	interface Props {
		value: SharesRule;
		/** Има ли категории с етажи или имоти, които не ги плащат. */
		floors: boolean;
	}
	let { value = $bindable(), floors }: Props = $props();
	const id = $props.id();
</script>

<fieldset>
	<legend>Когато имот е освободен, делът му:</legend>
	{#each Object.entries(SHARE_TO) as [k, l] (k)}
		<label class="check"><input type="radio" name="{id}-ex" value={k} bind:group={value.exempt} /> {l}</label>
	{/each}
</fieldset>
{#if floors}
	<fieldset>
		<legend>Когато етаж или имот не плаща само дадена категория, делът му:</legend>
		{#each Object.entries(SHARE_TO) as [k, l] (k)}
			<label class="check"><input type="radio" name="{id}-fl" value={k} bind:group={value.excluded} /> {l}</label>
		{/each}
	</fieldset>
{/if}
{#if value.exempt === 'cash' || (floors && value.excluded === 'cash')}
	<p class="muted small">Касата плаща цялата сметка, но събира от имотите по-малко. Разликата намалява общите пари и се вижда в „Сметки“ за всеки месец.</p>
{/if}

<style>
	fieldset {
		margin: 0;
		padding: 0;
		border: 0;
		display: grid;
		gap: 6px;
	}
	legend {
		padding: 0;
		margin-bottom: 6px;
		font-size: 0.875rem;
	}
	p {
		margin: 0;
	}
</style>
