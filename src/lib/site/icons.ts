/** Иконите на сайта (Phosphor, MIT). След промяна: scripts/make-icons.mjs. */
export const ICONS = [
	'app-window', 'archive', 'arrow-right', 'bank', 'bell', 'broom', 'browser', 'buildings', 'calculator', 'calendar-check', 'camera', 'chart-bar',
	'chat-circle-text', 'check-circle', 'check-square', 'cloud', 'code', 'coins', 'copy', 'desktop', 'device-mobile', 'download-simple', 'elevator',
	'envelope-open', 'eye-slash', 'file-code', 'folder-open', 'globe-simple', 'hand-coins', 'hard-drives', 'house-line', 'key', 'laptop', 'lightbulb',
	'list-checks', 'lock-key', 'map-pin', 'percent', 'play-circle', 'plug', 'push-pin', 'qr-code', 'receipt', 'scroll', 'shield-check',
	'sliders-horizontal', 'terminal-window', 'user-circle', 'users-three', 'vault', 'wallet', 'warning', 'wrench'
] as const;
export type IconName = (typeof ICONS)[number];
