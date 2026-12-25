<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { onDestroy, onMount } from 'svelte';
	import { cap } from '#lib/core/names.ts';
	import { api, SERVER, type Me } from '#lib/store/remote.ts';
	import { session } from '#lib/store/session.svelte.ts';
	import { t } from '#lib/texts/index.ts';
	import Brand from '#lib/ui/Brand.svelte';
	import { houseLink } from '#lib/ui/door.ts';
	import Scan from '#lib/ui/Scan.svelte';
	import { kindOf } from '#lib/ui/scan.ts';

	const l = t.login;
	/** „ап. 5 (вх. А)“ → „Апартамент 5, вх. А“: на първия екран с цели думи. */
	const whole = (units: string) => cap(units.replace(/(^|, )ап\. /g, '$1апартамент ').replace(/ \((вх[^)]*)\)/g, ', $1'));
	type Answer = { user?: Me; second?: boolean; sent?: boolean };

	/**
	 * Ключът е след #, затова не стига до логовете на прокси сървърите:
	 * v-… връзка по имейл, k-… код от бележка, i-… иконата на iPhone, „upravitel“ — от „На телефона“, друго — покана за парола.
	 */
	let token = $state('');
	let link = $state('');
	let invited = $state<{ name: string; email: string } | null>(null);
	let note = $state<{ name: string; units: string; mail: boolean; debts?: boolean; as?: { book: string; units: string[] } } | null>(null);
	/** Съседът сам е избрал телефон и ПИН вместо „Да, това съм аз“. */
	let own = $state(false);
	/** Код за друга сграда: отваря се само с натискане. */
	let away = $state<{ origin: string; href: string } | null>(null);
	/** Съседите са повече; домоуправителят избира веднъж и се помни. */
	let who = $state<'neighbour' | 'manager'>('neighbour');
	/** Първо е кодът от бележката (RG-124); който вече влиза с телефон или имейл, вижда тях. */
	let way = $state<'phone' | 'mail' | 'note'>('note');
	let code = $state('');
	let name = $state('');
	let email = $state('');
	let password = $state('');
	let phone = $state('');
	let pin = $state('');
	let byMail = $state(false);
	/** Гласува само собственикът (RG-87). */
	let kind = $state<'owner' | 'tenant'>('owner');
	let sent = $state('');
	let err = $state('');
	let busy = $state(false);
	/** Първата стъпка е вярна, чака се кодът от телефона (RG-66). */
	let second = $state(false);
	let otp = $state('');
	const mode = $derived(link ? 'enter' : token && invited ? 'join' : session.setup ? 'setup' : note ? 'claim' : who === 'manager' ? 'login' : way);

	const KEY = 'domovapp.login';
	const WAY = 'domovapp.way';
	const keepWay = (w: string) => {
		try {
			localStorage.setItem(WAY, w);
		} catch {
			// виж pick()
		}
	};
	function pick(w: typeof who) {
		who = w;
		err = sent = '';
		try {
			localStorage.setItem(KEY, w);
		} catch {
			// Без място или частен режим: просто не се помни.
		}
	}
	onMount(async () => {
		if (!SERVER) return;
		try {
			if (localStorage.getItem(KEY) === 'manager') who = 'manager';
			const w = localStorage.getItem(WAY);
			if (w === 'phone' || w === 'mail') way = w;
		} catch {
			// виж pick()
		}
		await fromHash();
	});
	onDestroy(() => (session.opening = false));
	async function fromHash() {
		const hash = location.hash.slice(1);
		if (!hash) return;
		history.replaceState(null, '', location.pathname);
		await take(hash);
	}
	const home = () => (session.me?.manages || !session.me?.resident ? resolve('/start') : resolve('/home'));
	/** Личният код от адреса или от камерата. Оттук отива само в тялото на заявката. */
	async function take(hash: string) {
		// Иконата на Windows отваря първото влизане с попълнен код.
		if (hash.startsWith('kod=')) return void (code = hash.slice(4));
		// Иконата на iPhone (RG-127): записът важи веднъж, а после тя идва тук с вече отворен вход.
		if (hash.startsWith('i-')) {
			if (session.me) return void goto(home(), { replaceState: true });
			return void go(async () => {
				await done(await api<Answer>('POST', 'icon', { token: hash.slice(2) }).catch((): Answer => ({})));
			});
		}
		if (hash === 'upravitel') {
			if (session.me) return void goto(home(), { replaceState: true });
			return pick('manager');
		}
		session.opening = true;
		link = token = '';
		note = away = null;
		own = false;
		if (hash.startsWith('v-')) return void (link = hash.slice(2));
		if (hash.startsWith('k-')) {
			who = 'neighbour';
			way = 'note';
			code = hash.slice(2);
			return void go(openNote);
		}
		token = hash;
		try {
			invited = await api<{ name: string; email: string }>('POST', 'invited', { token });
		} catch (e) {
			token = '';
			err = (e as Error).message;
		}
	}

	async function go(fn: () => Promise<void>) {
		if (busy) return;
		busy = true;
		err = sent = '';
		await fn().catch((x) => (err = (x as Error).message));
		busy = false;
	}
	async function openNote() {
		const n = await api<NonNullable<typeof note> & { mine?: boolean }>('POST', 'note', { code });
		if (!n.mine || n.as) return void (note = n);
		session.opening = false;
		await goto(home());
	}
	/** Кодът от камерата: само за тази сграда и само с личния код в него. */
	async function scanned(text: string): Promise<string | null> {
		away = null;
		const to = houseLink(text);
		const hash = to?.href.split('#')[1];
		if (!to) return t.scan.wrong[kindOf(text)];
		if (to.origin !== location.origin && to.origin !== session.url) {
			if (!hash) return t.scan.wrong.link;
			away = to;
			return t.scan.away(new URL(to.origin).host);
		}
		if (!hash) return l.noteOwn;
		if (!hash.startsWith('k-')) {
			await take(hash);
			return null;
		}
		code = hash.slice(2);
		try {
			await openNote();
		} catch (e) {
			code = '';
			return (e as Error).message;
		}
		return null;
	}
	/** „Да, това съм аз“ (RG-125). */
	const itsMe = (as: typeof kind) => go(async () => done(await api<Answer>('POST', 'claim', { code, kind: as, device: true })));
	const seeAs = () => goto(`${resolve('/home')}?as=${encodeURIComponent(note!.as!.book)}&u=${note!.as!.units.map(encodeURIComponent).join(',')}`);
	const leave = () => {
		const back = !!session.me;
		second = session.opening = own = false;
		note = away = null;
		code = password = pin = err = link = '';
		if (back) void goto(home());
	};
	async function done(r: Answer) {
		if (r.second) return void (second = true);
		if (!r.user) return;
		session.take(r);
		await goto(home());
	}
	const submit = (e: SubmitEvent) => {
		e.preventDefault();
		go(async () => {
			if (mode === 'note') return openNote();
			if (mode === 'mail') {
				await api('POST', 'maillink', { email });
				sent = l.mailSent(email);
				keepWay('mail');
				return;
			}
			const body = {
				enter: { token: link, otp },
				join: { token, password, otp },
				setup: { code, name, email, password },
				login: { email, password, otp },
				phone: { phone, pin, otp },
				claim: session.me ? { code, kind } : byMail ? { code, name, email, kind } : { code, name, phone, pin, kind }
			}[mode];
			const r = await api<Answer>('POST', mode === 'phone' ? 'pin' : mode, body).finally(() => (otp = ''));
			if (r.sent) {
				sent = l.mailSent(email);
				note = null;
				way = 'mail';
				return;
			}
			if (r.user && (mode === 'phone' || (mode === 'claim' && !session.me))) keepWay(byMail ? 'mail' : 'phone');
			await done(r);
			if (!second) password = pin = '';
		});
	};
	/** Един въпрос и един голям бутон. */
	const simple = $derived(mode === 'claim' && !session.me && !own);
	const asks = $derived(mode === 'claim' && !!note?.as);
	const title = $derived(simple ? l.whose(whole(note!.units)) : asks ? cap(note!.units) : mode === 'join' ? l.joinTitle(invited!.name) : mode === 'setup' ? l.setupTitle : mode === 'enter' ? l.linkTitle : mode === 'claim' ? l.noteFor(note!.name, note!.units) : l.title);
	const lead = $derived({ join: l.joinLead, setup: l.setupLead, enter: l.linkLead, claim: session.me ? l.noteAdd(session.me.name) : l.noteLead, mail: l.mailLead, note: '', phone: '', login: '' }[mode]);
	const action = $derived({ join: l.save, setup: l.create, enter: l.enter, claim: session.me ? l.add : byMail ? l.mailSend : l.enter, mail: l.mailSend, note: l.next, phone: l.enter, login: l.enter }[mode]);
</script>

<svelte:window onhashchange={fromHash} />
<svelte:head><title>{l.title} — Domovapp</title></svelte:head>

<div class="wrap">
	<header><Brand /></header>
	{#if !SERVER}
		<section class="card">{l.only}</section>
	{:else}
		{#if simple || asks}
			<section class="card stack one">
				<p class="muted">{note!.name}</p>
				<h1 class="title">{title}</h1>
				{#if err}<p class="notice err" role="alert">{err}</p>{/if}
				{#if asks}
					<p>{l.managerIn(session.me?.name ?? '', note!.units)}</p>
					<button class="btn primary big" onclick={seeAs}>{l.seeAs}</button>
					<div class="ways">
						<button type="button" class="lnk" disabled={busy} onclick={() => itsMe('owner')}>{l.alsoMine}</button>
						<button type="button" class="lnk" onclick={leave}>{t.user.cancel}</button>
					</div>
				{:else}
					<button class="btn primary big" disabled={busy} onclick={() => itsMe('owner')}>{l.yes}</button>
					<p>{note!.debts ? l.shortDebts : l.short}</p>
					<details><summary>{l.shortMore}</summary>{#each t.home.privacy.text as x (x)}<p class="muted small">{x}</p>{/each}</details>
					<div class="ways">
						<button type="button" class="lnk" disabled={busy} onclick={() => itsMe('tenant')}>{l.tenantIs}</button>
						<button type="button" class="lnk" onclick={() => { own = true; err = ''; }}>{l.withPin}</button>
						<button type="button" class="lnk" onclick={leave}>{t.user.cancel}</button>
					</div>
				{/if}
			</section>
		{:else}
		<form class="card stack" onsubmit={submit}>
			<h1 class="title">{title}</h1>
			{#if second}
				<p class="muted">{t.second.ask}</p>
				<!-- svelte-ignore a11y_autofocus -->
				<label class="field">{t.second.code}<input bind:value={otp} autocomplete="one-time-code" autocapitalize="characters" autofocus required /></label>
			{:else}
				{#if ['phone', 'mail', 'note', 'login'].includes(mode)}
					<div class="row" role="group" aria-label={l.title}>
						<button type="button" class={['btn', 'small', who === 'neighbour' && 'primary']} aria-pressed={who === 'neighbour'} onclick={() => pick('neighbour')}>{l.neighbour}</button>
						<button type="button" class={['btn', 'small', who === 'manager' && 'primary']} aria-pressed={who === 'manager'} onclick={() => pick('manager')}>{l.managers}</button>
					</div>
				{/if}
				{#if lead}<p class="muted">{lead}</p>{/if}
				{#if mode === 'setup'}
					<label class="field">{l.code}<input bind:value={code} autocomplete="off" autocapitalize="characters" placeholder="XXXX-XXXX-XXXX" required /></label>
					<p class="muted small">{l.codeHint}</p>
					<label class="field">{l.name}<input bind:value={name} autocomplete="name" required /></label>
				{:else if mode === 'note'}
					<Scan onfound={scanned} />
					{#if away}<div><button type="button" class="btn small" onclick={() => away && (location.href = away.href)}>{t.scan.goThere}</button></div>{/if}
					<p class="muted">{l.note}</p>
					<label class="field">{l.noteType}<input bind:value={code} autocomplete="off" autocapitalize="characters" placeholder="XXXX-XXXX" required /></label>
				{:else if mode === 'claim' && !session.me}
					<label class="field">{l.yourName}<input bind:value={name} autocomplete="name" maxlength="100" /></label>
				{/if}
				{#if mode === 'claim'}
					<fieldset><legend>{l.iAm}</legend>{#each ['owner', 'tenant'] as const as k (k)}<label class="check"><input type="radio" name="kind" value={k} bind:group={kind} /> {l[k]}</label>{/each}</fieldset>
				{/if}
				{#if mode === 'claim' && session.me}
					<!-- вече е влязъл: само добавя имота -->
				{:else if mode === 'phone' || (mode === 'claim' && !byMail)}
					<label class="field">{l.phone}<input type="tel" bind:value={phone} autocomplete="tel" placeholder="0888 123 456" required /></label>
					<label class="field">{mode === 'phone' ? l.pin : l.pinNew}<input class="pin" type="password" inputmode="numeric" pattern="[0-9]*" minlength="4" maxlength="8" bind:value={pin} autocomplete={mode === 'phone' ? 'current-password' : 'new-password'} required /></label>
					{#if mode === 'claim'}<p class="muted small">{l.pinHint}</p>{/if}
				{:else if mode === 'join'}
					<label class="field">{l.email}<input type="email" value={invited!.email} autocomplete="username" readonly /></label>
				{:else if mode !== 'note' && mode !== 'enter'}
					<label class="field">{l.email}<input type="email" bind:value={email} autocomplete="username" required /></label>
				{/if}
				{#if mode === 'login' || mode === 'join' || mode === 'setup'}
					<label class="field">{mode === 'login' ? l.password : l.newPassword}<input type="password" bind:value={password} autocomplete={mode === 'login' ? 'current-password' : 'new-password'} minlength={mode === 'login' ? undefined : 10} required /></label>
				{/if}
			{/if}
			{#if err || session.error}<p class="notice err" role="alert">{err || session.error}</p>{:else if sent}<p class="notice" role="status">{sent}</p>{/if}
			<div class="row"><button class={['btn', (mode !== 'note' || second) && 'primary']} disabled={busy}>{second ? l.enter : action}</button>{#if second || note || link}<button type="button" class="btn" onclick={leave}>{t.user.cancel}</button>{/if}</div>
			{#if mode === 'login' && !second}<p class="muted small">{l.forgot}</p>{/if}
			{#if mode === 'claim' && note!.mail && !session.me}<div><button type="button" class="lnk" onclick={() => (byMail = !byMail)}>{byMail ? l.byPhone : l.orMail}</button></div>{/if}
			{#if (mode === 'phone' || mode === 'mail' || mode === 'note') && !second}
				<div class="ways">
					{#if way !== 'phone'}<button type="button" class="lnk" onclick={() => { way = 'phone'; err = sent = ''; }}>{l.byPhone}</button>{/if}
					{#if way !== 'mail' && session.mail}<button type="button" class="lnk" onclick={() => { way = 'mail'; err = sent = ''; }}>{l.byMail}</button>{/if}
					{#if way !== 'note'}<button type="button" class="lnk" onclick={() => { way = 'note'; err = sent = ''; }}>{l.byNote}</button>{/if}
				</div>
			{/if}
		</form>
		{/if}
	{/if}
</div>

<style>
	.big {
		width: 100%;
		min-height: 72px;
		font-size: 1.375rem;
	}
	.one p,
	details p {
		margin: 0;
	}
	details p {
		margin-top: 8px;
	}
	summary {
		padding: 6px 0;
		cursor: pointer;
	}
	.wrap {
		max-width: 460px;
	}
	header {
		margin: 24px 0 18px;
	}
	.lnk {
		padding: 6px 0;
		border: 0;
		background: none;
		color: var(--primary);
		text-decoration: underline;
		cursor: pointer;
	}
	fieldset {
		display: grid;
		gap: 6px;
		margin: 0;
		padding: 0;
		border: 0;
	}
	legend {
		padding: 0;
		font-size: 0.875rem;
		color: var(--muted);
	}
	.ways {
		display: flex;
		flex-wrap: wrap;
		gap: 4px 18px;
	}
</style>
