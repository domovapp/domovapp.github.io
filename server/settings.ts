/** Файлът с настройките на Windows: редове КЛЮЧ=стойност и бележки с #. Другите редове не се пипат. */
const line = (key: string) => new RegExp(`^[ \\t]*${key}[ \\t]*=(.*)$`, 'm');

export const getSetting = (text: string, key: string): string => line(key).exec(text)?.[1].trim() ?? '';

/** value null маха реда. */
export function setSetting(text: string, key: string, value: string | null): string {
	const has = line(key).test(text);
	if (value === null) return has ? text.replace(new RegExp(`^[ \\t]*${key}[ \\t]*=.*(\\r?\\n|$)`, 'm'), '') : text;
	if (has) return text.replace(line(key), () => `${key}=${value}`);
	return `${text}${text === '' || text.endsWith('\n') ? '' : '\n'}${key}=${value}\n`;
}

export const newSettings = (port: number) => `# Настройки на Domovapp Server.
# След промяна рестартирайте услугата „Domovapp Server“ или компютъра.

PORT=${port}
HOST=127.0.0.1

# Адресът отвън, когато има такъв. Махнете # отпред и напишете своя:
# PUBLIC_URL=https://vhod.example.com

# Второ място за нощния архив и файловете, например външен диск:
# BACKUP_DIR=D:\\Domovapp-arhiv
`;
