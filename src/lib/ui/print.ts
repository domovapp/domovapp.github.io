import { log } from '../store/log.ts';

/** Печата само дадения елемент: копие в края на страницата, останалото е скрито (app.css). */
export function printNode(node: HTMLElement): void {
	log('file', `Печат от ${location.pathname}`);
	document.getElementById('print')?.remove();
	const box = document.createElement('div');
	box.id = 'print';
	box.append(node.cloneNode(true));
	document.body.append(box);
	document.body.classList.add('printing');
	const done = () => {
		document.body.classList.remove('printing');
		box.remove();
	};
	addEventListener('afterprint', done, { once: true });
	print();
}
