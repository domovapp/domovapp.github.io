#!/usr/bin/env python3
"""Внасяне във вече създадена сграда, поправки на внесеното и вратата за съседа (v0.13.0).

    npm run build && node node_modules/vite/bin/vite.js preview --port 4173 --strictPort &
    python3 scripts/e2e-import.py [chromium|webkit] [папка за снимки]

Данните са измислени: попълненият пример на Domovapp.
"""
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

from screens import catch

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

    # ── Внасяне в нея ──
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
    g.get_by_role('button', name='Внеси в „Моята сграда“').click()
    g.wait_for_url('**/app')
    g.wait_for_load_state('networkidle')
    g.goto(f'{URL}/start')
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
    join = m.get_by_role('button', name='Влизам в моята сграда')
    create = m.get_by_role('button', name='Създавам сграда')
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
    ok('без грешки в конзолата', not errors, errors)
    b.close()

print(f'\n{len(failed)} неуспешни' if failed else '\nВсичко мина')
sys.exit(1 if failed else 0)
