<script lang="ts">
	import Home from '#lib/site/Home.svelte';
	import { SERVER } from '#lib/store/remote.ts';
	import Start from '#lib/ui/Start.svelte';
</script>

<!-- На domovapp.github.io тук е сайтът, а приложението започва от /start. На сървъра има само приложение. -->
{#if SERVER}<Start />{:else}<Home />{/if}
