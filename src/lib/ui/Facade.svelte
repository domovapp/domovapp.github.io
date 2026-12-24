<script lang="ts">
	import type { Account, Status } from '../core/ledger.ts';
	import type { Book } from '../core/types.ts';
	import { entranceName, STATUS_SIGN, STATUS_TEXT, unitName } from './labels.ts';

	interface Props {
		book: Book;
		accounts: Map<string, Account>;
		selected?: string | null;
		filter?: 'all' | Status;
		/** Показва само този вход. */
		entrance?: string;
		onselect?: (unitId: string) => void;
		/** Имоти с невнесена годишна вноска след срока — оранжева точка (RG-23). */
		marked?: Set<string>;
		/** Само картинка: без знаци и натискане (преглед в съветника). */
		plain?: boolean;
		/** Имоти без известно състояние са сиви: съседът вижда цвят само на своя (RG-79). */
		unknown?: Set<string>;
	}
	let { book, accounts, selected = null, filter = 'all', entrance = 'all', onselect, marked, plain = false, unknown }: Props = $props();

	const blocks = $derived(
		book.entrances.filter((e) => entrance === 'all' || e.id === entrance).map((e) => {
			const units = book.units.filter((u) => u.entranceId === e.id);
			const floors = [...new Set(units.map((u) => u.floor))].sort((a, b) => b - a);
			const building = book.buildings.find((b) => b.id === e.buildingId);
			return {
				id: e.id,
				title: book.entrances.length > 1 || book.buildings.length > 1 ? `${building?.name ?? ''}, ${entranceName(e)}` : '',
				floors: floors.map((f) => ({ floor: f, units: units.filter((u) => u.floor === f) }))
			};
		})
	);
	const statusOf = (id: string): Status => accounts.get(id)?.status ?? 'paid';
</script>

<div class="facades">
	{#each blocks as b (b.id)}
		<div class="block">
			{#if b.title}<p class="btitle">{b.title}</p>{/if}
			<div class="roof" aria-hidden="true"></div>
			<div class="facade">
				{#each b.floors as f (f.floor)}
					<div class="floor">
						<span class="fno" aria-hidden="true">{f.floor}</span>
						<div class="wins" style:--n={f.units.length} style:--least={f.units.every((u) => u.number.length < 3) ? '42px' : null}>
							{#each f.units as u (u.id)}
								{#if plain}<span class="win paid"><span class="no">{u.number}</span></span>{:else}<button
									class={['win', unknown?.has(u.id) ? 'unknown' : statusOf(u.id), filter !== 'all' && filter !== statusOf(u.id) && 'dim', selected === u.id && 'sel']}
									disabled={!onselect}
									aria-label="{unitName(u)}{unknown?.has(u.id) ? '' : `: ${STATUS_TEXT[statusOf(u.id)]}`}{marked?.has(u.id) ? ', годишната вноска не е внесена' : ''}"
									aria-pressed={selected === u.id}
									onclick={() => onselect?.(u.id)}
								>
									<span class="no">{u.number}</span>{#if !unknown?.has(u.id)}<span class="sg" aria-hidden="true">{STATUS_SIGN[statusOf(u.id)]}</span>{/if}{#if marked?.has(u.id)}<span class="dot" aria-hidden="true"></span>{/if}
								</button>{/if}
							{/each}
						</div>
					</div>
				{/each}
				<div class="door" aria-hidden="true"></div>
			</div>
		</div>
	{/each}
</div>

<style>
	.dot {
		position: absolute;
		top: 4px;
		right: 4px;
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: var(--accent);
		box-shadow: 0 0 0 2px #fff;
	}
	.facades {
		display: flex;
		flex-wrap: wrap;
		gap: 22px;
		justify-content: center;
	}
	.block {
		flex: 1 1 300px;
		max-width: 460px;
	}
	.btitle {
		margin: 0 0 8px;
		font-size: 0.875rem;
		font-weight: 600;
		text-align: center;
	}
	.roof {
		height: 34px;
		margin: 0 -12px;
		background: var(--tone);
		clip-path: polygon(50% 0, 100% 100%, 0 100%);
	}
	.facade {
		border: 3px solid var(--tone);
		border-top: 0;
		border-radius: 0 0 16px 16px;
		padding: 14px 14px 0;
		background: var(--tone-tint);
	}
	.floor {
		display: grid;
		grid-template-columns: 18px 1fr;
		align-items: center;
		gap: 8px;
		margin-bottom: 8px;
	}
	.fno {
		font-size: 0.6875rem;
		color: var(--muted);
		text-align: center;
	}
	.wins {
		display: grid;
		/* auto-fit: етаж с два имота има два широки прозореца, а със седем — седем тесни, стига номерата да се четат. */
		grid-template-columns: repeat(auto-fit, minmax(clamp(var(--least, 56px), calc((100% - (var(--n) - 1) * 7px) / var(--n) - 0.1px), 56px), 1fr));
		gap: 7px;
	}
	.win {
		height: 46px;
		border-radius: 11px;
		border: 2px solid transparent;
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0 clamp(4px, 14%, 8px);
		cursor: pointer;
		transition: opacity 0.2s;
		position: relative;
	}
	.win .no {
		font-weight: 600;
		font-size: 0.9375rem;
	}
	.win .sg {
		font-weight: 700;
		font-size: 0.8125rem;
	}
	.win.paid {
		background: var(--paid);
		border-color: var(--paid-line);
	}
	.win.owes {
		background: var(--due-tint);
		border-color: var(--due);
		color: var(--due);
	}
	.win.exempt {
		background: var(--off);
		border-color: #d5dedf;
		color: var(--muted);
	}
	.win.unknown {
		background: #fff;
		border-color: var(--line);
	}
	.win:disabled {
		color: inherit;
		cursor: default;
	}
	.win.owes:disabled {
		color: var(--due);
	}
	.win.dim {
		opacity: 0.22;
	}
	.win.sel {
		box-shadow:
			0 0 0 2px #fff,
			0 0 0 4px var(--ink);
	}
	span.win {
		justify-content: center;
		cursor: default;
	}
	@media (max-width: 480px) {
		.roof {
			margin: 0 -8px;
		}
		.facade {
			padding: 12px 10px 0;
		}
		.floor {
			grid-template-columns: 14px 1fr;
			gap: 6px;
		}
		.wins {
			grid-template-columns: repeat(auto-fit, minmax(clamp(var(--least, 48px), calc((100% - (var(--n) - 1) * 5px) / var(--n) - 0.1px), 48px), 1fr));
			gap: 5px;
		}
		.win {
			padding: 0 5px;
		}
	}
	.door {
		width: 52px;
		height: 58px;
		margin: 4px auto 0;
		background: var(--primary);
		border-radius: 9px 9px 0 0;
	}
</style>
