// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
	/** Версията от package.json (vite.config.ts). */
	const __VERSION__: string;
	/** Направено ли е за Domovapp Server (npm run build:server). */
	const __SERVER__: boolean;
	namespace App {
		// interface Error {}
		// interface Locals {}
		interface PageData {
			/** Заглавие и описание на страница от сайта. */
			head?: import('#lib/site/pages.ts').Head;
		}
		// interface PageState {}
		// interface Platform {}
	}
}

export {};
