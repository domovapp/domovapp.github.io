<script lang="ts">
	import type { Issue } from '../core/types.ts';
	import { t } from '../texts/index.ts';
	import { dateBg } from './labels.ts';

	let { steps }: { steps: Issue['steps'] } = $props();
</script>

{#if steps.length}
	<ol>{#each steps as s, i (i)}<li><span class="muted small">{dateBg(s.date)}</span> <strong class="small">{t.issues.state[s.state]}</strong>{#if s.text}<span class="txt small">{s.text}</span>{/if}</li>{/each}</ol>
{/if}

<style>
	ol {
		display: grid;
		gap: 6px;
		margin: 0;
		padding: 0 0 0 12px;
		border-left: 3px solid var(--line);
		list-style: none;
	}
	.txt {
		display: block;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
</style>
