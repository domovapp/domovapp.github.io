<script lang="ts">
	import Moved from '#lib/site/Moved.svelte';
	import { site } from '#lib/texts/index.ts';
</script>

<Moved to="setup" name={site.setup.title} was={{ personal: 'setup-personal' }} />
