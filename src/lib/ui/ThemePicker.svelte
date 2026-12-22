<script lang="ts">
	import type { Theme } from '../core/types.ts';
	import { t } from '../texts/index.ts';
	import { THEMES } from './theme.ts';

	interface Props {
		value: Theme;
		onpick?: (id: Theme) => void;
	}
	let { value = $bindable('aqua'), onpick }: Props = $props();
	const id = $props.id();
</script>

<div class="themes" role="radiogroup" aria-label={t.look.title}>
	{#each THEMES as th (th.id)}
		<label class={[value === th.id && 'on']} style:--door={th.door}>
			<input type="radio" name={id} value={th.id} bind:group={value} onchange={() => onpick?.(th.id)} />
			<svg viewBox="0 0 48 44" width="48" height="44" aria-hidden="true">
				<path d="M24 1 46 13H2z" fill={th.wall} />
				<rect x="5" y="13" width="38" height="30" fill={th.roof} stroke={th.wall} stroke-width="3" />
				{#each [[10, 18], [20.5, 18], [31, 18], [10, 28], [31, 28]] as [x, y], i (i)}<rect {x} {y} width="7" height="6.5" rx="1.5" fill={i === 1 ? '#b3261e' : '#85ced1'} />{/each}
				<path d="M20 43V32a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v11z" fill={th.door} />
			</svg>
			<span>{t.look.themes[th.id]}</span>
		</label>
	{/each}
</div>

<style>
	.themes {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(92px, 1fr));
		gap: 8px;
		max-width: 640px;
	}
	label {
		position: relative;
		display: grid;
		justify-items: center;
		gap: 6px;
		padding: 10px 6px 8px;
		border: 2px solid var(--line);
		border-radius: var(--radius-md);
		font-size: 0.8125rem;
		text-align: center;
		cursor: pointer;
	}
	label.on {
		border-color: var(--door);
		font-weight: 600;
	}
	input {
		position: absolute;
		opacity: 0;
	}
	label:focus-within {
		outline: 3px solid var(--door);
		outline-offset: 2px;
	}
</style>
