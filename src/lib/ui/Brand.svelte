<script lang="ts">
	import logo from '#lib/assets/logo.svg';
	import { resolve } from '$app/paths';

	import { ALL } from './launch.ts';

	/** href: в демото логото остава в него. */
	let { sub = '', href = `${resolve('/start')}${ALL}` }: { sub?: string; href?: string } = $props();
</script>

<a class="brand" {href}>
	<img src={logo} alt="" width="40" height="40" />
	<span>
		<span class="name">Domovapp</span>
		{#if sub}<span class="sub">{sub}</span>{/if}
	</span>
</a>

<style>
	.brand {
		display: flex;
		align-items: center;
		gap: 10px;
		color: inherit;
		text-decoration: none;
	}
	.brand > span {
		display: grid;
	}
	.name {
		font-size: 1.25rem;
		font-weight: 700;
		letter-spacing: -0.4px;
	}
	.sub {
		font-size: 0.8125rem;
		color: var(--muted);
	}
</style>
