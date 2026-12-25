<script lang="ts">
	import { t } from '../texts/index.ts';
	import { callHref } from './call.ts';

	export interface Sees {
		showDebts?: boolean;
		callPhone?: string;
		callName?: string;
	}
	interface Props {
		value: Sees;
		/** Само смененото. */
		onset: (x: Sees) => unknown;
		/** При създаване: казва къде се сменя после. */
		creating?: boolean;
		/** Номерът пред заглавието в „Нова етажна собственост“. */
		title?: string;
	}
	/** Какво виждат съседите (RG-131): същото при създаване, след внасяне и в „Съседи“. */
	let { value, onset, creating = false, title = t.folk.sees }: Props = $props();
	const f = t.folk;
	const id = $props.id();
	let err = $state('');
	function call(raw: string) {
		const next = raw.trim();
		err = next && !callHref(next) ? f.callBad : '';
		if (!err && next !== (value.callPhone ?? '')) onset({ callPhone: next || undefined });
	}
</script>

<section class="card stack">
	<h2>{title}</h2>
	<fieldset>
		<legend>{f.debts}</legend>
		<label class="check"><input type="radio" name="{id}-debts" checked={!value.showDebts} onchange={() => onset({ showDebts: undefined })} /> {f.debtsNo}</label>
		<label class="check"><input type="radio" name="{id}-debts" checked={!!value.showDebts} onchange={() => onset({ showDebts: true })} /> {f.debtsYes}</label>
	</fieldset>
	<p class="muted small">{f.debtsLead}</p>
	<label class="field">{f.callPhone}<input class="inp" type="tel" value={value.callPhone ?? ''} onchange={(e) => call(e.currentTarget.value)} autocomplete="off" placeholder="0888 123 456" maxlength="30" aria-invalid={!!err} /></label>
	{#if err}<p class="notice err" role="alert">{err}</p>{:else}<p class="muted small">{f.callLead}{creating ? ` ${f.later}` : ''}</p>{/if}
	{#if value.callPhone || value.callName}<label class="field">{f.callName}<input class="inp" value={value.callName ?? ''} onchange={(e) => onset({ callName: e.currentTarget.value.trim() || undefined })} autocomplete="off" maxlength="60" /></label>{/if}
</section>

<style>
	h2 {
		margin: 0;
		font-size: 1.125rem;
	}
	p {
		margin: 0;
	}
	fieldset {
		display: grid;
		gap: 14px;
		margin: 0;
		padding: 0;
		border: 0;
	}
	legend {
		padding: 0 0 6px;
		font-weight: 600;
	}
	.inp {
		max-width: 260px;
	}
</style>
