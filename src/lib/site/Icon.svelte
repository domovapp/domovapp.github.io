<script lang="ts">
	import { asset } from '$app/paths';
	import type { IconName } from './icons.ts';

	/** light — върху тъмен фон; quiet — за това, което още го няма. */
	let { name, size = 26, tone = '' }: { name: IconName; size?: number; tone?: '' | 'light' | 'deep' | 'quiet' | 'warn' } = $props();
</script>

<svg class={['icon', tone]} width={size} height={size} viewBox="0 0 256 256" aria-hidden="true"><use href="{asset('site/icons.svg')}#{name}" /></svg>

<style>
	.icon {
		flex: none;
		display: block;
	}
	.light {
		--i-line: #ffffff;
		--i-tone: #4fafb3;
	}
	.deep {
		--i-line: #0e6e73;
	}
	.quiet {
		--i-line: #4a5963;
		--i-tone: #d5dee0;
	}
	.warn {
		--i-line: #8a4b00;
		--i-tone: #ffd3a1;
	}
</style>
