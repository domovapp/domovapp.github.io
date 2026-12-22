/** Последните версии за страница „Изтегляне“ идват от CHANGELOG.md, за да не се пишат на две места. */
export interface Release {
	version: string;
	date: string;
	changes: string[];
}

export function releases(text: string, count = 3): Release[] {
	return text
		.split(/^## /m)
		.slice(1)
		.map((part) => {
			const [head, ...lines] = part.split('\n');
			const [version, date = ''] = head.trim().split(/\s+—\s+/);
			const body = lines.map((l) => l.trim()).filter(Boolean);
			return { version, date, changes: body.map((l) => l.replace(/^- /, '').replace(/\*\*|`/g, '')) };
		})
		.filter((r) => r.date)
		.slice(0, count);
}

/** Размер на файл, както се казва на човек: „26 KB“, „2,4 MB“. */
export const size = (bytes: number) => (bytes < 1_000_000 ? `${Math.round(bytes / 1000)} KB` : `${(bytes / 1_000_000).toFixed(1).replace('.', ',')} MB`);
