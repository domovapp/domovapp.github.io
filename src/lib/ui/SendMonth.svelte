<script lang="ts">
	import { store } from '../store/book.svelte.ts';
	import { t } from '../texts/index.ts';
	import { dateBg } from './labels.ts';
	import { sendMonth } from './month.ts';

	/** Праща отчета за приключен месец на съседите (RG-102). */
	let { month }: { month: string } = $props();
	let busy = $state(false);
	let err = $state('');
	let msg = $state('');
	$effect(() => {
		void month;
		err = msg = '';
	});
	async function send() {
		busy = true;
		err = msg = '';
		try {
			let r = await sendMonth(store.rec!.id, month);
			if (r.sentOn && confirm(t.month.again(dateBg(r.sentOn)))) r = await sendMonth(store.rec!.id, month, true);
			if (!r.sentOn) msg = t.month.done(r.people, r.mail, r.push);
		} catch (e) {
			err = (e as Error).message;
		}
		busy = false;
	}
</script>

<div class="row"><button class="btn" onclick={send} disabled={busy}>{t.month.send}</button><span class="muted small">{t.month.lead}</span></div>
{#if err}<p class="notice err" role="alert">{err}</p>{:else if msg}<p class="notice" role="status">{msg}</p>{/if}

<style>
	p {
		margin: 0;
	}
	span {
		flex: 1 1 260px;
	}
</style>
