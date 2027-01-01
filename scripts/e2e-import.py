#!/usr/bin/env python3
"""Проверка и поправки преди внасяне в нова и в създадена сграда (v0.15.0), поправки на внесеното и вратата за съседа (v0.13.0).

    npm run build && node node_modules/vite/bin/vite.js preview --port 4173 --strictPort &
    python3 scripts/e2e-import.py [chromium|webkit] [папка за снимки]

Данните са измислени: попълненият пример на Domovapp.
"""
import re
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

from screens import CHECK, bring, catch

ROOT = Path(__file__).resolve().parent.parent
ENGINE = sys.argv[1] if len(sys.argv) > 1 else 'chromium'
SHOTS = Path(sys.argv[2]) if len(sys.argv) > 2 else None
URL = 'http://localhost:4173'
EXAMPLE = ROOT / 'static/shablon/domovapp-primer-popalnen.xlsx'
failed = []


def ok(name, cond, info=''):
    print(('✓ ' if cond else '✗ ') + name, '' if cond else info)
    if not cond:
        failed.append(name)


with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']) if ENGINE == 'chromium' else p.webkit.launch()
    phone = {'viewport': {'width': 390, 'height': 844}, 'has_touch': True, 'is_mobile': True}
    ctx = lambda **k: b.new_context(**{'viewport': {'width': 1280, 'height': 900}, 'locale': 'bg-BG', 'timezone_id': 'Europe/Sofia', 'service_workers': 'block', **k})
    g = ctx().new_page()
    errors = []
    catch(g, errors)

    def shot(page, name):
        if SHOTS:
            SHOTS.mkdir(parents=True, exist_ok=True)
            page.screenshot(path=SHOTS / f'v-{name}.png', full_page=True)

    # ── Сграда на ръка: етажи с различен брой имоти ──
    g.goto(f'{URL}/new')
    g.wait_for_load_state('networkidle')
    g.get_by_label('Име (как я наричате)').fill('Моята сграда')
    g.get_by_label('До номер').fill('12')
    g.get_by_label('Етажи', exact=True).fill('3')
    g.get_by_label('Синьо').check(force=True)
    g.get_by_role('button', name='Създай').click()
    g.wait_for_url('**/app/units')
    g.goto(f'{URL}/app')
    g.wait_for_load_state('networkidle')
    text = g.inner_text('body')
    ok('празна сграда не твърди, че всички са платили', 'Още няма сметки' in text and 'Платили' not in text, text[:300])
    shot(g, 'prazna')

    # ── Нова сграда от файл: проверка, поправки, изграждане ──
    book = '''() => new Promise(r => { const q = indexedDB.open('domovapp'); q.onsuccess = () => { const g = q.result.transaction('books').objectStore('books').getAll(); g.onsuccess = () => { q.result.close(); r(g.result.map(b => ({ id: b.id, name: b.name, now: b.id === localStorage.getItem('domovapp.current'), ops: b.entries.map(e => e.op), people: b.people ?? {} }))); }; }; })'''
    recs = lambda b, c: [o['r'] for o in b['ops'] if o['t'] == 'put' and o.get('c') == c]
    current = lambda page: next(b for b in page.evaluate(book) if b['now'])

    def wrong(page):
        """Стърчащи и срязани неща на екрана."""
        return page.evaluate(CHECK)

    def fresh(page, where=''):
        page.goto(f'{URL}/import/excel{where}')
        page.wait_for_load_state('networkidle')
        page.locator('input[type=file]').first.set_input_files(str(EXAMPLE))
        page.get_by_role('heading', name='Проверете данните').wait_for()

    n = ctx().new_page()
    catch(n, errors)
    n.on('dialog', lambda d: d.accept())
    fresh(n)
    ok('чистият пример няма бележки, а нищо не е записано', n.get_by_text('Не виждам грешки и съмнителни редове').is_visible() and not n.evaluate(book))
    ok('първата сграда не пита къде да влязат данните', n.get_by_text('Къде да влязат данните?').count() == 0)
    sums = lambda page: dict(zip(page.locator('.review dl dt').all_inner_texts(), page.locator('.review dl dd').all_inner_texts()))
    before = sums(n)
    ok('сборовете са от файла', before.get('Имоти') == '14' and before.get('Сметки (16)') == '347,37\xa0€' and before.get('Плащания (11)') == '467,00\xa0€' and before.get('Каса сега') == '337,63\xa0€', before)
    ok('екранът за проверка стои добре', not wrong(n), wrong(n))
    shot(n, 'proverka')

    n.get_by_label('Етаж, Ап. 1, вх. А').fill('3')
    n.get_by_label('Име, Ап. 1, вх. А').fill('Поправен Измислен')
    n.get_by_label('Име, Ап. 1, вх. А').press('Tab')
    ok('поправеното помни какво е пишело', n.get_by_text('беше Иван Примеров').is_visible() and n.get_by_text('беше 1', exact=True).is_visible())
    ok('фасадата се преподрежда веднага', n.locator('.block').first.locator('.floor').nth(0).locator('.win').count() == 3)
    # Етажите на цял вход наведнъж, още в първата стъпка (RG-132)
    n.get_by_role('button', name='Етажи: Вход А').or_(n.get_by_role('button', name=re.compile('^Етажи: '))).first.click()
    per = n.locator('.plan input')
    was = [int(x.input_value()) for x in per.all()]
    n.locator('.plan').get_by_role('button', name='+ Етаж').click()
    n.locator('.plan input').nth(0).fill('1')
    n.locator('.plan input').nth(1).fill(str(was[0] - 1))
    n.locator('.plan').get_by_role('button', name='Подреди').click()
    ok('етажите се подреждат наведнъж', n.locator('.block').first.locator('.floor').nth(0).locator('.win').count() == 1 and n.locator('.plan').count() == 0)
    n.get_by_role('button', name='Върни последното').click()
    ok('подреждането се връща', n.locator('.block').first.locator('.floor').nth(0).locator('.win').count() == 3)
    n.get_by_role('tab', name='Сметки').click()
    money = n.get_by_label('Сума (€), Ток асансьор').first
    money.fill('9.61')
    money.press('Tab')
    ok('поправена сума сменя сбора и касата', sums(n).get('Сметки (16)') == '347,38\xa0€' and sums(n).get('Каса сега') == '337,62\xa0€', sums(n))
    n.get_by_role('button', name='Махни: Ток общи части').first.click()
    ok('махнатият ред излиза от сборовете и може да се върне', sums(n).get('Сметки (15)') == '340,53\xa0€' and n.get_by_role('button', name='Махнати 1').is_visible() and n.get_by_role('button', name='Върни го').is_visible(), sums(n))
    n.get_by_role('button', name='+ Сметка').click()
    n.get_by_role('button', name='Остава 1 грешка').wait_for()
    ok('нов ред без сума не пуска нататък', n.get_by_role('button', name='Продължи', exact=True).is_disabled() and n.get_by_text('Липсва „Сума (€)“.').count() > 0)
    n.locator('.r.bad').get_by_label('Сума (€)').fill('12')
    n.locator('.r.bad').get_by_label('Бележка').fill('добавена при проверката')
    n.get_by_role('tab', name='Сметки').click()
    ok('с попълнена сума грешката изчезва', sums(n).get('Сметки (16)') == '352,53\xa0€' and n.get_by_role('button', name='Продължи', exact=True).is_enabled(), sums(n))
    n.get_by_role('button', name='Сравни с моята таблица').click()
    n.get_by_label('Каса сега по моята таблица').fill('332,47')
    n.get_by_label('Каса сега по моята таблица').press('Tab')
    n.get_by_label('Имоти по моята таблица').fill('15')
    n.get_by_label('Имоти по моята таблица').press('Tab')
    ok('сравнява с моята таблица', n.get_by_text('✓ същото').count() == 1 and n.get_by_text('разлика -1').count() == 1, n.locator('.review dl').inner_text())
    shot(n, 'smetki-proverka')

    n.get_by_role('tab', name='Имоти').click()
    n.get_by_text('Махни излишното наведнъж').click()
    n.get_by_role('button', name='Телефони и имейли').click()
    ok('телефоните се махат с едно натискане', n.get_by_role('button', name='Телефони и имейли').count() == 0)
    n.get_by_role('button', name='Върни последното').click()
    ok('и се връщат с едно', n.get_by_role('button', name='Телефони и имейли').count() == 1)
    n.get_by_role('button', name='Махни: Ап. 6, вх. Б').click()
    ok('имот си отива с хората и сметката си', sums(n).get('Имоти') == '13', sums(n))
    n.get_by_role('button', name='Върни последното').click()
    n.get_by_role('button', name='Телефони и имейли').click()
    n.get_by_label('Имотите са проверени').check()
    n.reload()
    n.get_by_text('Продължавате оттам').wait_for()
    ok('презареждане не губи поправките', n.get_by_label('Етаж, Ап. 1, вх. А').input_value() == '3' and sums(n).get('Сметки (16)') == '352,53\xa0€' and n.get_by_label('Имотите са проверени').is_checked(), sums(n))

    n.get_by_role('button', name='Продължи', exact=True).click()
    n.get_by_role('heading', name='Постройте сградата').wait_for()
    ok('настройките са попълнени от файла', n.get_by_label('Име (както я наричате)').input_value() == 'бл. 7 (пример)' and n.get_by_label('Пари в касата към началото').input_value() == '214,60' and n.get_by_role('radio', name='Фиксирана сума').is_checked())
    n.get_by_label('Име (както я наричате)').fill('Проверен блок')
    n.get_by_text('Глина').click()
    ok('цветът се вижда веднага', n.evaluate('document.documentElement.dataset.theme') == 'clay')
    n.get_by_label('Сграда', exact=True).first.fill('Моят блок')
    n.get_by_label('Сграда', exact=True).first.press('Tab')
    ok('новото име на блока стига до всички входове', [x.input_value() for x in n.get_by_label('Сграда', exact=True).all()] == ['Моят блок', 'Моят блок'])
    lift = n.locator('.cats li').filter(has=n.locator('input[value="Ток асансьор"]')).first if n.locator('.cats input[value="Ток асансьор"]').count() else n.locator('.cats li').first
    lift.get_by_role('button', name='Само избрани имоти').click()
    lift.get_by_label('Ап. 1, вх. А', exact=True).check()
    lift.get_by_label('Ап. 4, вх. Б', exact=True).check()
    ok('кой плаща сметката, се избира преди създаването (RG-132)', lift.get_by_text('Плащат само:').count() == 1 and n.locator('.review .notice.err').count() == 0, lift.inner_text()[:300])
    ok('екранът за сградата стои добре', not wrong(n), wrong(n))
    shot(n, 'postroyte')
    lift.get_by_role('button', name='Готово').click()
    lift.get_by_role('button', name='Нека плащат всички').click()
    ok('и се връща с едно натискане', lift.get_by_text('Плащат само:').count() == 0)
    ok('в Personal няма съседи с профил и не се пита за тях', n.get_by_text('Да виждат ли съседите').count() == 0)
    n.get_by_role('button', name='Към данните').click()
    ok('назад и напред не губят нищо', n.get_by_label('Етаж, Ап. 1, вх. А').input_value() == '3')
    n.get_by_role('button', name='Продължи', exact=True).click()
    ok('нищо не е записано преди „Създай“', not n.evaluate(book))
    n.get_by_role('button', name='Създай сградата (14 имота)').click()
    n.wait_for_url('**/app')
    n.locator('.facade').first.wait_for()
    b1 = current(n)
    first = b1['ops'][0]['settings']
    ok('сградата е построена с поправките', b1['name'] == 'Проверен блок' and first.get('theme') == 'clay' and recs(b1, 'units')[0]['floor'] == 3 and sum(x['amount'] for x in recs(b1, 'expenses')) == 35253 and len(recs(b1, 'payments')) == 11, (b1['name'], first.get('theme')))
    ok('махнатите телефони ги няма, поправеното име го има', '0000 000' not in str(b1['people']) and 'Поправен Измислен' in str(b1['people']))
    ok('след внасянето в браузъра не остава нищо от файла', n.evaluate("Object.keys(sessionStorage).filter(k => k.startsWith('domovapp-vnasyane')).length") == 0)
    n.locator('.facade').first.wait_for()
    shot(n, 'gotova')

    # Същият файл в същата сграда: поправеното не се връща, махнатото пак се предлага
    fresh(n, '?into=1')
    n.get_by_text('реда се различават от това, което вече е в сградата').wait_for()
    ok('второто внасяне казва, че поправеното остава', n.get_by_role('radio', name='В „Проверен блок“').is_checked() and n.get_by_text('реда се различават от това, което вече е в сградата').is_visible())
    n.get_by_role('tab', name='Сметки').click()
    ok('само махнатата сметка е нова', n.get_by_role('button', name='Нови 1').is_visible() and n.get_by_role('button', name='Остават 15').is_visible())
    n.get_by_role('button', name='Нови 1').click()
    n.get_by_role('button', name='Махни: Ток общи части').click()
    n.get_by_role('button', name='Продължи', exact=True).click()
    ok('и без нея няма какво да се внася', n.get_by_text('Всичко от файла вече е в сградата').is_visible() and n.get_by_role('button', name='Внеси в „Проверен блок“').is_disabled())
    n.get_by_role('button', name='Към данните').click()
    n.get_by_role('tab', name='Плащания').click()
    pay = n.locator('.rows .r').first
    pay.get_by_label('Сума (€)').fill('1,00')
    pay.get_by_label('Сума (€)').press('Tab')
    ok('поправено плащане показва старо → ново', n.get_by_text('Ще се промени: сума:').is_visible())
    n.get_by_role('button', name='Продължи', exact=True).click()
    ok('какво ще се промени се вижда преди записа', n.get_by_role('heading', name='Какво ще се промени').is_visible() and '→ 1,00\xa0€' in n.inner_text('.review'))
    shot(n, 'promeni')
    n.get_by_role('button', name='Внеси в „Проверен блок“').click()
    n.wait_for_url('**/app')
    b2 = current(n)
    ok('плащането е сторнирано и записано наново, друго не се е сменило', len(n.evaluate(book)) == 1 and [o['t'] for o in b2['ops'][len(b1['ops']):]] == ['reverse', 'put'], [o['t'] for o in b2['ops'][len(b1['ops']):]])

    # Файл с грешки и излишни редове
    n.goto(f'{URL}/import/ai')
    n.wait_for_load_state('networkidle')
    n.get_by_label('Отговорът на AI като текст').fill('''### Сграда
Поле;Стойност
Име;Файл с грешки
Първи месец;2026-10
Пари в касата в началото;100
### Обекти
Вход;Имот №;Етаж;Живущи
А;1;1;2
А;2;1;1
А;Общо;;3
### Начални салда
Имот №;Дължи (€)
1;5
99;7
### Категории
Категория;Как се дели
Ток;По равно на имот
### Разходи
Месец;Категория;Сума (€)
2026-10;Ток;10
2026-10;Чистене;20
2026-11;Ток;12
### Плащания
Дата;Имот №;Сума (€)
05.10.2026;1;30
скоро;2;15
### Край''')
    n.get_by_role('button', name='Провери текста').click()
    n.get_by_text('За поправяне (3)').wait_for()
    ok('ред „Общо“ е съмнителен, грешките водят до реда', n.get_by_text('прилича на ред със сбор').count() > 0 and n.get_by_role('button', name='Остават 3 грешки').is_visible(), n.inner_text('.review')[:900])
    shot(n, 'greshki')
    n.get_by_role('radio', name='Нова етажна собственост').check()
    n.get_by_role('button', name='Махни: Общо').click()
    lost = n.locator('.r', has_text='Няма имот „99“')
    ok('салдо за имот, който го няма, се вижда', lost.count() == 1)
    lost.get_by_role('button', name='Махни', exact=True).click()
    n.locator('.notice.err li', has_text='Чистене').get_by_role('button', name='Покажи реда').click()
    row = n.locator('.r.bad')
    ok('бележката отваря реда', row.is_visible() and n.get_by_role('tab', name='Сметки').get_attribute('aria-selected') == 'true')
    row.get_by_label('Категория').select_option('Ток')
    n.get_by_role('button', name='Остава 1 грешка').click()
    n.locator('.r.bad').get_by_label('Дата').fill('2026-10-06')
    n.get_by_text('Не виждам грешки и съмнителни редове').wait_for()
    bring(n, 2)
    n.wait_for_url('**/app')
    b3 = current(n)
    ok('поправеният файл влиза', b3['name'] == 'Файл с грешки' and len(recs(b3, 'units')) == 2 and len(recs(b3, 'expenses')) == 3 and len(recs(b3, 'payments')) == 2)

    # На телефон
    c = ctx(**phone)
    m = c.new_page()
    catch(m, errors)
    m.on('dialog', lambda d: d.accept())
    fresh(m)
    ok('телефон: екранът за проверка стои добре', not wrong(m), wrong(m))
    m.locator('.sum').nth(2).click()
    row = m.locator('.r.open')
    row.get_by_label('Платил напред').fill('5')
    row.get_by_label('Платил напред').press('Tab')
    ok('телефон: дългът става платено напред без минус', row.get_by_label('Дължи отпреди').input_value() == '' and row.get_by_label('Платил напред').input_value() == '5,00')
    shot(m, 'telefon-proverka')
    ok('телефон: отвореният ред стои добре', not wrong(m), wrong(m))
    m.get_by_role('tab', name='Плащания').click()
    m.locator('.sum').first.click()
    m.locator('.r.open').get_by_role('button', name='Махни', exact=True).click()
    ok('телефон: ред се маха', 'Плащания (10)' in sums(m), sums(m))
    m.get_by_role('button', name='Друг файл').click()
    ok('телефон: „Друг файл“ затваря прегледа', m.get_by_role('heading', name='2. Отворете попълнения файл').is_visible())
    fresh(m)
    m.get_by_role('button', name='Продължи', exact=True).click()
    ok('телефон: изграждането стои добре', not wrong(m), wrong(m))
    shot(m, 'telefon-postroyte')
    m.get_by_role('button', name='Създай сградата (14 имота)').click()
    m.wait_for_url('**/app')
    c.close()
    n.context.close()

    # ── Внасяне в създадена на ръка ──
    g.get_by_role('link', name='Внеси от Excel').click()
    g.wait_for_url('**/import?into=1')
    ok('от сградата не се предлага въвеждане на ръка', g.get_by_text('Въвеждам на ръка').count() == 0)
    g.get_by_role('link', name='Excel шаблон на Domovapp').click()
    g.wait_for_url('**/import/excel?into=1')
    g.wait_for_load_state('networkidle')
    g.locator('input[type=file]').first.set_input_files(str(EXAMPLE))
    g.get_by_text('Къде да влязат данните?').wait_for()
    ok('предлага отворената сграда', g.get_by_role('radio', name='В „Моята сграда“').is_checked())
    ok('няма грешки', g.locator('.notice.err').count() == 0)
    shot(g, 'kude')
    bring(g, into='Моята сграда')
    g.wait_for_url('**/app')
    g.wait_for_load_state('networkidle')
    g.goto(f'{URL}/start?all')
    g.wait_for_load_state('networkidle')
    ok('сградата е една', g.locator('.books li').count() == 1, g.locator('.books').inner_text())

    # ── Поправки на място ──
    g.goto(f'{URL}/app/expenses')
    g.wait_for_load_state('networkidle')
    while not g.get_by_role('button', name='Поправи').count():
        g.get_by_role('button', name='Предишен месец').click()
    first = g.locator('tbody tr', has=g.get_by_role('button', name='Поправи')).first
    first.get_by_role('button', name='Поправи').click()
    form = g.locator('form.fix')
    form.get_by_label('Сума').fill('77,77')
    form.get_by_label('Защо се променя').fill('проба')
    form.get_by_role('button', name='Запази поправката').click()
    g.get_by_text('Поправено:').wait_for()
    ok('сметка се поправя направо в „Сметки“', '77,77' in g.inner_text('tbody'))
    shot(g, 'smetki')
    g.goto(f'{URL}/app/payments')
    g.wait_for_load_state('networkidle')
    g.get_by_role('button', name='Поправи').first.click()
    form = g.locator('form.fix')
    form.get_by_label('Сума').fill('88,88')
    form.get_by_label('Защо се променя').fill('проба')
    form.get_by_role('button', name='Запази поправката').click()
    g.get_by_text('Поправено:').wait_for()
    ok('плащане се поправя направо в „Плащания“', '88,88' in g.inner_text('body'))
    shot(g, 'plashtania')
    g.goto(f'{URL}/app/units')
    g.wait_for_load_state('networkidle')
    g.get_by_label('Етаж 1', exact=True).first.fill('2')
    g.get_by_label('Етаж 1', exact=True).first.press('Tab')
    g.get_by_text('Запазено:').wait_for()
    ok('етажът се сменя в списъка', g.get_by_label('Етаж 1', exact=True).first.input_value() == '2')

    # ── Същият файл пак ──
    g.goto(f'{URL}/import/excel?into=1')
    g.wait_for_load_state('networkidle')
    g.locator('input[type=file]').first.set_input_files(str(EXAMPLE))
    g.get_by_text('Къде да влязат данните?').wait_for()
    g.get_by_role('button', name='Продължи', exact=True).click()
    g.get_by_text('Нови сметки').wait_for()
    news = g.locator('dl.news').inner_text().split('\n')
    ok('второ внасяне не повтаря сметки и плащания', news[news.index('Нови сметки') + 1] == '0' and news[news.index('Нови плащания') + 1] == '0', news)
    shot(g, 'pak')

    # ── Началото на воденето ──
    g.goto(f'{URL}/app/settings')
    g.wait_for_load_state('networkidle')
    start = g.get_by_label('Начало на воденето')
    was = start.input_value()
    start.fill('2030-01')
    g.locator('form', has=start).get_by_role('button', name='Запази').click()
    g.get_by_text('Началото не може да е след тях').wait_for()
    start.fill(f'{int(was[:4]) - 1}-06')
    g.locator('form', has=start).get_by_role('button', name='Запази').click()
    g.get_by_text('Настройките са запазени').wait_for()
    ok('началото се мести назад, но не и след записите', True)

    # ── Съседът ──
    c = ctx(**phone)
    m = c.new_page()
    catch(m, errors)
    m.goto(f'{URL}/start')
    m.wait_for_load_state('networkidle')
    join = m.get_by_role('button', name='Включи се към сграда')
    create = m.get_by_role('button', name='Създай сграда')
    join.wait_for()
    ok('при първо отваряне има два избора', create.is_visible() and m.get_by_role('link', name='Нова етажна собственост').count() == 0)
    shot(m, 'izbor')
    create.click()
    ok('създаването казва, че книгата е само на това устройство', m.get_by_text('съседите не могат да влизат в нея').is_visible() and m.get_by_role('link', name='Нова етажна собственост').is_visible())
    shot(m, 'suzdavam')
    m.get_by_role('button', name='Назад към избора').click()
    join.click()
    shot(m, 'vrata')
    field = m.get_by_label('Адрес на сградата')
    field.fill('моят вход')
    m.get_by_role('button', name='Влез').click()
    ok('неправилен адрес се казва', m.get_by_text('не прилича на адрес').is_visible())
    m.route('https://drug.example.com/**', lambda r: r.fulfill(status=200, body='<h1>Друг сайт</h1>', content_type='text/html'))
    field.fill('drug.example.com')
    m.get_by_role('button', name='Влез').click()
    m.get_by_text('не отговаря Domovapp').wait_for()
    ok('чужд сайт не се отваря сам', m.url.startswith(URL))
    m.route('https://vhod.example.com/**', lambda r: r.fulfill(status=200, body='{"ok":true,"version":"0.13.0"}', content_type='application/json', headers={'Access-Control-Allow-Origin': '*'}) if '/api/health' in r.request.url else r.fulfill(status=200, body='<h1>Сградата</h1>', content_type='text/html'))
    field.fill('https://vhod.example.com/login#k-ABCD')
    m.get_by_role('button', name='Влез').click()
    m.wait_for_url('https://vhod.example.com/**')
    ok('влиза в сградата с кода от бележката', m.url == 'https://vhod.example.com/login#k-ABCD', m.url)
    m.goto(f'{URL}/start')
    m.wait_for_load_state('networkidle')
    ok('сградата се помни, без кода', m.get_by_role('link', name='Отвори').get_attribute('href') == 'https://vhod.example.com')
    shot(m, 'moyata')
    m.get_by_role('button', name='Друга сграда').click()
    ok('„Друга сграда“ връща избора', join.is_visible())
    m.goto(f'{URL}/phone')
    m.wait_for_load_state('networkidle')
    ok('Personal казва, че на телефона е отделна книга', m.get_by_text('отделна, празна книга').is_visible())
    for q in (g, m):
        ok('няма хоризонтално превъртане', q.evaluate('document.documentElement.scrollWidth <= innerWidth'))
    # Бавен телефон: файлът е избран, преди страницата да се е събудила
    slow = b.new_context(locale='bg-BG').new_page()
    slow.route('**/_app/**/*.js', lambda r: (slow.wait_for_timeout(60), r.continue_()))
    slow.goto(f'{URL}/import/excel', wait_until='commit')
    slow.locator('input[type=file]').set_input_files(ROOT / 'static/shablon/domovapp-primer-popalnen.xlsx')
    slow.get_by_role('heading', name='Проверете данните').wait_for()
    ok('избраният рано файл не се губи', True)
    ok('без грешки в конзолата', not errors, errors)
    b.close()

print(f'\n{len(failed)} неуспешни' if failed else '\nВсичко мина')
sys.exit(1 if failed else 0)
