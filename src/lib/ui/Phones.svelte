<script lang="ts">
	import type { UsefulPhone } from '../core/types.ts';
	import { t } from '../texts/index.ts';
	import { callHref } from './call.ts';

	/** Важните телефони при съседа (RG-134): един ред е един голям бутон. */
	let { phones }: { phones: UsefulPhone[] } = $props();
	const list = $derived([{ name: t.home.emergency, phone: '112', note: undefined, href: 'tel:112' }, ...phones.map((p) => ({ ...p, href: callHref(p.phone) }))].filter((p) => p.href));
</script>

{#if phones.length}
	<details class="card">
		<summary>{t.home.phones}</summary>
		<ul>{#each list as p, i (i)}<li><a href={p.href}><span><strong>{p.name}</strong>{#if p.note}<small>{p.note}</small>{/if}</span><span class="num">{p.phone}</span></a></li>{/each}</ul>
	</details>
{/if}

<style>
	details {
		padding: 0;
	}
	summary {
		padding: 16px 20px;
		font-size: 1.125rem;
		font-weight: 600;
		cursor: pointer;
	}
	ul {
		margin: 0;
		padding: 0 20px 8px;
		list-style: none;
	}
	a {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 2px 14px;
		min-height: 52px;
		padding: 8px 0;
		border-top: 1px solid var(--line);
		text-decoration: none;
	}
	a > span {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	a strong {
		color: var(--ink);
	}
	small {
		display: block;
		color: var(--muted);
	}
	.num {
		font-weight: 700;
	}
</style>
