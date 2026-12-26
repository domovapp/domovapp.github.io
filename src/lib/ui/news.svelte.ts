import type { View } from './version.ts';

/** Последното, което сървърът е казал за версиите: едно и също за „Версия“ и за значката до нея (RG-162). */
export const news = new (class {
	view = $state.raw<View | null>(null);
})();
