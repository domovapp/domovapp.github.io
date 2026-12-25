<script lang="ts">
	import type { Draft } from '../../import/draft.ts';
	import { t } from '../../texts/index.ts';
	import type { Field } from './fields.ts';

	interface Props {
		field: Field;
		/** За кой ред е полето: четецът на екрана чува „Етаж, Ап. 7“. */
		of: string;
		onset: (d: Draft) => void;
	}
	let { field, of, onset }: Props = $props();

	const unread = $derived(field.value && ((field.type === 'month' && !/^\d{4}-\d{2}$/.test(field.value)) || (field.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(field.value))));
	/** „12.5“ и „1 234,50 €“ стават „12,50“ и „1234,50“; каквото не е число, остава и се казва като грешка. */
	function tidy(raw: string): string {
		const s = raw.trim();
		if (field.type !== 'money' && field.type !== 'int' && field.type !== 'num') return s;
		const n = s.replace(/[\s€%]/g, '').replace(/−/g, '-').replace('.', ',');
		if (!/^-?\d+(,\d+)?$/.test(n)) return s;
		if (field.type !== 'money') return n;
		const [whole, part = ''] = n.split(',');
		return part.length > 2 ? n : `${whole},${part.padEnd(2, '0')}`;
	}
	function change(el: HTMLInputElement | HTMLSelectElement) {
		const next = field.type === 'select' ? el.value : tidy(el.value);
		el.value = next;
		if (next !== field.value) onset(field.set(next));
	}
	/** Докато годината се пише цифра по цифра, браузърът вече казва „0002“: чака се цялата. */
	const soon = (el: HTMLInputElement) => (el.value && Number(el.value.slice(0, 4)) < 1990 ? undefined : change(el));
</script>

<label class={['cell', field.type, field.was !== undefined && 'fixed']}>
	<span class="l">{field.label}</span>
	{#if field.type === 'select'}
		<select class="inp" value={field.value} aria-label="{field.label}, {of}" onchange={(e) => change(e.currentTarget)}>
			{#each field.options ?? [] as [v, l] (v)}<option value={v}>{l}</option>{/each}
		</select>
	{:else if field.type === 'month' || field.type === 'date'}
		<input class="inp" type={field.type} value={unread ? '' : field.value} aria-label="{field.label}, {of}" onchange={(e) => soon(e.currentTarget)} onblur={(e) => (e.currentTarget.value || !unread) && change(e.currentTarget)} />
	{:else}
		<input class="inp" type="text" inputmode={field.type === 'text' ? undefined : field.type === 'int' ? 'text' : 'decimal'} autocomplete="off" value={field.value} aria-label="{field.label}, {of}" onchange={(e) => change(e.currentTarget)} />
	{/if}
	{#if unread}<small class="due">{t.review.unread(field.value)}</small>{/if}
	{#if field.was !== undefined}<small>{t.review.was(field.was)}</small>{/if}
</label>

<style>
	.cell {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		align-content: start;
		gap: 4px;
		min-width: 0;
		font-size: 0.8125rem;
		color: var(--muted);
	}
	.inp {
		width: 100%;
		padding: 7px 9px;
	}
	.money .inp,
	.int .inp,
	.num .inp {
		text-align: right;
		font-variant-numeric: tabular-nums;
	}
	.fixed .inp {
		border-color: var(--tone-line);
		background: var(--tone-tint);
	}
	small {
		overflow-wrap: anywhere;
	}
</style>
