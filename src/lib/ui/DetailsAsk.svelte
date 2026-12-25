<script lang="ts">
	import { monthOf } from '../core/months.ts';
	import type { ResidentView } from '../core/resident.ts';
	import { unitAt } from '../core/timeline.ts';
	import type { Unit } from '../core/types.ts';
	import { api } from '../store/remote.ts';
	import { t } from '../texts/index.ts';
	import { dateBg, todayIso, unitLabel } from './labels.ts';

	/** Съседът казва какво се е променило в имота му; влиза, щом домоуправителят одобри (RG-135). */
	let { v, book, unit, can, onchange }: { v: ResidentView; book: string; unit: Unit; can: boolean; onchange: (v: ResidentView) => void } = $props();
	const d = t.home.details;
	const u = $derived(unitAt(unit, monthOf(todayIso())));
	const ask = $derived(v.asks?.find((a) => a.unit === unit.id));
	/** Старите отговори не стоят вечно на екрана. */
	const recent = $derived(ask && Date.now() - Date.parse(ask.at) < 45 * 864e5);
	let open = $state(false);
	let busy = $state(false);
	let err = $state('');
	let f = $state({ residents: 0, kidsUnder6: 0, pets: 0, phone: '', email: '', note: '' });
	function start() {
		f = { residents: ask?.state === 'wait' ? (ask.data.residents ?? u.residents) : u.residents, kidsUnder6: ask?.state === 'wait' ? (ask.data.kidsUnder6 ?? u.kidsUnder6) : u.kidsUnder6, pets: ask?.state === 'wait' ? (ask.data.pets ?? u.pets) : u.pets, phone: '', email: '', note: '' };
		err = '';
		open = true;
	}
	async function send(e: SubmitEvent) {
		e.preventDefault();
		if (busy) return;
		busy = true;
		err = '';
		try {
			onchange(await api<ResidentView>('POST', `home/${encodeURIComponent(book)}/details`, { unit: unit.id, ...$state.snapshot(f) }));
			open = false;
		} catch (x) {
			err = (x as Error).message;
		}
		busy = false;
	}
</script>

<section class="card stack">
	<h2>{d.title}{v.book.units.length > 1 ? `, ${unitLabel(v.book, unit)}` : ''}</h2>
	<p>{d.now(u.residents, u.kidsUnder6, u.pets)}</p>
	{#if ask && recent}<p class={['notice', ask.state === 'no' && 'warn']} role="status">{ask.state === 'wait' ? d.wait(dateBg(ask.at)) : ask.state === 'yes' ? d.yes : d.no(ask.reason ?? '')}</p>{/if}
	{#if open}
		<form class="stack" onsubmit={send}>
			<div class="nums">
				<label class="field">{d.residents}<input type="number" inputmode="numeric" min="0" max="30" bind:value={f.residents} required /></label>
				<label class="field">{d.kids}<input type="number" inputmode="numeric" min="0" max="30" bind:value={f.kidsUnder6} required /></label>
				<label class="field">{d.pets}<input type="number" inputmode="numeric" min="0" max="30" bind:value={f.pets} required /></label>
			</div>
			{#if v.owned?.includes(unit.id)}
				<label class="field">{d.phone}<input type="tel" bind:value={f.phone} maxlength="30" autocomplete="tel" /></label>
				<label class="field">{d.email}<input type="email" bind:value={f.email} maxlength="200" autocomplete="email" /></label>
			{/if}
			<label class="field">{d.note}<input bind:value={f.note} maxlength="300" /></label>
			{#if err}<p class="notice err" role="alert">{err}</p>{/if}
			<div class="row"><button class="btn primary" disabled={busy}>{d.send}</button><button type="button" class="btn" onclick={() => (open = false)}>{t.user.cancel}</button></div>
		</form>
	{:else}
		<p class="muted small">{d.why}</p>
		{#if can}<div><button class="btn" onclick={start}>{d.go}</button></div>{/if}
	{/if}
</section>

<style>
	h2,
	p {
		margin: 0;
	}
	h2 {
		font-size: 1.125rem;
	}
	.nums {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
		gap: 12px;
		align-items: end;
	}
	input {
		width: 100%;
	}
</style>
