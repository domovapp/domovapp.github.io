<script lang="ts">
	import { t } from '../texts/index.ts';
	import Modal from './Modal.svelte';

	/** Въпрос с един ред отговор, когато браузърът няма свое прозорче (ask.ts). */
	let { question, value = '', onanswer }: { question: string; value?: string; onanswer: (text: string | null) => void } = $props();
	// svelte-ignore state_referenced_locally
	let text = $state(value);
	let sent = false;
	/** Прозорчето се затваря и само: отговорът се дава веднъж. */
	function answer(x: string | null) {
		if (sent) return;
		sent = true;
		onanswer(x);
	}
</script>

<Modal title={t.ask.title} onclose={() => answer(null)}>
	<form class="stack" onsubmit={(e) => { e.preventDefault(); answer(text); }}>
		<label class="field">{question}<input bind:value={text} required /></label>
		<div class="row"><button class="btn primary">{t.ask.go}</button><button type="button" class="btn" onclick={() => answer(null)}>{t.ask.no}</button></div>
	</form>
</Modal>
