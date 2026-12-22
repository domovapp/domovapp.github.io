<script lang="ts">
	import { fileKey, fileName, isImage } from '../core/files.ts';
	import type { FileRef } from '../core/types.ts';
	import { fileUrl, type Root } from '../store/files.ts';
	import { t } from '../texts/index.ts';

	/** Файловете на един запис: снимките се виждат, останалото е връзка. */
	let { book, files, title, root = 'books' }: { book: string; files: FileRef[]; title: string; root?: Root } = $props();
	let urls = $state.raw<Record<string, string | null>>({});
	$effect(() => {
		const list = files;
		const done: Array<() => void> = [];
		let live = true;
		(async () => {
			const next: Record<string, string | null> = {};
			for (const [i, f] of list.entries()) {
				const u = await fileUrl(book, f, fileName(title, f, i), root);
				next[fileKey(f)] = u?.url ?? null;
				if (u) live ? done.push(u.done) : u.done();
			}
			if (live) urls = next;
		})();
		return () => {
			live = false;
			for (const d of done) d();
		};
	});
	const size = (n: number) => (n > 1e6 ? `${(n / 1e6).toLocaleString('bg-BG', { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(n / 1000))} KB`);
	/** url: няма стойност — още се търси; null — липсва. */
	const items = $derived(files.map((f, i) => ({ f, url: urls[fileKey(f)], name: fileName(title, f, i) })));
</script>

{#if files.length}
	<div class="files">
		{#each items as { f, url, name }, i (fileKey(f))}
			{#if url === null}<span class="badge grey">{f.ext.toUpperCase()}: {t.files.missing}</span>
			{:else if url && isImage(f)}<a href={url} target="_blank" rel="noopener"><img src={url} alt="{title}, {t.files.photo.toLowerCase()} {i + 1}" loading="lazy" /></a>
			{:else if url}<a class="btn small" href={url} target="_blank" rel="noopener" download={f.ext === 'pdf' ? undefined : name}>{f.ext.toUpperCase()}, {size(f.size)}</a>{/if}
		{/each}
	</div>
{/if}

<style>
	.files {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		align-items: center;
	}
	img {
		display: block;
		width: 84px;
		height: 84px;
		object-fit: cover;
		border: 1px solid var(--line);
		border-radius: var(--radius-sm);
	}
</style>
