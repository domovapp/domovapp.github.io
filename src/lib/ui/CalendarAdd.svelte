<script lang="ts">
	import { googleLink, ics, type CalEvent } from '../core/calendar.ts';
	import { t } from '../texts/index.ts';

	/** „Сложи в календара“ (RG-137). href: адресът на файла от сървъра; iPhone го отваря направо в „Календар“. Без него файлът се прави тук. */
	let { event, href }: { event: CalEvent; href?: string } = $props();
	function file(e: MouseEvent) {
		if (href) return;
		e.preventDefault();
		const url = URL.createObjectURL(new Blob([ics(event)], { type: 'text/calendar' }));
		const a = Object.assign(document.createElement('a'), { href: url, download: 'domovapp.ics' });
		a.click();
		setTimeout(() => URL.revokeObjectURL(url), 60_000);
	}
</script>

<div class="row"><span class="small">{t.news.calendar}</span><a class="btn small" href={googleLink(event)} target="_blank" rel="noopener noreferrer">{t.news.google}</a><a class="btn small" href={href ?? '#kalendar'} onclick={file} data-sveltekit-reload>{t.news.apple}</a></div>
