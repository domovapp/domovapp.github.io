#!/usr/bin/env python3
"""Модулът „Плащания по банка“ в истински браузър: включване, кодове, извлечение, потвърждаване.

    npm run build
    node node_modules/vite/bin/vite.js preview --port 4173 --strictPort   # в друг терминал
    python3 scripts/e2e-bank.py [папка за снимки]
"""
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

URL = 'http://localhost:4173'
ROOT = Path(__file__).resolve().parent.parent
SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else None
IBAN = 'BG80BNBG96611020345678'  # измислен, с вярна контролна сума
DB = """async () => {
  const d = await new Promise(r => { const q = indexedDB.open('domovapp'); q.onsuccess = () => r(q.result); });
  const all = await new Promise(r => { const q = d.transaction('books').objectStore('books').getAll(); q.onsuccess = () => r(q.result); });
  d.close();
  const b = all.find(x => x.id === localStorage.getItem('domovapp.current'));
  return { raw: JSON.stringify(b.entries), people: JSON.stringify(b.people), units: b.entries.filter(e => e.op.c === 'units').map(e => e.op.r).map(u => [u.number, u.id]) };
}"""
failed = []


def ok(name, cond, info=''):
    print(('✓ ' if cond else '✗ ') + name, '' if cond else info)
    if not cond:
        failed.append(name)


with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx = browser.new_context(viewport={'width': 1200, 'height': 900}, locale='bg-BG', timezone_id='Europe/Sofia')
    ctx.clock.set_fixed_time('2027-03-20T12:00:00+02:00')
    a = ctx.new_page()
    errors = []
    a.on('pageerror', lambda e: errors.append(str(e)))

    def shot(name):
        if SHOTS:
            SHOTS.mkdir(parents=True, exist_ok=True)
            a.screenshot(path=SHOTS / f'b-{name}.png', full_page=True)

    # Малък вход: 4 апартамента, една сметка от 40 € по равно
    a.goto(URL + '/new')
    a.get_by_label('Име (как я наричате)').fill('бл. 7 (проба)')
    a.get_by_label('До номер').fill('4')
    a.get_by_label('Етажи', exact=True).fill('2')
    a.get_by_label('Първи месец в Domovapp').fill('2027-03')
    a.get_by_text('Както са решили собствениците').click()
    a.get_by_role('button', name='Създай (4 имота)').click()
    a.wait_for_url('**/app/units')
    a.locator('nav .more button').click()
    ok('без модула няма раздел „Банка“', a.get_by_role('link', name='Банка').count() == 0)
    a.goto(URL + '/app/bank')
    a.locator('.notice').first.wait_for()
    ok('страницата казва, че модулът не е включен', a.get_by_text('Плащания по банка“ не е включен').count() == 1)

    a.goto(URL + '/app/settings')
    a.get_by_role('button', name='Включи модула').click()
    form = a.locator('form', has=a.get_by_text('Чия е сметката'))
    form.get_by_label('IBAN').fill('BG81 BNBG 9661 1020 3456 78')
    form.get_by_role('button', name='Включи модула').click()
    ok('грешен IBAN не минава', a.get_by_text('IBAN?').count() == 1)
    form.get_by_label('IBAN').fill(IBAN)
    form.get_by_label('Чия е сметката').select_option('person')
    ok('при лична сметка предупреждава', a.get_by_text('не я смесвайте с лични пари').count() == 1)
    form.get_by_role('button', name='Включи модула').click()
    a.locator('nav .more button').click()
    a.get_by_role('link', name='Банка').wait_for()
    ok('модулът е включен и има раздел „Банка“', True)

    a.goto(URL + '/app/expenses')
    f = a.locator('form', has=a.get_by_role('button', name='Добави сметката')).first if a.get_by_role('button', name='Добави сметката').count() else a.locator('form').first
    shot('0-smetki')
    f.locator('select').first.select_option(index=1)
    f.locator('input[inputmode=decimal]').first.fill('40')
    f.locator('button.primary').first.click()
    a.wait_for_timeout(300)

    ids = dict(a.evaluate(DB)['units'])
    code = {}
    for no in '1234':
        a.goto(f'{URL}/app/unit?id={ids[no]}')
        a.locator('.pay .code').wait_for()
        code[no] = a.locator('.pay .code').inner_text()
    ok('всеки имот има код и QR', len(set(code.values())) == 4 and a.get_by_role('img', name='QR код за превод').count() == 1, code)
    shot('1-imot')

    csv = Path(tempfile.mkdtemp()) / 'izvlechenie.csv'
    lines = [
        'Извлечение;;;;', 'Дата;Основание;Контрагент;Дебит;Кредит',
        f'05.03.2027;Вноска {code["1"]};Петър Примеров;;10,00',
        f'06.03.2027;{code["2"].lower()};Мария Примерова;;25,00',
        '07.03.2027;вноска ап. 3;Иван Примеров;;10,00',
        '08.03.2027;Месечна такса;;2,00;',
        '09.03.2027;поръчка 555;Друг Човек;;99,00',
    ]
    csv.write_text('\n'.join(lines))
    a.goto(URL + '/app/bank')
    a.locator('input[type=file]').set_input_files(csv)
    a.get_by_role('button', name='Внеси 5 движения').wait_for()
    shot('2-koloni')
    a.get_by_role('button', name='Внеси 5 движения').click()
    a.get_by_text('Внесени 5 движения. Записани сами: 1. Чакат ви: 4.').wait_for()
    ok('точното е влязло само, другите чакат', a.locator('.mv').count() == 4)
    shot('3-chakat')

    card = lambda txt: a.locator('.mv', has_text=txt)
    ok('друга сума: предлага имота, но пита', card('Мария').get_by_text('не е колкото дължи').count() == 1)
    card('Мария').get_by_role('button', name='Потвърди').click()
    card('Мария').wait_for(state='detached')
    ok('по номера в основанието', card('Иван').locator('select[required]').input_value() == ids['3'])
    card('Иван').get_by_role('button', name='Потвърди').click()
    card('Иван').wait_for(state='detached')
    ok('такса: предлага категория', card('Месечна такса').get_by_label('Категория').input_value() == '+')
    card('Месечна такса').get_by_role('button', name='Потвърди').click()
    card('Месечна такса').wait_for(state='detached')
    card('Друг Човек').get_by_label('Какво е').select_option('ignore')
    card('Друг Човек').get_by_label('Защо').fill('сбъркан превод')
    card('Друг Човек').get_by_role('button', name='Потвърди').click()
    a.get_by_text('Нищо не чака.').wait_for()
    a.get_by_text('Записани и отбелязани (5)').click()
    shot('4-zapisani')

    a.locator('input[type=file]').set_input_files(csv)
    a.get_by_text('Колоните са познати').wait_for()
    a.get_by_role('button', name='Внеси 5 движения').click()
    a.get_by_text('Няма нови движения. Вече познати: 5.').wait_for()
    ok('същото извлечение не дублира нищо', True)

    st = a.evaluate(DB)
    ok('имената и основанията са извън историята', 'Примеров' not in st['raw'] and 'сбъркан' in st['raw'] and 'Примеров' in st['people'])
    a.goto(URL + '/app')
    a.locator('.facade').wait_for()
    ok('парите са в сметката на входа', a.get_by_text('Сметка на входа: 43,00').count() == 1, a.locator('.cash').inner_text())
    a.goto(URL + '/app/payments')
    a.get_by_label('Начин').select_option('bank')
    ok('плащане по банка отива в сметката', a.get_by_label('Парите са при').evaluate('e => e.selectedOptions[0].text') == 'Сметка на входа')

    # Всичко чака
    a.goto(URL + '/app/settings')
    a.get_by_text('Всичко чака аз да потвърдя').click()
    a.locator('form', has=a.get_by_text('Чия е сметката')).get_by_role('button', name='Запази').click()
    a.get_by_text('Запазено.').wait_for()
    csv.write_text('Дата;Основание;Контрагент;Дебит;Кредит\n' + f'12.03.2027;{code["4"]};Х;;10,00\n')
    a.goto(URL + '/app/bank')
    a.locator('input[type=file]').set_input_files(csv)
    a.get_by_role('button', name='Внеси 1 движение').click()
    a.get_by_role('button', name='Потвърди точните (1)').wait_for()
    ok('„всичко чака“: и точното чака', a.locator('.mv').count() == 1)
    a.goto(URL + '/app')
    a.locator('.facade').wait_for()
    ok('таблото подсеща', a.get_by_text('1 движение по банката чака потвърждение').count() == 1)
    a.goto(URL + '/app/bank')
    a.get_by_role('button', name='Потвърди точните (1)').click()
    a.get_by_text('Нищо не чака.').wait_for()

    # Бележките
    a.evaluate("() => { window.print = () => {}; }")
    a.get_by_role('button', name='Печат на бележките').click()
    text = a.evaluate("document.getElementById('print').textContent")
    if SHOTS:
        a.pdf(path=SHOTS / 'belezhki.pdf', prefer_css_page_size=True)
    a.evaluate("dispatchEvent(new Event('afterprint'))")
    ok('бележка за всеки имот, без имена и суми', all(c in text for c in code.values()) and 'Примеров' not in text and '€' not in text, text[:300])
    a.goto(f'{URL}/app/report?unit={ids["1"]}')
    a.get_by_text('Как да платите по банка').wait_for()
    shot('5-izvlechenie')
    a.goto(URL + '/app/table?v=records')
    a.get_by_label('Кои записи').select_option('movements')
    ok('движенията са и в таблицата', a.locator('table.tbl tbody tr').count() == 6)

    for w in (320, 390, 768):
        a.set_viewport_size({'width': w, 'height': 800})
        for r in ('/app/bank', '/app/settings', f'/app/unit?id={ids["1"]}', f'/app/report?unit={ids["1"]}', '/app'):
            a.goto(URL + r)
            a.wait_for_timeout(250)
            sw = a.evaluate('document.documentElement.scrollWidth')
            ok(f'{w}: {r.split("?")[0]} се събира в екрана', sw <= w, sw)
    ok('няма грешки в страницата', not errors, errors[:3])
    browser.close()

print(f'\nГрешни: {len(failed)}')
sys.exit(1 if failed else 0)
