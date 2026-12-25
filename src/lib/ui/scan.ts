/**
 * „Сканирай кода“ (RG-123): четене на QR код от камерата или от снимка, изцяло в телефона.
 * Където браузърът сам чете кодове (Chrome на Android и Mac), се ползва той; иначе — декодерът от пакета qr, който се зарежда чак тук.
 */
export interface Pixels {
	width: number;
	height: number;
	data: Uint8ClampedArray | Uint8Array;
}
type Detector = { detect: (src: CanvasImageSource) => Promise<Array<{ rawValue: string }>> };
type DetectorClass = { new (o: { formats: string[] }): Detector; getSupportedFormats?: () => Promise<string[]> };

/** Един кадър: текстът на кода или null. ms: колко да се търси; при снимка има време. */
export async function readPixels(p: Pixels, ms = 90): Promise<string | null> {
	const { decodeQR } = await import('qr/decode.js');
	try {
		return decodeQR(p, { timeLimit: ms }) || null;
	} catch {
		// Няма код в този кадър.
		return null;
	}
}

/** Четецът на браузъра, ако наистина чете QR: на някои телефони го има, а списъкът му е празен. */
async function nativeDetector(): Promise<Detector | null> {
	const D = (globalThis as { BarcodeDetector?: DetectorClass }).BarcodeDetector;
	try {
		if (!D || !(await D.getSupportedFormats?.())?.includes('qr_code')) return null;
		return new D({ formats: ['qr_code'] });
	} catch {
		return null;
	}
}

type Source = HTMLVideoElement | ImageBitmap;
const sizeOf = (s: Source) => ('videoWidth' in s ? [s.videoWidth, s.videoHeight] : [s.width, s.height]);

export interface Reader {
	/** Поредният кадър от камерата. */
	frame: (v: HTMLVideoElement) => Promise<string | null>;
	photo: (b: ImageBitmap) => Promise<string | null>;
}
export async function makeReader(): Promise<Reader> {
	let native = await nativeDetector();
	const canvas = document.createElement('canvas');
	const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
	/** part: средата на кадъра, за да се прочете и далечен код. */
	const grab = (s: Source, side: number, part = 1): Pixels | null => {
		const [w, h] = sizeOf(s);
		if (!w || !h) return null;
		const [cw, ch] = [w * part, h * part];
		const k = Math.min(1, side / Math.min(cw, ch));
		canvas.width = Math.round(cw * k);
		canvas.height = Math.round(ch * k);
		ctx.drawImage(s, (w - cw) / 2, (h - ch) / 2, cw, ch, 0, 0, canvas.width, canvas.height);
		return ctx.getImageData(0, 0, canvas.width, canvas.height);
	};
	const byNative = async (s: Source) => {
		if (!native) return null;
		try {
			return (await native.detect(s))[0]?.rawValue || null;
		} catch {
			// Обещава, а не може: оттук нататък чете нашият.
			native = null;
			return null;
		}
	};
	let n = 0;
	return {
		async frame(v) {
			if (native) {
				const got = await byNative(v);
				if (got || native) return got;
			}
			const p = n++ % 2 ? grab(v, 480, 0.5) : grab(v, 600);
			return p && readPixels(p);
		},
		async photo(b) {
			const got = await byNative(b);
			if (got) return got;
			for (const [side, part] of [[900, 1], [1800, 1], [450, 1], [1200, 0.5]] as const) {
				const p = grab(b, side, part);
				const text = p && (await readPixels(p, 1500));
				if (text) return text;
			}
			return null;
		}
	};
}

/** Какво е прочетеното, когато не е код за сграда: човекът да разбере кой код държи. */
export type Kind = 'bank' | 'wifi' | 'app' | 'link' | 'other';
export function kindOf(text: string, here = ''): Kind {
	if (/^BCD\r?\n/.test(text)) return 'bank';
	if (/^WIFI:/i.test(text)) return 'wifi';
	try {
		const u = new URL(text);
		if (u.hostname === 'domovapp.github.io' || u.origin === here) return 'app';
		return /^https?:$/.test(u.protocol) ? 'link' : 'other';
	} catch {
		return 'other';
	}
}

/** Защо камерата не тръгва. */
export type Trouble = 'denied' | 'none' | 'busy' | 'insecure';
export function troubleOf(e: unknown): Trouble {
	const n = (e as { name?: string } | null)?.name ?? '';
	return n === 'NotAllowedError' || n === 'SecurityError' ? 'denied' : n === 'NotFoundError' || n === 'OverconstrainedError' ? 'none' : 'busy';
}
