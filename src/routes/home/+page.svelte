<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import type { Account } from '#lib/core/ledger.ts';
	import { formatEur } from '#lib/core/money.ts';
	import { addMonths, monthLabel, monthOf } from '#lib/core/months.ts';
	import { CHOICES } from '#lib/core/polls.ts';
	import type { MonthReport as Report } from '#lib/core/report.ts';
	import type { ResidentView } from '#lib/core/resident.ts';
	import { LIVING_KINDS } from '#lib/core/setup.ts';
	import type { SummaryTable } from '#lib/core/table.ts';
	import type { Book, Choice, Post } from '#lib/core/types.ts';
	import { setCurrentId } from '#lib/store/db.ts';
	import { api, SERVER } from '#lib/store/remote.ts';
	import { session } from '#lib/store/session.svelte.ts';
	import { t } from '#lib/texts/index.ts';
	import AccountPanel from '#lib/ui/AccountPanel.svelte';
	import Archive from '#lib/ui/Archive.svelte';
	import AskPush from '#lib/ui/AskPush.svelte';
	import Brand from '#lib/ui/Brand.svelte';
	import CalendarAdd from '#lib/ui/CalendarAdd.svelte';
	import DetailsAsk from '#lib/ui/DetailsAsk.svelte';
	import Phones from '#lib/ui/Phones.svelte';
	import { callHref } from '#lib/ui/call.ts';
	import FileLinks from '#lib/ui/FileLinks.svelte';
	import IssueSteps from '#lib/ui/IssueSteps.svelte';
	import ReportIssue from '#lib/ui/ReportIssue.svelte';
	import Facade from '#lib/ui/Facade.svelte';
	import { dateBg, low, todayIso, unitLabel } from '#lib/ui/labels.ts';
	import { when } from '#lib/ui/meet.ts';
	import MeetCard from '#lib/ui/MeetCard.svelte';
	import Me, { type Info } from '#lib/ui/Me.svelte';
	import MonthReport from '#lib/ui/MonthReport.svelte';
	import { iconBadge, install, ownIcon } from '#lib/ui/install.svelte.ts';
	import InstallApp from '#lib/ui/InstallApp.svelte';
	import PayInfo from '#lib/ui/PayInfo.svelte';
	import Pin from '#lib/ui/Pin.svelte';
	import PollResult from '#lib/ui/PollResult.svelte';
	import { showTheme } from '#lib/ui/theme.ts';
	import { see, unseen } from '#lib/ui/unseen.ts';

	const h = t.home;
	const n = t.news;
	type Tab = 'account' | 'house' | 'news' | 'docs';
	const TABS: Tab[] = ['account', 'house', 'news', 'docs'];
	/** Прости знаци над думите: разделът се познава и без четене. */
	const ICON: Record<Tab, string> = { account: 'M4 7h16v11H4zM4 11h16M8 15h3', house: 'M5 21V6l7-3 7 3v15M3 21h18M9 9h1M14 9h1M9 13h1M14 13h1M11 21v-4h2v4', news: 'M4 10v4h3l7 4V6l-7 4zM18 9a4 4 0 0 1 0 6', docs: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6' };
	const asked = page.url.searchParams.get('t');
	/** Управителят гледа екрана на съседа (RG-130): същите данни, но без бутони, които пишат. */
	const as = page.url.searchParams.get('as') ?? '';
	const path = (rest = '', q = '') => (as ? `books/${encodeURIComponent(as)}/as${rest}?u=${encodeURIComponent(page.url.searchParams.get('u') ?? '')}${q && `&${q}`}` : `home/${encodeURIComponent(id)}${rest && `/${rest}`}${q && `?${q}`}`);
	/** Демото (RG-168): същият екран в рамка на телефон, с измислен вход в паметта. */
	const demo = !SERVER && page.url.searchParams.has('demo');
	let tab = $state<Tab>(TABS.find((x) => x === asked) ?? 'account');
	let books = $state.raw<Array<{ id: string; name: string }>>([]);
	let id = $state('');
	let info = $state<(Info & { noticed: boolean }) | null>(null);
	let v = $state.raw<ResidentView | null>(null);
	let report = $state.raw<Report | null>(null);
	let profile = $state(false);
	let err = $state('');

	const KEY = 'domovapp.home';
	const guard = async (fn: () => Promise<void>) => {
		err = '';
		await fn().catch((e) => (err = (e as Error).message));
	};
	async function show(next: string) {
		id = next;
		report = null;
		v = await api<ResidentView>('GET', path());
		showTheme(v.book.settings.theme);
		if (as || demo) return;
		try {
			localStorage.setItem(KEY, id);
		} catch {
			// Не се помни — започва от първата.
		}
	}
	onMount(() => {
		if (!SERVER && !demo) return;
		guard(async () => {
			if (as) {
				info = { email: null, phone: null, mail: false, push: '', mailWorks: false, noticed: true };
				return show(as);
			}
			const r = await api<Info & { noticed: boolean; books: typeof books }>('GET', 'home');
			books = r.books;
			info = r;
			if (!books.length) return;
			const last = demo ? null : localStorage.getItem(KEY);
			await show(books.find((b) => b.id === last)?.id ?? books[0].id);
		});
		// Връщане в приложението (или от известие) показва новото.
		const again = () => !document.hidden && id && api<ResidentView>('GET', path()).then((x) => (v = x), () => undefined);
		document.addEventListener('visibilitychange', again);
		// Safari и иконата на iPhone не делят входа: адресът на иконата идва от сървъра (RG-127).
		const usual = !as && install.way === 'iphone' && session.me?.resident && !session.me.manages ? ownIcon() : undefined;
		return () => {
			usual?.();
			document.removeEventListener('visibilitychange', again);
			showTheme();
		};
	});

	const accounts = $derived(new Map((v?.accounts ?? []).map((a) => [a.unitId, a])));
	const balance = $derived((v?.accounts ?? []).reduce((s, a) => s + a.balance, 0));
	const exempt = $derived(!!v?.accounts.length && v.accounts.every((a) => a.status === 'exempt'));
	const units = $derived(v?.book.units ?? []);
	/** Живущи има в апартамента и магазина, не в гаража и мазето; който има само гараж, пак може да каже нов телефон. */
	const lived = $derived.by(() => {
		const l = units.filter((u) => LIVING_KINDS.includes(u.kind));
		return l.length ? l : units.slice(0, 1);
	});
	/** За фасадата: всички имоти само с номер и етаж. */
	const house = $derived(v && ({ ...v.book, units: v.facade.map((u) => ({ ...u, residents: 0, kidsUnder6: 0, pets: 0, occupancy: 'occupied', participates: true, opening: 0 })) } as Book));
	const states = $derived(new Map((v?.facade ?? []).filter((u) => u.status).map((u) => [u.id, { status: u.status } as Account])));
	const unknown = $derived(new Set((v?.facade ?? []).filter((u) => !u.status).map((u) => u.id)));
	const mine = $derived(units[0]?.id ?? null);
	const urgent = $derived((v?.posts ?? []).filter((p) => p.urgent));
	const waiting = $derived((v?.polls ?? []).filter((p) => p.state === 'open' && p.mine.some((m) => !m.choice)).length);

	/** Нови обяви, събрания и документи от последното отваряне на раздела (RG-164). „Виж както съседа“ не пипа нищо. */
	const ids = $derived({ news: [...(v?.posts ?? []).map((p) => p.id), ...(v?.assemblies ?? []).map((x) => x.a.id)], docs: (v?.docs ?? []).map((d) => d.id) });
	let fresh = $state({ news: 0, docs: 0 });
	$effect(() => {
		if (!v || as || demo) return;
		for (const x of ['news', 'docs'] as const) if (tab === x) see(id, x, ids[x]);
		fresh = { news: unseen(id, 'news', ids.news), docs: unseen(id, 'docs', ids.docs) };
	});
	/** Гласът чака и е работа, а новото е само за сведение: двете са едно число, но с думи се различават. */
	const badge = (x: Tab) => (x === 'news' ? waiting + fresh.news : x === 'docs' ? fresh.docs : 0);
	const badgeText = (x: Tab) => [x === 'news' && waiting && t.pin.votes(waiting), x !== 'account' && x !== 'house' && fresh[x] && t.pin.fresh(fresh[x])].filter(Boolean).join(', ');
	$effect(() => void (as || demo || iconBadge(badge('news') + badge('docs'))));

	const today = todayIso();
	const meeting = $derived((v?.assemblies ?? []).filter((x) => !x.held && !x.a.cancelled && x.a.on >= today).at(-1));
	const now = monthOf(new Date());
	const loadReport = (m = '') => guard(async () => void (report = await api<Report>('GET', path('report', m && `m=${m}`))));
	$effect(() => {
		if (tab === 'house' && v && !report && !err) loadReport();
	});
	function go(x: Tab) {
		tab = x;
		profile = false;
		scrollTo({ top: 0 });
	}
	const vote = (poll: string, unit: string, choice: Choice) => guard(async () => void (v = await api<ResidentView>('POST', `home/${encodeURIComponent(id)}/vote`, { poll, unit, choice })));
	const call = $derived(callHref(v?.book.settings.callPhone));
	const bank = $derived(!!v?.book.settings.pay?.on);
	/** Банковият модул е изключен: пише на кого се плаща в брой (RG-136). */
	const cash = $derived(h.payCash(v?.book.settings.callName ?? '', v?.cashier ? h.payCashier : ''));
	let payOpen = $state(false);
	let payBox = $state<HTMLElement>();
	async function pay() {
		payOpen = true;
		await tick();
		payBox?.scrollIntoView({ behavior: 'smooth', block: 'start' });
	}
	const month = (m: string) => api<Report>('GET', path('report', `m=${m}`));
	const year = (y: string) => api<SummaryTable>('GET', path('year', `y=${y}`));
	const calm = $derived((v?.posts ?? []).filter((p) => !p.urgent));
	/** Без телефон, ПИН и имейл обратно се влиза само с бележката. */
	const out = () => (info && !info.phone && !info.email && !session.me?.manages && !confirm(h.outAsk) ? undefined : session.out());
	const toBook = () => {
		setCurrentId(as);
		return goto(`${resolve('/app/unit')}?id=${encodeURIComponent(mine ?? '')}`);
	};
	const seen = () => guard(async () => {
		await api('POST', 'me/notice');
		if (info) info.noticed = true;
	});
</script>

<svelte:head><title>{h.tabs[tab]} — Domovapp</title></svelte:head>

{#snippet event(x: Post)}{#if x.when}<p><strong>{n.on(dateBg(x.when), x.at)}</strong></p>{#if x.when >= today}<CalendarAdd event={{ uid: x.id, title: `${x.title} (${v!.book.settings.name})`, day: x.when, at: x.at, text: x.text }} href={demo ? undefined : `/api/${path('event', `p=${encodeURIComponent(x.id)}`)}`} />{/if}{/if}{/snippet}

<main class="wrap narrow stack">
	<header class="spread">
		<Brand sub={v?.book.settings.name ?? ''} href={demo ? `${resolve('/home')}${page.url.search}` : undefined} />
		{#if SERVER && session.me && !as}
			<div class="row">
				{#if session.me.manages}<a class="btn small" href={resolve('/start')}>{h.manage}</a>{/if}
				<button class={['btn', 'small', profile && 'primary']} aria-expanded={profile} onclick={() => (profile = !profile)}>{h.profile}</button>
				<button class="btn small" onclick={out}>{h.out}</button>
			</div>
		{/if}
	</header>
	{#if !SERVER && !demo}<p class="notice">{h.only}</p>{/if}
	{#if as}<div class="notice spread watch" role="status"><span>{h.asSeen(units.map((u) => unitLabel(v!.book, u)).join(', '))}</span><button class="btn small" onclick={toBook}>{h.asBack}</button></div>{/if}
	{#if err}<p class="notice err" role="alert">{err}</p>{/if}

	{#if info && !info.noticed}
		<section class="card stack">
			<h1 class="title">{h.privacy.title}</h1>
			{#each h.privacy.text as x (x)}<p>{x}</p>{/each}
			<div><button class="btn primary" onclick={seen}>{h.privacy.ok}</button></div>
		</section>
	{:else if v && info}
		{#if books.length > 1}<select class="inp" value={id} onchange={(e) => guard(() => show(e.currentTarget.value))} aria-label={h.tabs.house}>{#each books as b (b.id)}<option value={b.id}>{b.name}</option>{/each}</select>{/if}
		{#if profile}<Me bind:info />{/if}

		{#each urgent as x (x.id)}<div class="alarm" role="alert"><strong>{n.urgentBadge}: {x.title}</strong>{#if x.text}<p class="txt">{x.text}</p>{/if}{@render event(x)}</div>{/each}
		<nav aria-label="Domovapp">
			{#each TABS as x (x)}
				<button class={[tab === x && 'on']} aria-current={tab === x ? 'page' : undefined} onclick={() => go(x)}><svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d={ICON[x]} /></svg><span>{h.tabs[x]}</span>{#if badge(x)}<span class="count"><Pin n={badge(x)} text={badgeText(x)} /></span>{/if}</button>
			{/each}
		</nav>

		{#if tab === 'account'}
			<section class={['card', 'sum', balance < 0 && 'owes']}>
				<p class="muted">{units.map((u) => unitLabel(v!.book, u)).join(', ')}</p>
				{#if balance < 0 || (balance > 0 && !exempt)}
					<p class="big"><span class="word">{balance < 0 ? h.owe : h.ahead}</span>{' '}<span class="num whole">{formatEur(Math.abs(balance))}</span></p>
				{:else}<p class="big">{exempt ? h.exempt : h.even}</p>{/if}
			</section>
			{#if balance < 0}{#if bank}<button class="btn primary call" onclick={pay}>{h.payGo}</button>{:else}<p class="notice">{cash}</p>{/if}{/if}
			{#if call}<a class="btn call" href={call}>{h.call}{v.book.settings.callName ? ` (${v.book.settings.callName})` : ''}</a>{/if}
			<Phones phones={v.book.settings.phones ?? []} />
			{#if meeting}<button class="notice ask" onclick={() => go('news')}>{t.meet.title}: {when(meeting.a)}</button>{/if}
			{#if waiting}<button class="notice ask" onclick={() => go('news')}>{n.dash(waiting)}. {h.voteNow}</button>{/if}
			{#if !as && !demo}<InstallApp /><AskPush key={info.push} lead={t.ask.push.lead} />{/if}
			{#if calm.length}
				<section class="card stack">
					<h2>{h.news}</h2>
					{#each calm.slice(0, 2) as x (x.id)}<div class="ruling"><strong>{x.title}</strong> <span class="muted small">{x.when ? n.on(dateBg(x.when), x.at) : dateBg(x.date)}</span></div>{/each}
					<div><button class="btn" onclick={() => go('news')}>{h.allNews}</button></div>
				</section>
			{/if}
			{#if bank && !exempt}
				<section class="card stack" bind:this={payBox}><h2>{h.pay}</h2>{#if payOpen}<p>{h.payHow}</p>{/if}<PayInfo book={v.book} {units} amount={Math.max(0, -balance)} copy /><p class="muted small">{t.pay.qrHint}</p></section>
			{:else if !exempt}
				<section class="card stack"><h2>{h.pay}</h2><p>{cash}</p><p class="muted small">{h.payReceipt}</p></section>
			{/if}
			{#each v.accounts as a (a.unitId)}<section class="card"><AccountPanel book={v.book} account={a} charges={v.charges} unitId={a.unitId} brief={units.length === 1} /></section>{/each}
			{#each lived as u (u.id)}<DetailsAsk {v} book={id} unit={u} can={!as} onchange={(x) => (v = x)} />{/each}
		{:else if tab === 'house'}
			<div class="two">
				<section class="card"><p class="muted small">{h.inCash}</p><p class="big num">{formatEur(v.cash)}</p></section>
				{#if v.fund !== null}<section class="card"><p class="muted small">{h.inFund}</p><p class="big num">{formatEur(v.fund)}</p></section>{/if}
			</div>
			<section class="card stack"><Facade book={house!} accounts={states} {unknown} selected={mine} /><p class="muted small center">{h.facade}</p></section>
			{#if report}
				<section class="stack">
					<div class="spread">
						<h2>{h.report}</h2>
						<div class="row"><button class="btn small" disabled={report.month <= v.book.settings.startMonth} onclick={() => loadReport(addMonths(report!.month, -1))} aria-label="‹">‹</button><span class="small">{monthLabel(report.month)}</span><button class="btn small" disabled={report.month >= now} onclick={() => loadReport(addMonths(report!.month, 1))} aria-label="›">›</button></div>
					</div>
					<MonthReport book={v.book} {report} full={false} />
				</section>
			{/if}
		{:else if tab === 'docs'}
			<Archive {v} {id} root={as ? 'books' : 'home'} {today} {month} {year} />
		{:else}
			{#each v.assemblies as x (x.a.id)}<MeetCard v={x} book={v.book} {today} />{#if !x.held && !x.a.cancelled && x.a.on >= today}<CalendarAdd event={{ uid: x.a.id, title: `${t.meet.title} (${v.book.settings.name})`, day: x.a.on, at: x.a.at, minutes: 90, place: x.a.place }} href={demo ? undefined : `/api/${path('event', `a=${encodeURIComponent(x.a.id)}`)}`} />{/if}{/each}
			{#each v.polls as x (x.poll.id)}
				<article class="card stack">
					<div class="spread"><h2>{x.poll.title}</h2><span class={['badge', x.state !== 'open' && 'grey']}>{n.state[x.state]}{x.state === 'open' ? ` ${n.openUntil(dateBg(x.poll.until))}` : ''}</span></div>
					{#if x.poll.text}<p class="txt">{x.poll.text}</p>{/if}
					{#if x.poll.amount}<p class="small">{n.sheetCost(formatEur(x.poll.amount))}</p>{/if}
					{#if x.poll.stopped}<p class="muted small">{x.poll.stopped.reason}</p>{/if}
					{#if x.state === 'open'}
						{#each x.mine as m (m.unitId)}
							<div class="vote" role="group" aria-label={h.voteFor(low(m.number))}>
								{#if x.mine.length > 1}<span class="small">{h.voteFor(low(m.number))}</span>{/if}
								<div class="choices">{#each CHOICES as c (c)}<button class={['btn', c, m.choice === c && 'on']} aria-pressed={m.choice === c} disabled={!!as} onclick={() => vote(x.poll.id, m.unitId, c)}>{n.sign[c]} {n.choice[c]}</button>{/each}</div>
							</div>
						{/each}
						{#if !v.votes}<p class="small">{h.ownerVotes}</p>{/if}
						<p class="muted small">{n.voted(x.voted, x.total)}. {h.resultLater} {x.mine.some((m) => m.choice) ? h.changed : ''}</p>
					{:else if x.count}
						<PollResult count={x.count} ideal={x.ideal} total={x.total} />
						<p class="small">{n.voted(x.voted, x.total)}. {#each x.mine as m (m.unitId)}{#if m.choice}{h.vote}{x.mine.length > 1 ? ` (${low(m.number)})` : ''}: {n.choice[m.choice].toLowerCase()}. {/if}{/each}</p>
					{/if}
					<p class="muted small">{n.notAssembly}</p>
				</article>
			{/each}
			{#if !as}<ReportIssue book={id} {units} label={(u) => unitLabel(v!.book, u)} ondone={(x) => (v = x)} />{/if}
			{#each calm as x (x.id)}
				<article class="card stack"><div class="spread"><h2>{x.title}</h2><span class="muted small">{dateBg(x.date)}</span></div>{#if x.text}<p class="txt">{x.text}</p>{/if}{@render event(x)}</article>
			{/each}
			{#if v.rulings.length}
				<section class="card stack">
					<h2>{n.rulings}</h2>
					{#each v.rulings as x (x.id)}<div class="ruling"><strong>№ {x.no}. {x.title}</strong> <span class="muted small">{dateBg(x.date)}, {n.kind[x.kind].toLowerCase()}</span>{#if x.text}<p class="txt small">{x.text}</p>{/if}</div>{/each}
				</section>
			{/if}
			{#if !v.assemblies.length && !v.polls.length && !v.posts.length && !v.rulings.length}<p class="muted">{n.empty.posts}</p>{/if}
			{#each v.issues as x (x.id)}
				<article class="card stack">
					<div class="spread"><h2>{x.title}</h2><span class={['badge', x.state === 'done' && 'grey']}>{t.issues.state[x.state]}</span></div>
					<p class="muted small">{dateBg(x.date)}{x.mine ? `, ${t.issues.mine}` : ''}</p>
					{#if x.text}<p class="txt">{x.text}</p>{/if}
					<FileLinks book={id} files={x.files} title={x.title} root={as ? 'books' : 'home'} />
					<IssueSteps steps={x.steps} />
				</article>
			{/each}
			{#if v.book.settings.group}<div><a class="btn" href={v.book.settings.group} target="_blank" rel="noopener noreferrer">{h.group}</a></div>{/if}
		{/if}
	{:else if SERVER && info && !books.length}
		<p class="notice">{t.user.none}</p>
	{/if}
</main>

<style>
	.narrow {
		max-width: 720px;
		padding-bottom: 96px;
	}
	h2 {
		margin: 0;
		font-size: 1.125rem;
	}
	p {
		margin: 0;
	}
	.big {
		font-size: 1.625rem;
		font-weight: 700;
		letter-spacing: -0.5px;
	}
	/* Най-важното се чете и без очила. */
	.sum .big {
		font-size: clamp(2rem, 10vw, 3rem);
		line-height: 1.15;
	}
	/* Думата е над сумата, затова сумата стои винаги цяла и на едно и също място (RG-176). */
	.word {
		display: block;
		font-size: 1.375rem;
		letter-spacing: -0.2px;
	}
	.call {
		justify-content: center;
		min-height: 60px;
		font-size: 1.1875rem;
		text-align: center;
	}
	.watch {
		position: sticky;
		z-index: 9;
		top: 8px;
	}
	.sum {
		display: grid;
		gap: 4px;
		background: var(--paid-tint);
		border-color: var(--paid-line);
	}
	.sum.owes {
		background: var(--due-tint);
		border-color: var(--due);
	}
	.sum.owes .big {
		color: var(--due);
	}
	.two {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
		gap: 12px;
	}
	.center {
		text-align: center;
	}
	.txt {
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	.alarm {
		display: grid;
		gap: 6px;
		padding: 14px 16px;
		border: 2px solid var(--accent);
		border-radius: var(--radius-md);
		background: #fff4e5;
		overflow-wrap: anywhere;
	}
	.ask {
		border: 0;
		text-align: left;
		font-weight: 600;
		cursor: pointer;
	}
	nav {
		position: fixed;
		z-index: 10;
		inset: auto 0 0;
		display: flex;
		justify-content: center;
		gap: 4px;
		padding: 8px 10px calc(8px + env(safe-area-inset-bottom));
		background: var(--card);
		border-top: 1px solid var(--line);
	}
	nav button {
		position: relative;
		flex: 1 1 0;
		display: grid;
		justify-items: center;
		gap: 2px;
		min-width: 0;
		max-width: 150px;
		min-height: 54px;
		padding: 5px 2px;
		border: 0;
		border-radius: 18px;
		background: none;
		/* Четирите думи се събират и на малък телефон, и с едър шрифт. */
		font-size: min(0.875rem, 3.7vw);
		font-weight: 600;
		cursor: pointer;
	}
	nav svg {
		fill: none;
		stroke: currentColor;
		stroke-width: 1.7;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	nav button.on {
		background: var(--primary);
		color: #fff;
	}
	.count {
		position: absolute;
		top: 2px;
		left: calc(50% + 8px);
	}
	.vote {
		display: grid;
		gap: 6px;
	}
	.choices {
		display: grid;
		gap: 8px;
	}
	.choices .btn {
		min-height: 48px;
	}
	.choices .on {
		color: #fff;
	}
	.choices .yes.on {
		background: var(--paid-ink);
		border-color: var(--paid-ink);
	}
	.choices .no.on {
		background: var(--due);
		border-color: var(--due);
	}
	.choices .abstain.on {
		background: var(--muted);
		border-color: var(--muted);
	}
	.ruling {
		padding-top: 10px;
		border-top: 1px solid var(--line);
	}
	@media (min-width: 560px) {
		.choices {
			grid-template-columns: repeat(3, 1fr);
		}
	}
	@media (min-width: 760px) {
		.narrow {
			padding-bottom: 48px;
		}
		nav {
			position: static;
			justify-content: flex-start;
			padding: 4px;
			border: 1px solid var(--line);
			border-radius: 999px;
			width: fit-content;
		}
		nav button {
			flex: none;
			grid-auto-flow: column;
			align-items: center;
			gap: 8px;
			max-width: none;
			min-height: 40px;
			padding: 6px 18px;
			border-radius: 999px;
			font-size: 0.875rem;
		}
		.count {
			position: static;
		}
	}
</style>
