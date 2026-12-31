<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { resolve } from '$app/paths';
	import { inviteTo } from '#lib/core/resident.ts';
	import type { Unit, UsefulPhone } from '#lib/core/types.ts';
	import { store } from '#lib/store/book.svelte.ts';
	import { api, SERVER } from '#lib/store/remote.ts';
	import { session } from '#lib/store/session.svelte.ts';
	import { t } from '#lib/texts/index.ts';
	import { isLocal, outside } from '#lib/ui/address.ts';
	import Asks from '#lib/ui/Asks.svelte';
	import FolkSees, { type Sees } from '#lib/ui/FolkSees.svelte';
	import { dateBg, unitLabel } from '#lib/ui/labels.ts';
	import MailSettings from '#lib/ui/MailSettings.svelte';
	import PhonesEdit from '#lib/ui/PhonesEdit.svelte';
	import NoteSheet, { type Note } from '#lib/ui/NoteSheet.svelte';
	import { printNode } from '#lib/ui/print.ts';

	const f = t.folk;
	interface Row {
		id: number;
		unit: string;
		name: string;
		email: string | null;
		phone: string | null;
		since: string;
		kind: 'owner' | 'tenant';
		active: boolean;
		push: boolean;
		user: string;
		devices: number;
	}
	const book = $derived(store.book!);
	const canEdit = $derived(store.rec?.role !== 'auditor');
	const at = $derived(`books/${encodeURIComponent(store.rec!.id)}`);
	let list = $state.raw<Row[]>([]);
	let mail = $state(false);
	let stuck = $state.raw<{ n: number; error: string | null }>({ n: 0, error: null });
	let err = $state('');
	let msg = $state('');
	const guard = async (fn: () => Promise<void>) => {
		err = msg = '';
		await fn().catch((e) => (err = (e as Error).message));
	};
	const load = async () => {
		const r = await api<{ list: Row[]; mail: boolean; stuck: typeof stuck }>('GET', `${at}/residents`);
		({ list, mail, stuck } = r);
	};
	onMount(() => {
		if (SERVER) guard(load);
	});

	const byUnit = $derived.by(() => {
		const m = new Map<string, Row[]>();
		for (const r of list) m.set(r.unit, [...(m.get(r.unit) ?? []), r]);
		return m;
	});
	const active = $derived(new Set(list.filter((r) => r.active).map((r) => r.unit)));
	const emailOf = (u: Unit) => inviteTo(book.units, u, (x) => x.contact?.email);
	const emails = $derived(new Set(book.units.filter((u) => emailOf(u) && !list.some((r) => r.unit === u.id && r.active && r.email === emailOf(u))).map(emailOf)));

	const invite = () =>
		guard(async () => {
			const r = await api<{ sent: number }>('POST', `${at}/invites`);
			await load();
			msg = f.mailSent(r.sent);
		});
	const remove = (r: Row) =>
		confirm(f.removeAsk(r.name)) &&
		guard(async () => {
			await api('POST', `${at}/unresident`, { resident: r.id });
			await load();
		});
	const setKind = (r: Row, kind: string) =>
		guard(async () => {
			await api('POST', `${at}/residentkind`, { resident: r.id, kind });
			await load();
		});
	const mine = (u: Unit) =>
		guard(async () => {
			await api('POST', `${at}/mine`, { unit: u.id });
			await session.load();
			await load();
		});

	// Бележки
	let onlyNew = $state(true);
	let notes = $state.raw<Note[]>([]);
	let sheet = $state<HTMLElement>();
	const local = $derived(SERVER && isLocal(outside()));
	const makeNotes = () =>
		guard(async () => {
			const units = onlyNew ? book.units.filter((u) => !active.has(u.id)).map((u) => u.id) : undefined;
			notes = (await api<{ notes: Note[] }>('POST', `${at}/notes`, { units })).notes;
			await tick();
			if (sheet) printNode(sheet);
			notes = [];
		});
	/** В историята влиза само че телефонът е сменен, а не и самият телефон. */
	const sees = (x: Sees) => guard(async () => void (err = (await store.run([{ op: { t: 'settings', settings: x }, text: 'showDebts' in x ? f.debtsLog(!!x.showDebts) : f.callLog(!!(x.callPhone ?? book.settings.callPhone)) }])) ?? ''));
	const savePhones = (phones: UsefulPhone[]) => store.run([{ op: { t: 'settings', settings: { phones: phones.length ? phones : undefined } }, text: f.phonesLog(phones.length) }]);
</script>

<svelte:head><title>{f.tab} — Domovapp</title></svelte:head>

{#if !SERVER}
	<p class="notice">{t.home.only}</p>
{:else}
	<div class="stack">
		<h1 class="title">{f.title}</h1>
		<p class="muted">{f.lead}</p>
		{#if err}<p class="notice err" role="alert">{err}</p>{:else if msg}<p class="notice" role="status">{msg}</p>{/if}
		{#if stuck.n}<p class="notice warn">{f.stuck(stuck.n, stuck.error ?? '')}</p>{/if}
		<Asks {book} id={store.rec!.id} {canEdit} />

		{#if canEdit}
			<div class="two">
				<section class="card stack">
					<h2>{f.notes}</h2>
					<p class="muted small">{f.notesLead}</p>
					<label class="check"><input type="radio" name="notes" value={true} bind:group={onlyNew} /> {f.notesNew}</label>
					<label class="check"><input type="radio" name="notes" value={false} bind:group={onlyNew} /> {f.notesAll}</label>
					{#if local}<p class="notice warn">{f.notesLocal}</p>{/if}
					<div><button class="btn primary" onclick={makeNotes}>{f.notesButton}</button></div>
				</section>
				<section class="card stack">
					<h2>{f.mail}</h2>
					<p class="muted small">{f.mailLead}</p>
					{#if !mail}<p class="notice">{f.mailOff}</p>
					{:else if emails.size}<div><button class="btn primary" onclick={invite}>{f.mailButton(emails.size)}</button></div>
					{:else}<p class="small">{f.mailNone}</p>{/if}
				</section>
			</div>
		{/if}

		<section class="card stack">
			<h2>{f.count(active.size, book.units.length)}</h2>
			<div class="tbl-wrap">
				<table class="tbl">
					<thead><tr><th>{f.unit}</th><th>{f.person}</th><th>{f.as}</th><th>{f.how}</th><th>{f.news}</th><th></th></tr></thead>
					<tbody>
						{#each book.units as u (u.id)}
							{#each byUnit.get(u.id) ?? [] as r (r.id)}
								<tr>
									<td><strong>{unitLabel(book, u)}</strong></td>
									<td>{r.name}<br /><span class="muted small">{r.active ? `${f.status.active} ${t.members.since(dateBg(r.since))}` : f.status.invited}</span></td>
									<td>{#if canEdit}<select class="inp" value={r.kind} onchange={async (e) => { const box = e.currentTarget; await setKind(r, box.value); if (err) box.value = r.kind; }} aria-label="{f.as}: {r.name}">{#each ['owner', 'tenant'] as const as k (k)}<option value={k}>{f.kind[k]}</option>{/each}</select>{:else}{f.kind[r.kind]}{/if}</td>
									<td>{[r.phone?.replace(/^359/, '0'), r.email].filter(Boolean).join(', ') || f.byNote}{#if r.devices}<br /><span class="muted small">{f.devices(r.devices)}</span>{/if}</td>
									<td>{r.push ? f.gets.push : r.email && mail ? f.gets.mail : f.gets.none}</td>
									<td class="r"><div class="acts"><a class="btn small" href="{resolve('/app/unit')}?id={u.id}#dostap">{f.access}</a>{#if canEdit}<button class="btn small" onclick={() => remove(r)}>{f.remove}</button>{/if}</div></td>
								</tr>
							{:else}
								<tr class="empty">
									<td><strong>{unitLabel(book, u)}</strong></td>
									<td colspan="4" class="muted">{emailOf(u) ? f.status.email : f.status.none}</td>
									<td class="r"><div class="acts"><a class="btn small" href="{resolve('/app/unit')}?id={u.id}#dostap">{f.access}</a>{#if canEdit && !session.me?.resident}<button class="btn small" onclick={() => mine(u)}>{f.mine}</button>{/if}</div></td>
								</tr>
							{/each}
						{/each}
					</tbody>
				</table>
			</div>
			<p class="muted small">{f.kindHint}</p>
		</section>

		{#if canEdit}<FolkSees value={book.settings} onset={sees} /><PhonesEdit phones={book.settings.phones ?? []} onsave={savePhones} />{/if}
		{#if session.me?.admin}<MailSettings house={book.settings.name} onready={() => guard(load)} />{/if}
	</div>
	{#if notes.length}
		<div hidden><div bind:this={sheet}><NoteSheet {book} {notes} base={outside()} /></div></div>
	{/if}
{/if}

<style>
	h2 {
		margin: 0;
		font-size: 1.125rem;
	}
	.two {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 320px), 1fr));
		gap: 16px;
		align-items: start;
	}
	.acts {
		display: flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		gap: 6px;
	}
</style>
