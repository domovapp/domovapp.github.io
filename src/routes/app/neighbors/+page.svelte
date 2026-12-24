<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { resolve } from '$app/paths';
	import type { Unit } from '#lib/core/types.ts';
	import { store } from '#lib/store/book.svelte.ts';
	import { api, SERVER } from '#lib/store/remote.ts';
	import { session } from '#lib/store/session.svelte.ts';
	import { t } from '#lib/texts/index.ts';
	import { dateBg, unitLabel } from '#lib/ui/labels.ts';
	import MailSettings from '#lib/ui/MailSettings.svelte';
	import { printNode } from '#lib/ui/print.ts';
	import Qr from '#lib/ui/Qr.svelte';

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
	const emails = $derived(new Set(book.units.filter((u) => u.contact?.email && !list.some((r) => r.unit === u.id && r.active && r.email === u.contact!.email!.trim().toLowerCase())).map((u) => u.contact!.email!.trim().toLowerCase())));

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
	let notes = $state.raw<Array<{ units: string[]; code: string }>>([]);
	let sheet = $state<HTMLElement>();
	const local = SERVER && typeof location !== 'undefined' && /^(localhost|127\.|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(location.hostname);
	const makeNotes = () =>
		guard(async () => {
			const units = onlyNew ? book.units.filter((u) => !active.has(u.id)).map((u) => u.id) : undefined;
			notes = (await api<{ notes: typeof notes }>('POST', `${at}/notes`, { units })).notes;
			await tick();
			if (sheet) printNode(sheet);
			notes = [];
		});
	const label = (ids: string[]) => ids.map((id) => unitLabel(book, book.units.find((u) => u.id === id)!)).join(', ');

	const debts = (on: boolean) => guard(async () => void (err = (await store.run([{ op: { t: 'settings', settings: { showDebts: on || undefined } }, text: f.debtsLog(on) }])) ?? ''));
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
									<td>{[r.phone?.replace(/^359/, '0'), r.email].filter(Boolean).join(', ')}</td>
									<td>{r.push ? f.gets.push : r.email && mail ? f.gets.mail : f.gets.none}</td>
									<td class="r">{#if canEdit}<button class="btn small" onclick={() => remove(r)}>{f.remove}</button>{/if}</td>
								</tr>
							{:else}
								<tr class="empty">
									<td><strong>{unitLabel(book, u)}</strong></td>
									<td colspan="4" class="muted">{u.contact?.email ? f.status.email : f.status.none}</td>
									<td class="r">{#if canEdit && !session.me?.resident}<button class="btn small" onclick={() => mine(u)}>{f.mine}</button>{/if}</td>
								</tr>
							{/each}
						{/each}
					</tbody>
				</table>
			</div>
			<p class="muted small">{f.kindHint}</p>
		</section>

		{#if canEdit}
			<section class="card stack">
				<label class="check"><input type="checkbox" checked={!!book.settings.showDebts} onchange={async (e) => { const box = e.currentTarget; await debts(box.checked); box.checked = !!store.book?.settings.showDebts; }} /> {f.debts}</label>
				<p class="muted small">{f.debtsLead}</p>
			</section>
		{/if}
		{#if session.me?.admin}<MailSettings house={book.settings.name} onready={() => guard(load)} />{/if}
	</div>
	{#if notes.length}
		<div hidden><div bind:this={sheet} class="notes">
			{#each notes as n (n.code)}
				<div class="note">
					<p class="small">{book.settings.name}</p>
					<h3>{label(n.units)}. {f.noteTitle}</h3>
					<p>{f.noteText}</p>
					<div class="in">
						<Qr text="{location.origin}{resolve('/login')}#k-{n.code.replace('-', '')}" label={f.noteQr} size={118} />
						<p>{f.noteHow(location.host + resolve('/login'))}<br /><strong class="code">{n.code}</strong></p>
					</div>
					<p class="small">{f.noteKeep}</p>
				</div>
			{/each}
		</div></div>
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
	.notes {
		display: grid;
		grid-template-columns: 1fr 1fr;
	}
	.note {
		padding: 5mm;
		border: 1px dashed #999;
		font-size: 9.5pt;
		line-height: 1.35;
		break-inside: avoid;
	}
	.note h3 {
		margin: 0 0 1.5mm;
		font-size: 11.5pt;
	}
	.note p {
		margin: 0 0 1.5mm;
	}
	.note .small {
		font-size: 8pt;
	}
	.in {
		display: flex;
		gap: 4mm;
		align-items: center;
	}
	.code {
		font-size: 15pt;
		letter-spacing: 1px;
	}
</style>
