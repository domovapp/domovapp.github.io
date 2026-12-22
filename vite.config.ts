/// <reference types="vitest/config" />
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };

export default defineConfig({
	define: { __VERSION__: JSON.stringify(version) },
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
	test: { include: ['src/**/*.test.ts'] }
});
