<script lang="ts">
	import encodeQR from 'qr';

	/** Черно на бяло и с празно поле около него, за да се чете и от лош екран, и от разпечатка. */
	let { text, label, size = 180 }: { text: string; label: string; size?: number } = $props();
	const cells = $derived(encodeQR(text, 'raw', { ecc: 'medium', border: 4 }));
	const path = $derived(cells.map((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : '')).join('')).join(''));
	const side = $derived(cells.length);
</script>

<svg viewBox="0 0 {side} {side}" width={size} height={size} role="img" aria-label={label} shape-rendering="crispEdges">
	<rect width={side} height={side} fill="#fff" />
	<path d={path} fill="#000" />
</svg>

<style>
	svg {
		display: block;
		/* Да не се свива до текст: смален код не се чете. */
		flex: none;
		max-width: 100%;
		border-radius: var(--radius-sm);
	}
</style>
