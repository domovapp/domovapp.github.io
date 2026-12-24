import { api } from '../store/remote.ts';

export interface Sent {
	/** Вече е пратен на тази дата и нищо не е тръгнало. */
	sentOn?: string;
	people: number;
	mail: number;
	push: number;
}
export const sendMonth = (book: string, month: string, again = false): Promise<Sent> => api<Sent>('POST', `books/${encodeURIComponent(book)}/monthmail`, { month, again });
