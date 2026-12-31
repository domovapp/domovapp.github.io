import type { Cents } from './money.ts';
import type { CategoryRule, FundRule, Past, SharesRule, UnitState } from './timeline.ts';

/** Месец във вида "2026-12". */
export type Month = string;

export type UnitKind =
	| 'apartment'
	| 'shop'
	| 'office'
	| 'studio'
	| 'garage'
	| 'parking'
	| 'storage'
	| 'other';

export type Occupancy = 'occupied' | 'empty' | 'unknown';

export interface Building {
	id: string;
	name: string;
}

export interface Entrance {
	id: string;
	buildingId: string;
	name: string;
}

/** Самостоятелен обект: апартамент, магазин, гараж… */
export interface Unit {
	id: string;
	entranceId: string;
	/** Както го пишат хората: "7", "7А", "Г3". */
	number: string;
	kind: UnitKind;
	floor: number;
	areaM2?: number;
	/** Идеални части в проценти: 4.51 значи 4,51 %. */
	idealPart?: number;
	/** Всички, които живеят в имота. */
	residents: number;
	/** От тях деца под 6 г. — не се броят (ЗУЕС чл. 51). */
	kidsUnder6: number;
	/** Животни, които се извеждат навън — броят се като обитатели. */
	pets: number;
	occupancy: Occupancy;
	/** Участва ли в общите разходи и във фонд „Ремонт“. */
	participates: boolean;
	/** Освободен от всички вноски (RG-06). Кой поема дела му — Settings.shares (RG-45). */
	exempt?: { reason: string };
	/** Категории, от които имотът е изключен. */
	excludedFrom?: string[];
	/**
	 * Имотите с еднакъв owner са на един собственик (RG-33): апартамент, гараж, мазе…
	 * Имат обща сметка, но дяловете се виждат за всеки имот. Не съдържа име.
	 */
	owner?: string;
	/** Пренесено при старта: + платено напред, − дълг. */
	opening: Cents;
	/** Какво е важало преди всяка промяна „от месец“ (RG-39). */
	past?: Array<Past<UnitState>>;
	/** Контакт по желание. Пази се отделно от историята (RG-41) — виж store/people.ts. */
	contact?: { name?: string; phone?: string; email?: string };
}

export type Method = 'equal' | 'perResident' | 'idealParts' | 'none';

export interface Category {
	id: string;
	name: string;
	method: Method;
	/** Само за тези видове имоти (напр. ток гаражи → само гаражи). */
	onlyKinds?: UnitKind[];
	/** Само за тези имоти. */
	onlyUnits?: string[];
	/** Етажи, които не плащат тази категория, напр. [1] за тока на асансьора (RG-34). */
	exceptFloors?: number[];
	/** Животните не се броят (чл. 51, ал. 7 ги брои само за ток, вода, отопление, чистене и асансьор). */
	noPets?: true;
	/** Решение на общото събрание, когато правилото се различава от закона. */
	decision?: string;
	/** Ред в официалния месечен отчет (RG-50). Без избор — по името. */
	group?: ReportGroup;
	/** Правилото преди всяка промяна „от месец“ (RG-39). */
	past?: Array<Past<CategoryRule>>;
}

/** Редовете за разходи в образеца по чл. 23, ал. 1, т. 3а от ЗУЕС: раздел.точка. */
export type ReportGroup = '1.1' | '1.2' | '1.3' | '1.4' | '1.5' | '2.1' | '2.2' | '2.3' | '2.4' | '2.5' | '2.6' | '2.7' | '3.1' | '3.2' | '3.3' | '3.4' | '3.5' | '3.6' | '4.1' | '4.2' | '4.3' | '4.4' | '5';

export type Scope =
	| { level: 'all' }
	| { level: 'building'; id: string }
	| { level: 'entrance'; id: string };

/**
 * Кой е платил сметката (RG-12, RG-21).
 * holder: при кого са били парите; без него — при първия държател.
 * refundTo: съсед, платил със свои пари; касата му ги връща срещу касова бележка.
 * 'unit' (в полза на сметката на съседа) остава само за записи от v0.2.
 */
export type PaidFrom =
	| { from: 'cash'; holder?: string; refundTo?: string }
	| { from: 'fund'; holder?: string }
	| { from: 'unit'; unitId: string };

/** Сметка на входа. Записва се към месеца, в който е излязла (RG-02). */
export interface Expense {
	id: string;
	month: Month;
	categoryId: string;
	amount: Cents;
	scope: Scope;
	/** Само за сведение: „15.11–14.12“. */
	period?: string;
	note?: string;
	/** № на касовата бележка или фактурата. */
	doc?: string;
	/** Кога е платена (RG-40). Без дата — в месеца, за който е. */
	paidOn?: string;
	/** Още не е платена: дели се по имотите, но парите са в касата (RG-40). */
	unpaid?: boolean;
	paid: PaidFrom;
	/** Движението от банката, с което е платена (RG-69). */
	bank?: string;
	/** Решението, по което е похарчено (RG-76). */
	decision?: string;
	/** Част от една сметка за няколко месеца (RG-169): всеки месец има свой запис с равна част от сумата. */
	span?: Span;
}

export interface Span {
	/** Общото на частите. */
	id: string;
	from: Month;
	to: Month;
	/** Цялата сметка. */
	total: Cents;
}

export interface Payment {
	id: string;
	unitId: string;
	/** "2026-12-05" */
	date: string;
	amount: Cents;
	method: 'cash' | 'bank';
	note?: string;
	/** Пореден номер на разписка (RG-13). Плащане за няколко имота дели един номер (RG-22). */
	receipt: number;
	/** Кой е прибрал парите (RG-20). Без него — първият държател. */
	holder?: string;
	/** Плащане само за фонд „Ремонт“, когато той се събира отделно (RG-35). */
	forFund?: boolean;
	/** За коя година е годишната вноска, ако не е тази на датата (RG-42). */
	forYear?: number;
	/** Движението от банката, от което е записано (RG-69). */
	bank?: string;
	reversed?: { reason: string; at: string };
}

export type IncomeKind = 'rent' | 'ads' | 'grant' | 'loan' | 'energy' | 'donation' | 'other';

/** Приход, който не е вноска на имот: наем, реклама, дарение (RG-51). Не влиза в лична сметка. */
export interface Income {
	id: string;
	date: string;
	kind: IncomeKind;
	amount: Cents;
	/** Отива във фонд „Ремонт“, а не в общите пари. */
	toFund?: boolean;
	holder?: string;
	doc?: string;
	note?: string;
	bank?: string;
}

/** Чия е банковата сметка. Етажна собственост без сдружение не е юридическо лице и не всяка банка ѝ открива. */
export type AccountOwner = 'condo' | 'association' | 'person' | 'firm';

export interface BankAccount {
	iban: string;
	/** Титулярът, както е в банката — отива в QR кода. */
	title: string;
	owner: AccountOwner;
}

/** Къде са парите на входа: у домоуправителя, у касиера (RG-20) или в банкова сметка (RG-67). */
export interface Holder {
	id: string;
	name: string;
	bank?: BankAccount;
}

/** Предаване на пари между държатели, напр. от касиера на домоуправителя (RG-20). */
export interface Transfer {
	id: string;
	date: string;
	from: string;
	to: string;
	amount: Cents;
	note?: string;
	bank?: string;
}

/**
 * Движение по банковата сметка от извлечение (RG-69). Само по себе си не променя нищо: става плащане,
 * приход, сметка или прехвърляне, когато запис сочи към него с bank. Докато няма такъв — чака.
 */
export interface Movement {
	/** Отпечатък на движението: второ внасяне на същото извлечение го познава. */
	id: string;
	/** Банковата сметка (Holder с bank). */
	holder: string;
	date: string;
	/** + влезли, − излезли. */
	amount: Cents;
	/** Отпечатък на чуждата сметка — познава кой е платил и преди, без да пази номера ѝ. */
	payer?: string;
	/** Основанието и името са лични данни: стоят извън историята, при контактите (RG-41). */
	text?: string;
	name?: string;
	/** Не е за входа: грешен превод и подобни. Защо. */
	ignored?: string;
}

/**
 * Смяна на собственика (RG-24). При mode 'reset' сметката на имота се нулира,
 * а balance остава като сметка на бившия собственик.
 */
export interface OwnerChange {
	id: string;
	unitId: string;
	date: string;
	mode: 'keep' | 'reset';
	/** Сметката на имота към момента на смяната: + надплатено, − дълг. */
	balance: Cents;
	/** Частта от balance, която е за отделно събиран фонд „Ремонт“. */
	fundPart?: Cents;
	/** Как да се казва бившият собственик в списъците (по желание). */
	formerName?: string;
	note?: string;
	/** Сметката на бившия собственик е уредена: той е платил или му е върнато. */
	settled?: { date: string; holder?: string };
}

/** Годишна вноска — очаквана сума, по която се следи кой е внесъл (RG-23). */
export interface AnnualSettings {
	occupied: Cents;
	empty: Cents;
	/** До края на кой месец (1–12). По подразбиране 6 — до 30 юни. */
	dueMonth: number;
	/** Само тези видове имоти я дължат. Празно — всички. */
	onlyKinds?: UnitKind[];
}

export type FundMethod = 'off' | 'fixed' | 'idealParts' | 'legalMin';

export interface FundSettings {
	method: FundMethod;
	/** fixed: сума на имот на месец; idealParts: обща сума на месец. */
	amount: Cents;
	/** idealParts: никой имот не плаща под 1% от минималната заплата (чл. 50, ал. 2, т. 1). */
	floor?: true;
	/**
	 * Как се събира (RG-35). included: влиза в това, което имотът и без това внася;
	 * separate: плаща се отделно и има своя сметка. Без стойност — included.
	 */
	collect?: 'included' | 'separate';
	/** Събрано във фонда преди първия месец. Част е от началната каса. */
	opening?: Cents;
	/** Само тези видове имоти плащат фонда. Празно — всички. */
	onlyKinds?: UnitKind[];
	/** Начинът и сумата преди всяка промяна „от месец“ (RG-39). */
	past?: Array<Past<FundRule>>;
}

/** Кой поема дела на имот, който не плаща: останалите имоти или общите пари в касата. */
export type ShareTo = 'others' | 'cash';

export interface SharesSettings {
	/** Делът на освободените имоти. */
	exempt: ShareTo;
	/** Делът на имот, който не плаща само дадена категория (етаж без асансьор, изключен имот). */
	excluded: ShareTo;
	/** Какво е важало преди всяка промяна „от месец“ (RG-39). */
	past?: Array<Past<SharesRule>>;
}

/** Цветът на сградата (RG-64). Списъкът за избор е в ui/theme.ts. */
export type Theme = 'aqua' | 'blue' | 'orange' | 'clay' | 'green' | 'pink';

export interface Settings {
	name: string;
	address?: string;
	/** Без избор — „Аква“. */
	theme?: Theme;
	/** Първият месец, воден в Domovapp. */
	startMonth: Month;
	/** Пари в касата към началото. */
	openingCash: Cents;
	fund: FundSettings;
	/** Минимална работна заплата по години, в центове. */
	minWage: Record<string, Cents>;
	/** Кой държи парите. Празно — само „Домоуправител“. */
	holders?: Holder[];
	/** У кого е началната наличност. Без него — първият държател. */
	openingHolder?: string;
	/** Годишна вноска. Без нея — не се следи. */
	annual?: AnnualSettings;
	/** При продажба: сметката остава към имота или се нулира (RG-24). */
	onSale?: 'keep' | 'reset';
	/** Кой поема дела на тези, които не плащат (RG-45). Без стойност — останалите. */
	shares?: SharesSettings;
	/** Съседите виждат кои имоти дължат, само по номер (RG-79). Домоуправителят го решава при създаването (RG-131). */
	showDebts?: boolean;
	/**
	 * Телефон, на който съседите да се обадят (RG-128). Лично данно: в историята не влиза, стои при контактите (people.ts).
	 */
	callPhone?: string;
	/** Кой вдига и на кого се плаща в брой. Също лично данно. */
	callName?: string;
	/** Важни телефони за съседите (RG-134): асансьор, ВиК, ток. Може да са на хора, затова и те стоят извън историята. */
	phones?: UsefulPhone[];
	/** Кои видове нови документи съседите виждат по начало (RG-133). Без избор — SHARED_DOCS. */
	docKinds?: DocKind[];
	/** Групата на входа, напр. във Facebook: само връзка, за да се отвори и постави готов текст. */
	group?: string;
	/** Модул „Плащания по банка“ (RG-67). Без него от модула не се вижда нищо. */
	pay?: PaySettings;
}

export interface UsefulPhone {
	name: string;
	phone: string;
	/** „денонощно“, „абонатен № 123“. */
	note?: string;
}

export interface PaySettings {
	on: boolean;
	/** Начало на кодовете за плащане. Дава се веднъж. */
	prefix: string;
	/** Точните съвпадения (код и сума) влизат сами; иначе всичко чака домоуправителя. */
	auto: boolean;
	/** Посочените колони, запомнени по заглавния ред на извлечението. */
	columns?: Record<string, string[]>;
}

/** Вместо имот в Charge.unitId: частта от разхода, която остава за касата (RG-45). */
export const CASH_SHARE = '';

/** Дял на един имот: от разход или вноска за фонда. */
export interface Charge {
	/** Имотът или CASH_SHARE. */
	unitId: string;
	month: Month;
	source: 'expense' | 'fund';
	expenseId?: string;
	categoryId?: string;
	amount: Cents;
	/** „Как е изчислено“: тегло на имота, сбор на теглата, разпределена сума. */
	weight: number;
	totalWeight: number;
	base: Cents;
	/** Делът е вдигнат до законовия минимум за фонда. */
	floor?: true;
}

/** Обява до всички съседи (RG-73). */
export interface Post {
	id: string;
	date: string;
	title: string;
	text?: string;
	/** След тази дата вече не е важна. */
	until?: string;
	/** Авария: стои най-отгоре при съседите до края на срока (RG-86). */
	urgent?: boolean;
	/** Кога е самото събитие, за да се сложи в календара (RG-137): ден и по желание час. */
	when?: string;
	at?: string;
}

/** Файл към запис: отпечатък на съдържанието, вид и големина. Самият файл стои отделно (RG-82). */
export interface FileRef {
	id: string;
	ext: string;
	size: number;
}

export type DocKind = 'protocol' | 'contract' | 'invoice' | 'rules' | 'passport' | 'insurance' | 'letter' | 'other';

/** Документ на сградата (RG-83): протокол, договор, фактура, правилник. */
export interface Doc {
	id: string;
	date: string;
	kind: DocKind;
	title: string;
	note?: string;
	files: FileRef[];
	/** До кога важи договор или застраховка. */
	until?: string;
	/** Решението и сметката, към които е. */
	ruling?: string;
	expense?: string;
	/** Вижда се от съседите с профил. */
	shared?: boolean;
}

export type IssueState = 'new' | 'work' | 'done';

/** Сигнал за повреда (RG-84). */
export interface Issue {
	id: string;
	date: string;
	title: string;
	/** Писано от съсед, затова стои извън историята, при личните данни (RG-41). */
	text?: string;
	/** Имотът, от който е подаден. */
	unitId?: string;
	/** Профилът на съседа в Domovapp Server — за да му се отговори. */
	from?: string;
	files: FileRef[];
	state: IssueState;
	/** Какво е станало: всяка промяна с дата и отговор. */
	steps: Array<{ date: string; state: IssueState; text?: string }>;
	/** Вижда се от всички съседи, а не само от подалия го. */
	shared?: boolean;
}

export type Choice = 'yes' | 'no' | 'abstain';

/** Допитване (RG-74): един въпрос, един глас на имот. Не е решение на общото събрание. */
export interface Poll {
	id: string;
	date: string;
	/** Последният ден за гласуване. */
	until: string;
	title: string;
	text?: string;
	/** Колко ще струва, ако е за разход. */
	amount?: Cents;
	/** Кои видове имоти гласуват. Празно — апартаменти, магазини, офиси и ателиета. */
	onlyKinds?: UnitKind[];
	/** Спряно преди срока, със защо. */
	stopped?: { at: string; reason: string };
}

export interface Vote {
	/** „допитване|имот“ — имотът има един глас и може да го смени до края. */
	id: string;
	pollId: string;
	unitId: string;
	choice: Choice;
	date: string;
	/** Записан от домоуправителя по думите или бележката на съседа. */
	paper?: boolean;
}

export type DecisionKind = 'assembly' | 'manager' | 'poll';

/** Регистър на решенията (RG-76). */
export interface Ruling {
	id: string;
	no: number;
	date: string;
	kind: DecisionKind;
	title: string;
	text?: string;
	/** Допитването, от което идва. */
	pollId?: string;
	/** Общото събрание, на което е прието (RG-97). */
	assemblyId?: string;
}

/** Какъв е въпросът: от това зависи колко гласа трябват (RG-94). */
export type ItemKind = 'usual' | 'manager' | 'split' | 'renovation' | 'devices' | 'useful' | 'forgive' | 'evict' | 'build' | 'parts' | 'talk';

/** Точка от дневния ред на общо събрание. */
export interface AgendaItem {
	id: string;
	kind: ItemKind;
	title: string;
	/** Проект за решение: задължителен при неприсъствено гласуване. */
	draft?: string;
	/** При изваждане на собственик: неговият имот не гласува. */
	unitId?: string;
	/** Гласовете на представените имоти. */
	votes?: Record<string, Choice>;
	/** Гласове с декларация до 7 дни след събранието (чл. 17а). */
	late?: Record<string, Choice>;
	/** Решението, както е прочетено и гласувано. */
	decision?: string;
	/** Изказвания и предложения. Често са с имена, затова стоят извън историята (RG-41). */
	said?: string;
}

/** Кой е на събранието от името на един имот (RG-92). */
export interface Attend {
	unitId: string;
	how: 'self' | 'online' | 'proxy';
	/** Пълномощникът е собственикът на този имот. */
	byUnit?: string;
	/** Пълномощникът е друг човек. Името стои извън историята (RG-41). */
	name?: string;
}

/** Идеалните части, с които се смята на събранието: цели числа, за да няма закръгляне. */
export interface Shares {
	/** ideal: въведените; area: по площ (чл. 17, ал. 4 и 5); scaled: въведените, приравнени към 100 %. */
	how: 'ideal' | 'area' | 'scaled';
	parts: Record<string, number>;
	total: number;
}

export interface Assembly {
	id: string;
	/** Кога е направена поканата. */
	date: string;
	/** Денят, часът и мястото на събранието. */
	on: string;
	at: string;
	place: string;
	/** Неотложен случай: поканата е поне 24 часа по-рано. */
	urgent?: boolean;
	/** Кой го свиква (чл. 12). */
	by: 'manager' | 'control' | 'owners' | 'owner';
	/** Имейлът на домоуправителя в поканата. Стои извън историята (RG-41). */
	email?: string;
	/** Кога поканата е сложена на входа. */
	posted?: { date: string; at: string };
	items: AgendaItem[];
	/** Кога е започнало: в обявения час, след един час или на следващия работен ден (чл. 15). */
	start?: 'first' | 'hour' | 'next';
	present?: Attend[];
	/** Решено е и неприсъствено гласуване (чл. 17а). */
	remote?: boolean;
	/** Председател и протоколчик. Имената стоят извън историята (RG-41). */
	chair?: string;
	clerk?: string;
	/** Протоколът е готов: идеалните части се замразяват (RG-96). */
	closed?: { date: string; shares: Shares };
	/** Кога съобщението за протокола е сложено на входа (чл. 16, ал. 7). */
	told?: { date: string; at: string };
	cancelled?: { at: string; reason: string };
}

/** Предаване на управлението (RG-99): какво е предадено на следващия домоуправител. */
export interface Handover {
	id: string;
	date: string;
	/** Имената на двамата и бележката стоят извън историята (RG-41). */
	from?: string;
	to?: string;
	note?: string;
	/** Парите при всеки, който ги държи: по книга и преброени. */
	money: Array<{ holder: string; name: string; book: Cents; counted: Cents }>;
	/** Какво друго се предава: документи, ключове, печат. */
	items: string[];
	/** Кога новият е приел — записва го само Domovapp Server. */
	accepted?: string;
}

export interface Closure {
	month: Month;
	at: string;
	/** Дяловете, замразени при приключването (RG-15). */
	charges: Charge[];
}

/** Цялата домова книга на една етажна собственост. */
export interface Book {
	settings: Settings;
	buildings: Building[];
	entrances: Entrance[];
	units: Unit[];
	categories: Category[];
	expenses: Expense[];
	payments: Payment[];
	transfers: Transfer[];
	incomes: Income[];
	ownerChanges: OwnerChange[];
	closures: Closure[];
	movements: Movement[];
	posts: Post[];
	polls: Poll[];
	votes: Vote[];
	rulings: Ruling[];
	docs: Doc[];
	issues: Issue[];
	assemblies: Assembly[];
	handovers: Handover[];
	/** Кодът за плащане на всеки имот (RG-68). Не се записва: идва от историята. */
	payCodes: Record<string, string>;
}
