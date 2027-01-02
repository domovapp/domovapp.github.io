import { expect, it } from 'vitest';
import { fileName, setupFiles } from './files.ts';

it('сваленият инсталатор е с версията в името, за всяка система (RG-178)', () => {
	const f = setupFiles('0.22.4');
	expect(Object.values(f).map(fileName)).toEqual(['Domovapp-Server-Setup_0.22.4.exe', 'Domovapp-Server-Mac_0.22.4.pkg', 'Domovapp-Server-Linux-x64_0.22.4.deb', 'Domovapp-Server-Linux-arm64_0.22.4.deb']);
	expect(f.Windows).toContain('/releases/download/v0.22.4/');
});
it('без известно издание връзките са към файловете без версия от последното', () => {
	expect(setupFiles().Windows).toMatch(/\/releases\/latest\/download\/Domovapp-Server-Setup\.exe$/);
});
