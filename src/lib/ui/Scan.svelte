<script lang="ts">
	import { onDestroy, tick } from 'svelte';
	import { t } from '../texts/index.ts';
	import { install } from './install.svelte.ts';
	import { makeReader, troubleOf, type Reader, type Trouble } from './scan.ts';

	/**
	 * Голям бутон, който отваря камерата тук и чете QR кода (RG-123). Видеото не излиза от телефона и не се записва.
	 * onfound връща null, когато кодът е приет, иначе — защо не става; тогава сканирането продължава.
	 */
	let { onfound }: { onfound: (text: string) => Promise<string | null> } = $props();
	const s = t.scan;
	let state_ = $state<'off' | 'starting' | 'on' | 'trouble'>('off');
	let trouble = $state<Trouble | 'inapp'>('busy');
	let err = $state('');
	let checking = $state(false);
	let video = $state<HTMLVideoElement>();
	let stream: MediaStream | null = null;
	/** Всяко пускане и спиране сменя номера: закъсняла камера или кадър от предишното не прави нищо. */
	let turn = 0;
	/** Камерата е спряна само защото страницата е скрита. */
	let resting = false;
	let reader: Promise<Reader> | null = null;
	let last = { text: '', at: 0 };
	const sys = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1) ? 'iphone' : /Android/.test(navigator.userAgent) ? 'android' : 'other';
	const why = $derived(trouble === 'denied' ? s.denied[sys] : s[trouble]);

	function halt() {
		turn++;
		for (const x of stream?.getTracks() ?? []) x.stop();
		stream = null;
		if (video) video.srcObject = null;
	}
	function close() {
		halt();
		resting = checking = false;
		state_ = 'off';
	}
	const fail = (x: Trouble | 'inapp') => {
		close();
		trouble = x;
		state_ = 'trouble';
	};
	async function start() {
		halt();
		err = '';
		last = { text: '', at: 0 };
		if (!navigator.mediaDevices?.getUserMedia) return fail(install.way === 'inapp' ? 'inapp' : isSecureContext ? 'none' : 'insecure');
		const me = turn;
		state_ = 'starting';
		try {
			reader ??= makeReader();
			const got = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } });
			if (me !== turn) return got.getTracks().forEach((x) => x.stop());
			stream = got;
			// Друго приложение взе камерата или разрешението е махнато.
			got.getTracks().forEach((x) => (x.onended = () => me === turn && fail('busy')));
			await tick();
			if (!video || me !== turn) return;
			video.srcObject = got;
			await video.play().catch(() => undefined);
			state_ = 'on';
			await look(me, await reader);
		} catch (e) {
			reader = null;
			if (me === turn) fail(troubleOf(e) === 'denied' && install.way === 'inapp' ? 'inapp' : troubleOf(e));
		}
	}
	async function look(me: number, r: Reader) {
		while (me === turn && video) {
			const text = video.readyState >= 2 ? await r.frame(video) : null;
			if (me !== turn) return;
			if (text && (await take(text))) return;
			await new Promise((ok) => setTimeout(ok, 80));
		}
	}
	/** Същият отказан код пред камерата не се проверява на всеки кадър. */
	async function take(text: string): Promise<boolean> {
		if (text === last.text && Date.now() - last.at < 5000) return false;
		checking = true;
		const no = await onfound(text).catch((e: Error) => e.message);
		checking = false;
		last = { text, at: Date.now() };
		err = no ?? '';
		if (no !== null) return false;
		navigator.vibrate?.(60);
		close();
		return true;
	}
	async function photo(e: Event) {
		const box = e.currentTarget as HTMLInputElement;
		const file = box.files?.[0];
		box.value = '';
		if (!file) return;
		err = '';
		last = { text: '', at: 0 };
		checking = true;
		let text: string | null = null;
		try {
			const b = await createImageBitmap(file);
			text = await (await (reader ??= makeReader())).photo(b);
			b.close();
		} catch {
			// Файлът не е снимка.
			reader = null;
		}
		checking = false;
		if (!text) return void (err = s.noCode);
		await take(text);
	}
	function onhide() {
		if (document.hidden && (state_ === 'on' || state_ === 'starting') && stream) {
			halt();
			resting = true;
			state_ = 'starting';
		} else if (!document.hidden && resting) {
			resting = false;
			void start();
		}
	}
	onDestroy(halt);
</script>

<svelte:document onvisibilitychange={onhide} />
<svelte:window onpagehide={close} />

<div class="scan">
	{#if state_ === 'on' || state_ === 'starting'}
		<div class="view">
			<!-- svelte-ignore a11y_media_has_caption -->
			<video bind:this={video} playsinline muted autoplay aria-label={s.aim}></video>
			<span class="frame" aria-hidden="true"></span>
		</div>
		<p class="aim" role="status">{checking ? s.checking : state_ === 'starting' ? s.starting : s.aim}</p>
	{:else}
		<button type="button" class="btn primary big" onclick={start}>
			<svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true"><path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M8 8h3v3H8zM13 13h3v3h-3zM13 8h3M8 13v3" /></svg>
			<span>{state_ === 'trouble' ? s.again : s.button}</span>
		</button>
		{#if state_ === 'trouble'}<p class="notice warn" role="alert">{why}</p>{:else if checking}<p class="aim" role="status">{s.checking}</p>{/if}
	{/if}
	{#if err}<p class="notice err" role="alert">{err}</p>{/if}
	{#if state_ !== 'off' || err}
		<div class="row">
			{#if state_ === 'on' || state_ === 'starting'}<button type="button" class="btn" onclick={close}>{s.close}</button>{/if}
			<label class="btn">{s.photo}<input type="file" accept="image/*" onchange={photo} /></label>
		</div>
	{/if}
</div>

<style>
	.scan {
		display: grid;
		gap: 12px;
	}
	.big {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 14px;
		width: 100%;
		min-height: 76px;
		padding: 14px 18px;
		font-size: 1.375rem;
		line-height: 1.2;
	}
	.big span {
		min-width: 0;
	}
	svg {
		flex: none;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.8;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.view {
		position: relative;
		width: min(100%, 440px);
		aspect-ratio: 1;
		justify-self: center;
		overflow: hidden;
		border-radius: var(--radius-md);
		background: #13212b;
	}
	video {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.frame {
		position: absolute;
		inset: 14%;
		border: 4px solid #fff;
		border-radius: 18px;
		box-shadow: 0 0 0 999px rgb(19 33 43 / 0.35);
	}
	p {
		margin: 0;
	}
	.aim {
		text-align: center;
		font-size: 1.0625rem;
		font-weight: 600;
	}
	.row {
		justify-content: center;
	}
	label {
		position: relative;
	}
	/* Скрит е за окото, но се стига с клавиатура и екранен четец. */
	input {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		opacity: 0;
		cursor: pointer;
	}
</style>
