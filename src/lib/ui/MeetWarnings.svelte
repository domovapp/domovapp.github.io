<script lang="ts">
	import { sharesNow, type Warning } from '../core/assembly.ts';
	import { addDays } from '../core/days.ts';
	import type { Assembly, Book } from '../core/types.ts';
	import { day } from './meet.ts';
	import { t } from '../texts/index.ts';
	import { low, todayIso, unitLabel } from './labels.ts';

	/** Какво не е по закона: казва се, но не спира (RG-91). */
	let { book, a, list }: { book: Book; a: Assembly; list: Warning[] } = $props();
	const w = t.meet.warn;
	const text = (x: Warning): string =>
		x === 'missing' ? w.missing(sharesNow(book).missing.map((u) => low(unitLabel(book, u))).join(', ')) : x === 'soon' ? w.soon(day(addDays(a.posted?.date ?? todayIso(), 8))) : w[x];
</script>

{#each list as x (x)}<p class="notice warn">{text(x)}</p>{/each}

<style>
	p {
		margin: 0;
	}
</style>
