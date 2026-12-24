/// <reference types="vitest/config" />
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };

export default defineConfig(({ mode }) => ({
	// --mode server: приложението говори с Domovapp Server, вместо да пази данните в браузъра.
	define: { __VERSION__: JSON.stringify(version), __SERVER__: JSON.stringify(mode === 'server') },
	plugins: [
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			// Статичен сайт: работи на GitHub Pages, на всеки хостинг и офлайн.
			adapter: adapter({ fallback: '404.html' }),
			// В GitHub Pages сайтът живее под /domovapp; локално е в корена.
			// На 10 минути проверява за нова версия и предлага обновяване.
			version: { pollInterval: 600_000 },
			paths: { base: (process.env.BASE_PATH ?? '') as '' | `/${string}` }
		})
	],
	// Паролите се смятат нарочно бавно, а машините в GitHub са по-бавни от обикновен компютър.
	test: { include: ['src/**/*.test.ts', 'server/**/*.test.ts'], testTimeout: 20_000 }
}));
