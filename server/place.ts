/** Къде стои всичко, което не е програмата, при инсталирания сървър. Знаят го и сървърът, и командата domovapp. */
import { join } from 'node:path';

const win = process.platform === 'win32';
const mac = process.platform === 'darwin';

export const place = (() => {
	if (process.platform === 'linux')
		return { file: '/etc/domovapp/nastroyki.txt', data: '/var/lib/domovapp', code: '/run/domovapp/kod.txt', tools: '/var/cache/domovapp', log: 'journalctl -u domovapp' };
	const root = win ? join(process.env.ProgramData || 'C:\\ProgramData', 'Domovapp') : '/Library/Application Support/Domovapp';
	return { file: join(root, 'nastroyki.txt'), data: join(root, 'danni'), code: join(root, 'vhod', 'kod.txt'), tools: root, log: join(root, 'danni', 'server.log') };
})();

/**
 * Обновяване (RG-113). Сървърът няма права да инсталира: оставя бележка в своята папка, а частта с права я намира.
 * Останалото е в папка, в която сървърът само чете. Същите пътища са в packages/linux и packages/mac.
 */
const dir = join(place.tools, 'obnovyavane');
export const updating = {
	/** Бележката „искам обновяване“. */
	wish: join(place.data, 'obnovi'),
	dir,
	state: join(dir, 'state.json'),
	/** Има го, докато обновяването не е свършило: след спрян ток се продължава от него. */
	open: join(dir, 'nedovarsheno'),
	log: join(dir, 'obnovyavane.log'),
	/** Само на Windows: копие на програмата, от което се обновява, защото работещ файл не може да се смени. */
	copy: join(dir, 'programa')
};
/** Задачите в Windows Task Scheduler: първата я пуска сървърът, втората работи от копието и след рестарт. */
export const TASK = 'Domovapp obnovyavane';
export const TASK2 = 'Domovapp obnovyavane 2';
