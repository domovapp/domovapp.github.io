/** Иконите на сайта (Phosphor, MIT). След промяна: scripts/make-icons.mjs. */
export const ICONS = [
	'app-window', 'archive', 'arrow-right', 'arrows-clockwise', 'bank', 'bell', 'broom', 'browser', 'buildings', 'calculator', 'calendar-check',
	'calendar-plus', 'camera', 'chart-bar', 'chat-circle-text', 'check-circle', 'check-square', 'clock-counter-clockwise', 'cloud', 'code', 'coins',
	'copy', 'desktop', 'device-mobile', 'device-tablet', 'download-simple', 'elevator', 'envelope-open', 'eye-slash', 'file-code', 'file-text', 'folder-open', 'garage',
	'gavel', 'globe-simple', 'hand-coins', 'handshake', 'hard-drives', 'headset', 'house-line', 'key', 'laptop', 'lightbulb', 'list-checks', 'lock-key', 'map-pin',
	'megaphone', 'palette', 'pencil-simple-line', 'percent', 'phone-call', 'play-circle', 'plug', 'push-pin', 'qr-code', 'receipt', 'scroll',
	'shield-check', 'sign-out', 'sliders-horizontal', 'sparkle', 'table', 'terminal-window', 'user-circle', 'user-switch', 'users', 'users-three', 'vault',
	'wallet', 'warning', 'wifi-slash', 'wrench'
] as const;
export type IconName = (typeof ICONS)[number];
