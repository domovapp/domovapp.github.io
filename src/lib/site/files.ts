export const REPO = 'https://github.com/domovapp/domovapp.github.io';
const LATEST = `${REPO}/releases/latest/download/`;
export const SUMS = `${LATEST}SHA256SUMS.txt`;

/**
 * Инсталаторите на Server (RG-178). Човек сваля файл с версията в името: Domovapp-Server-Setup_0.22.4.exe. Коя е последната,
 * казва .github/workflows/pages.yml: сайтът се публикува преди изданието, а връзка към файл, който още го няма, не бива да има.
 * Без нея връзките са към същите файлове без версия, които ползват и сървърите, когато се обновяват сами.
 */
export function setupFiles(version = '') {
	const at = (name: string, ext: string) => (version ? `${REPO}/releases/download/v${version}/${name}_${version}.${ext}` : `${LATEST}${name}.${ext}`);
	return {
		Windows: at('Domovapp-Server-Setup', 'exe'),
		Mac: at('Domovapp-Server-Mac', 'pkg'),
		Linux: at('Domovapp-Server-Linux-x64', 'deb'),
		arm: at('Domovapp-Server-Linux-arm64', 'deb')
	};
}
/** Името, под което файлът се записва на компютъра. */
export const fileName = (url: string) => url.slice(url.lastIndexOf('/') + 1);
