<script lang="ts">
	import { onMount } from 'svelte';
	import { api } from '../store/remote.ts';
	import { t } from '../texts/index.ts';
	import { pushOff, pushOn, pushState, type PushState } from '../store/push.ts';

	/** Известия на това устройство: при съседа и при домоуправителя. */
	let { key = '' }: { key?: string } = $props();
	const m = t.home.me;
	let push = $state<PushState | ''>('');
	let err = $state('');
	let on = $state(false);
	onMount(async () => (push = await pushState().catch(() => 'none' as const)));
	async function toggle() {
		err = '';
		try {
			push = push === 'on' ? await pushOff() : await pushOn(key || (await api<{ push: string }>('GET', 'home')).push);
			on = push === 'on';
		} catch (e) {
			err = (e as Error).message;
		}
	}
</script>

{#if push === 'on' || push === 'off'}<div class="spread"><span>{m.push}</span><button class={['btn', 'small', push === 'off' && 'primary']} onclick={toggle}>{push === 'on' ? m.pushOff : m.pushOn}</button></div>
{:else if push}<p class="muted small">{push === 'ios' ? m.pushIos : push === 'denied' ? m.pushDenied : m.pushNo}</p>{/if}
{#if err}<p class="notice err" role="alert">{err}</p>{:else if on}<p class="notice" role="status">{m.pushDone}</p>{/if}

<style>
	p {
		margin: 0;
	}
</style>
