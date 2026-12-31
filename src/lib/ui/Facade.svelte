<script lang="ts">
	import type { Account, Status } from '../core/ledger.ts';
	import { flat, levels } from '../core/floors.ts';
	import type { Book, Unit } from '../core/types.ts';
	import { t } from '../texts/index.ts';
	import { entranceName, entrancesOf, STATUS_SIGN, STATUS_TEXT, unitName } from './labels.ts';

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
		entrancesOf(book).filter((e) => entrance === 'all' || e.id === entrance).map((e) => {
			const units = book.units.filter((u) => u.entranceId === e.id);
			const building = book.buildings.find((b) => b.id === e.buildingId);
			return {
				id: e.id,
				title: book.entrances.length > 1 || book.buildings.length > 1 ? `${building?.name ?? ''}, ${entranceName(e)}` : '',
				noFloors: flat(units),
				...levels(units)
			};
		})
	);
	/** Късите номера се събират и в по-тесен прозорец. */
	const least = (units: Unit[]) => (units.length < 9 && units.every((u) => u.number.length < 3) ? '42px' : null);
	const statusOf = (id: string): Status => accounts.get(id)?.status ?? 'paid';
</script>

<div class="facades">
	{#each blocks as b (b.id)}
		<div class="block">
			{#if b.title}<p class="btitle">{b.title}</p>{/if}
			<div class="roof" aria-hidden="true"></div>
			<div class={['facade', b.below.length && 'deep']}>
				{#each b.above as f (f.floor)}
					<div class="floor">
						<span class="fno" aria-hidden="true">{b.noFloors ? '' : f.floor}</span>
						<div class={['wins', 'up', f.units.length > 4 && 'many']} style:--n={f.units.length} style:--least={least(f.units)}>{#each f.units as u (u.id)}{@render win(u)}{/each}</div>
					</div>
				{/each}
				<div class="door" aria-hidden="true"></div>
			</div>
			{#if b.below.length}
				<div class="ground" aria-hidden="true"></div>
				<div class="under" role="group" aria-label={t.look.under}>
					{#each b.below as f (`${f.floor}|${f.kind}`)}
						<div class={['level', f.kind]}>
							<p class="lname">{f.kind ? t.look.below[f.kind as 'garage'] : t.look.floorName(f.floor)}</p>
							<div class="wins" style:--n={f.units.length} style:--least={least(f.units)}>{#each f.units as u (u.id)}{@render win(u)}{/each}</div>
						</div>
					{/each}
				</div>
			{/if}
		</div>
	{/each}
</div>

{#snippet win(u: Unit)}
	{#if plain}<span class="win paid"><span class="no">{u.number}</span></span>{:else}<button
			class={['win', unknown?.has(u.id) ? 'unknown' : statusOf(u.id), filter !== 'all' && filter !== statusOf(u.id) && 'dim', selected === u.id && 'sel']}
			disabled={!onselect}
			aria-label="{unitName(u)}{unknown?.has(u.id) ? '' : `: ${STATUS_TEXT[statusOf(u.id)]}`}{marked?.has(u.id) ? ', годишната вноска не е внесена' : ''}"
			aria-pressed={selected === u.id}
			onclick={() => onselect?.(u.id)}
		>
			<span class="no">{u.number}</span>{#if !unknown?.has(u.id)}<span class="sg" aria-hidden="true">{STATUS_SIGN[statusOf(u.id)]}</span>{/if}{#if marked?.has(u.id)}<span class="dot" aria-hidden="true"></span>{/if}
		</button>{/if}
{/snippet}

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
		--soil: color-mix(in srgb, var(--tone) 24%, #dfe3e4);
		--soil-line: color-mix(in srgb, var(--primary) 55%, #6d777b);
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
	/* Под сградата има още: стените стъпват направо на земята. */
	.facade.deep {
		border-bottom: 0;
		border-radius: 0;
	}
	.floor {
		display: grid;
		grid-template-columns: 18px 1fr;
		align-items: center;
		gap: 8px;
		margin: 0 -14px 8px;
		padding: 0 14px 8px;
		/* Плочата между етажите: на телефон един етаж може да е на два реда. */
		border-bottom: 2px solid color-mix(in srgb, var(--tone) 40%, transparent);
	}
	/* Над вратата няма плоча: входът е част от първия етаж. */
	.floor:has(+ .door) {
		border-bottom: 0;
		padding-bottom: 0;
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
	/* Етаж на няколко реда се пълни отдолу нагоре, като сградата: обръща се решетката, а после и всеки прозорец обратно. */
	.wins.up,
	.wins.up > :global(*) {
		transform: scaleY(-1);
	}
	/* Земята е по-широка от сградата, а под нея стените продължават. */
	.ground {
		height: 7px;
		margin: 0 -12px;
		border-radius: 4px;
		background: var(--soil-line);
	}
	.under {
		display: grid;
		gap: 12px;
		margin: 0 10px;
		padding: 12px 14px 14px;
		border: 3px solid var(--soil-line);
		border-top: 0;
		border-radius: 0 0 14px 14px;
		background: var(--soil);
	}
	.lname {
		margin: 0 0 6px;
		font-size: 0.8125rem;
		font-weight: 600;
	}
	/* Гаражът е врата на ролетка, паркомястото — очертано с пунктир, мазето — малка врата. */
	.under .win {
		height: 42px;
	}
	.garage .win {
		border-radius: 9px 9px 3px 3px;
	}
	.garage .win::before {
		content: '';
		position: absolute;
		inset: 5px 6px auto;
		height: 7px;
		border: solid currentColor;
		border-width: 1px 0;
		opacity: 0.35;
	}
	.garage .win .no,
	.garage .win .sg {
		margin-top: 9px;
	}
	.parking .win {
		border-style: dashed;
		border-radius: 4px;
	}
	.storage .win {
		border-radius: 4px;
	}
	.win {
		height: 46px;
		border-radius: 11px;
		border: 2px solid transparent;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 2px;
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
			margin: 0 -10px 7px;
			padding: 0 10px 7px;
		}
		.wins {
			grid-template-columns: repeat(auto-fit, minmax(clamp(var(--least, 48px), calc((100% - (var(--n) - 1) * 5px) / var(--n) - 0.1px), 48px), 1fr));
			gap: 5px;
		}
		.win {
			padding: 0 5px;
		}
		/* Пет, шест и седем на етаж се събират на един ред: знакът слиза под номера. */
		.many {
			--least: 32px !important;
		}
		.many .win {
			flex-direction: column;
			justify-content: center;
			gap: 0;
			padding: 0;
			line-height: 1.15;
		}
		.many .dot {
			top: -4px;
			right: -3px;
		}
		/* В rem, за да се събира и едрият шрифт. */
		.under .wins {
			grid-template-columns: repeat(auto-fit, minmax(3rem, 1fr));
		}
		.under .win {
			padding: 0 4px;
		}
		.under .win .no {
			font-size: 0.875rem;
		}
		.under {
			margin: 0 6px;
			padding: 10px 10px 12px;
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
