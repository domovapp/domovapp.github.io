<script lang="ts">
	import { onMount } from 'svelte';
	import { api, type BookRole, type Member } from '../store/remote.ts';
	import { t } from '../texts/index.ts';
	import CopyText from './CopyText.svelte';
	import { dateBg, todayIso } from './labels.ts';

	let { book, canEdit }: { book: string; canEdit: boolean } = $props();
	let list = $state.raw<Member[]>([]);
	let name = $state('');
	let email = $state('');
	let role = $state<BookRole>('manager');
	let link = $state<{ name: string; url: string } | null>(null);
	let msg = $state('');
	let err = $state('');
	const at = $derived(`books/${encodeURIComponent(book)}`);
	const gone = (m: Member) => !!m.until || (!!m.expires && m.expires < todayIso());
	const active = $derived(list.filter((m) => !gone(m)));
	const past = $derived(list.filter(gone));
	let until = $state('');

	const guard = async (fn: () => Promise<void>) => {
		err = msg = '';
		link = null;
		await fn().catch((e) => (err = (e as Error).message));
	};
	onMount(() => guard(async () => void (list = await api<Member[]>('GET', `${at}/members`))));
	const show = (who: string, path: string) => (link = { name: who, url: location.origin + path });

	const add = (e: SubmitEvent) => {
		e.preventDefault();
		guard(async () => {
			const r = await api<{ members: Member[]; link: string | null }>('POST', `${at}/members`, { name, email, role, until: until || undefined });
			list = r.members;
			if (r.link) show(name, r.link);
			else msg = t.members.has;
			name = email = until = '';
		});
	};
	const again = (m: Member) => guard(async () => void show(m.name, (await api<{ link: string }>('POST', `${at}/invite`, { member: m.id })).link));
	const remove = (m: Member) => {
		if (confirm(t.members.ask(m.name))) guard(async () => void (list = (await api<{ members: Member[] }>('POST', `${at}/unmember`, { member: m.id })).members));
	};
</script>

<section class="card stack">
	<h2>{t.members.title}</h2>
	<p class="muted small">{t.members.lead}</p>
	<ul>
		{#each active as m (m.id)}
			<li class="spread">
				<span><strong>{m.name}</strong> <span class="muted small">{t.members.role[m.role]}, {m.email}, {t.members.since(dateBg(m.since))}{m.expires ? ` ${t.members.deputy(dateBg(m.expires))}` : ''}{m.pending ? `, ${t.members.pending}` : `, ${m.second ? t.second.member : t.second.none}`}</span></span>
				{#if canEdit}<span class="row">{#if m.pending}<button class="btn small" onclick={() => again(m)}>{t.members.again}</button>{/if}<button class="btn small" onclick={() => remove(m)}>{t.members.remove}</button></span>{/if}
			</li>
		{/each}
	</ul>
	{#if past.length}
		<details>
			<summary class="muted small">{t.members.past} ({past.length})</summary>
			<ul class="small">{#each past as m (m.id)}<li>{m.name}, {t.members.role[m.role].toLowerCase()}, {t.members.since(dateBg(m.since), dateBg(m.until ?? m.expires!))}</li>{/each}</ul>
		</details>
	{/if}
	{#if err}<p class="notice err" role="alert">{err}</p>{/if}
	{#if msg}<p class="notice" role="status">{msg}</p>{/if}
	{#if link}
		<div class="notice stack">
			<span>{t.members.link(link.name)}</span>
			<CopyText text={link.url} label={t.members.copy} />
		</div>
	{/if}
	{#if canEdit}
		<form class="stack" onsubmit={add}>
			<div class="fields">
				<label class="field">{t.login.name}<input bind:value={name} required /></label>
				<label class="field">{t.login.email}<input type="email" bind:value={email} required /></label>
				<label class="field">{t.members.as}<select bind:value={role}>{#each Object.entries(t.members.role) as [k, l] (k)}<option value={k}>{l}</option>{/each}</select></label>
				<label class="field">{t.members.until}<input type="date" bind:value={until} min={todayIso()} /></label>
			</div>
			<div><button class="btn">{t.members.add}</button></div>
		</form>
	{/if}
</section>

<style>
	h2 {
		margin: 0;
		font-size: 1.125rem;
	}
	ul {
		display: grid;
		gap: 8px;
		margin: 0;
		padding: 0;
		list-style: none;
	}
</style>
