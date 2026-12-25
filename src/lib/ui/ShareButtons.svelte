<script lang="ts">
	import { resolve } from '$app/paths';
	import { SERVER } from '../store/remote.ts';
	import { t } from '../texts/index.ts';
	import { isLocal, outside } from './address.ts';
	import { shareText, toViber } from './share.ts';

	/** „Сподели“ и „Във Viber“ (RG-138). path: къде съседът вижда цялото; onmsg: какво да се каже после. */
	let { text, group, path = '/home?t=news', onmsg }: { text: string; group?: string; path?: string; onmsg: (s: string) => void } = $props();
	const n = t.news;
	async function share() {
		const how = await shareText(text, group);
		onmsg(how === 'group' ? n.copied : how === 'copied' ? n.copiedOnly : '');
	}
	async function viber() {
		const tail = SERVER && !isLocal(outside()) ? n.viberMore(outside() + resolve(path as '/')) : undefined;
		onmsg((await toViber(text, tail)) ? n.viberCut : '');
	}
</script>

<button type="button" class="btn small" onclick={share}>{n.share}</button>
<button type="button" class="btn small" onclick={viber}>{n.viber}</button>
