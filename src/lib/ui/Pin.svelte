<script lang="ts">
	/**
	 * Малката значка до връзка (RG-162): там има нещо за вършене. Число — колко неща чакат, удивителна — едно, което иска внимание.
	 * Червено е само за опасното. Знакът не е сам: какво значи, се чете с посочване и от четец на екран, а страницата зад връзката го казва с думи.
	 */
	interface Props {
		text: string;
		n?: number;
		tone?: 'todo' | 'news' | 'bad';
	}
	let { text, n, tone = 'todo' }: Props = $props();
</script>

<span class={['pin', tone]} title={text}><span aria-hidden="true">{n === undefined ? '!' : n > 99 ? '99+' : n}</span><span class="only">({text})</span></span>

<style>
	.pin {
		display: inline-grid;
		place-items: center;
		min-width: 1.25rem;
		height: 1.25rem;
		margin-left: 5px;
		padding: 0 0.3rem;
		border-radius: 999px;
		background: var(--accent);
		color: #13212b;
		font-size: 0.75rem;
		font-weight: 700;
		line-height: 1;
		font-variant-numeric: tabular-nums;
		vertical-align: 0.05em;
	}
	.news {
		background: var(--primary);
		color: #fff;
	}
	.bad {
		background: var(--due);
		color: #fff;
	}
	.only {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
</style>
