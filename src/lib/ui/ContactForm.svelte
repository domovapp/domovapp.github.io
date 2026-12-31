<script lang="ts">
	import type { Op } from '../core/ops.ts';
	import type { Book, Unit } from '../core/types.ts';
	import { t } from '../texts/index.ts';
	import { low, unitName } from './labels.ts';

	interface Props {
		book: Book;
		unit: Unit;
		run: (items: Array<{ op: Op; text: string }>) => Promise<string | null>;
		done: (msg: string) => void;
		cancel: () => void;
	}
	let { book, unit, run, done, cancel }: Props = $props();

	// Формата се отваря наново за всеки имот; началните стойности са нарочно еднократни.
	// svelte-ignore state_referenced_locally
	const was = unit.contact ?? {};
	let name = $state(was.name ?? '');
	let phone = $state(was.phone ?? '');
	let email = $state(was.email ?? '');
	/** Имоти на същия собственик със същото име: там контактът е същият човек. */
	const twins = $derived(was.name && unit.owner ? book.units.filter((u) => u.id !== unit.id && u.owner === unit.owner && u.contact?.name === was.name) : []);
	let all = $state(true);
	let err = $state('');

	async function save(e: SubmitEvent) {
		e.preventDefault();
		const next = { name: name.trim() || undefined, phone: phone.trim() || undefined, email: email.trim() || undefined };
		const contact = next.name || next.phone || next.email ? next : undefined;
		const units = $state.snapshot(all ? [unit, ...twins] : [unit]) as Unit[];
		// Името и телефонът са лични данни: в историята пише само, че са сменени.
		err = (await run(units.map((u) => ({ op: { t: 'put', c: 'units', r: { ...u, contact } }, text: t.unit.changed(unitName(u)) })))) ?? '';
		if (!err) done(t.unit.saved(units.map((u, i) => (i ? low(unitName(u)) : unitName(u))).join(', ')));
	}
</script>

<form class="stack" onsubmit={save}>
	<div class="fields">
		<label class="field">{t.unit.name}<input bind:value={name} autocomplete="off" /></label>
		<label class="field">{t.unit.phone}<input bind:value={phone} inputmode="tel" autocomplete="off" /></label>
		<label class="field">{t.unit.email}<input type="email" bind:value={email} autocomplete="off" /></label>
	</div>
	{#if twins.length}<label class="check small"><input type="checkbox" bind:checked={all} /> {t.unit.twins(twins.map((u) => low(unitName(u))).join(', '))}</label>{/if}
	{#if err}<p class="notice err">{err}</p>{/if}
	<div class="row"><button class="btn primary">{t.unit.save}</button><button type="button" class="btn" onclick={cancel}>{t.unit.cancel}</button></div>
</form>
