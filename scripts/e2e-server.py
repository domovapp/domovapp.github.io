#!/usr/bin/env python3
"""Проверка на Domovapp Server в истински браузър: двама души, една книга.

    npm run build:server && python3 scripts/e2e-server.py [папка за снимки]

Пуска сървъра сам, с празна временна папка. Данните са измислени.
"""
import base64
import hashlib
import hmac
import json
import os
import re
import struct
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

from screens import bring, catch, entered, profile
OWN = "window.own = (u, o = {}) => fetch(u, { ...o, headers: { 'x-domovapp-format': '99', ...o.headers } })"  # заявка като от приложението

ROOT = Path(__file__).resolve().parent.parent
SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else None
PORT = 4180
URL = os.environ.get('SERVER_URL', f'http://localhost:{PORT}')
EXAMPLE = ROOT / 'static/shablon/domovapp-primer-popalnen.xlsx'
PASS = 'дълга парола 1'
failed = []


def ok(name, cond, info=''):
    print(('✓ ' if cond else '✗ ') + name, '' if cond else info)
    if not cond:
        failed.append(name)


def shot(page, name):
    if SHOTS:
        SHOTS.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=SHOTS / f's-{name}.png', full_page=True)


data = tempfile.mkdtemp()
env = {**os.environ, 'PORT': str(PORT), 'DATA_DIR': data}
proc = subprocess.Popen(['node', '--disable-warning=ExperimentalWarning', 'server/main.ts'], cwd=ROOT, env=env, stdout=subprocess.PIPE, text=True)
out = ''
while 'Код:' not in out:
    line = proc.stdout.readline()
    assert line, 'Сървърът не тръгна:\n' + out
    out += line
code = re.search(r'Код: (\S+)', out)[1]

try:
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = lambda **k: browser.new_context(viewport={'width': 1200, 'height': 900}, locale='bg-BG', timezone_id='Europe/Sofia', **k)
        errors = []
        one = ctx()
        a = one.new_page()
        a.add_init_script(OWN)
        catch(a, errors)

        a.goto(URL + '/app')
        a.wait_for_url('**/login')
        ok('без профил се вижда само входът', a.get_by_role('heading', name='Първо влизане').count() == 1)
        shot(a, '1-parvo-vlizane')
        a.get_by_label('Код от сървъра').fill('AAAA-AAAA-AAAA')
        a.get_by_label('Име', exact=True).fill('Техник Примеров')
        a.get_by_label('Имейл').fill('admin@example.com')
        a.get_by_label('Нова парола').fill(PASS)
        a.get_by_role('button', name='Създай профила').click()
        ok('грешен код не минава', a.get_by_text('Кодът не е верен').wait_for() is None)
        a.get_by_label('Код от сървъра').fill(code.lower())
        a.get_by_label('Нова парола').fill(PASS)
        a.get_by_role('button', name='Създай профила').click()
        entered(a)
        ok('Администраторът е вътре', profile(a).get_by_text('Техник Примеров').count() == 1 and a.get_by_text('вашия браузър').count() == 0)
        a.keyboard.press('Escape')

        a.goto(URL + '/import/excel')
        a.locator('input[type=file]').set_input_files(EXAMPLE)
        bring(a)
        a.wait_for_url('**/app')
        a.get_by_text('Във фонд „Ремонт“').wait_for()
        ok('книгата е на сървъра, а не в браузъра', a.evaluate("async () => (await indexedDB.databases()).length") == 0 and a.evaluate("async () => (await (await own('/api/books')).json()).length") == 1)
        ok('няма напомняне за архив в браузъра', a.get_by_text('Данните са само в този браузър').count() == 0)
        shot(a, '2-tablo')

        # Внасяне в създадена сграда: не прави втора (RG-104)
        books = "async () => (await (await own('/api/books')).json()).map(b => b.name)"
        a.goto(URL + '/import/excel?into=1')
        a.locator('input[type=file]').set_input_files(EXAMPLE)
        a.get_by_role('button', name='Продължи', exact=True).click()
        a.get_by_text('Всичко от файла вече е в сградата').wait_for()
        ok('същият файл не повтаря нищо', a.get_by_role('button', name=re.compile('^Внеси в „')).is_disabled())
        a.goto(URL + '/new')
        a.get_by_label('Име (как я наричате)').fill('На ръка')
        a.get_by_role('button', name='Създай').click()
        a.wait_for_url('**/app/units')
        a.get_by_role('link', name='Внеси от Excel').click()
        a.get_by_role('link', name='Excel шаблон на Domovapp').click()
        a.locator('input[type=file]').set_input_files(EXAMPLE)
        bring(a, into='На ръка')
        a.wait_for_url('**/app')
        a.get_by_text('Във фонд „Ремонт“').wait_for()
        ok('файлът влиза в създадената на ръка сграда', len(a.evaluate(books)) == 2 and 'На ръка' in a.evaluate(books), a.evaluate(books))
        a.goto(URL + '/phone')
        a.get_by_text('Телефонът още не може да стигне до този сървър').wait_for()
        shot(a, '2a-na-telefona')
        a.route('**/api/session', lambda r: r.fulfill(json={**r.fetch().json(), 'url': 'https://proba-edno-dve.trycloudflare.com'}))
        a.get_by_role('img', name='Насочете камерата на телефона към кода').wait_for()
        ok('щом адресът се появи, кодът излиза сам, с бележка, че е временен', a.get_by_text('Адресът е временен').is_visible())
        shot(a, '2b-kod')
        a.unroute('**/api/session')
        a.evaluate("async () => { for (const b of await (await own('/api/books')).json()) if (b.name === 'На ръка') await own('/api/books/' + b.id, { method: 'DELETE' }); }")
        a.goto(URL + '/start?all')
        a.get_by_role('button', name='Отвори', exact=True).click()
        a.wait_for_url('**/app')

        # Покана за домоуправител
        a.goto(URL + '/app/settings')
        a.get_by_role('heading', name='Хора с достъп').wait_for()
        form = a.locator('form', has=a.get_by_role('button', name='Дай достъп'))
        form.get_by_label('Име', exact=True).fill('Мария Домоуправителева')
        form.get_by_label('Имейл').fill('maria@example.com')
        form.get_by_role('button', name='Дай достъп').click()
        a.get_by_role('button', name='Виж текста').click()
        link = a.locator('pre').inner_text()
        ok('поканата е връзка към този сървър', link.startswith(URL + '/login#'), link)
        shot(a, '3-hora')

        two = ctx()
        b = two.new_page()
        b.add_init_script(OWN)
        catch(b, errors)
        b.goto(link)
        b.get_by_role('heading', name='Здравейте, Мария Домоуправителева').wait_for()
        ok('ключът от поканата не остава в адреса', '#' not in b.url, b.url)
        b.get_by_label('Нова парола').fill(PASS)
        b.get_by_role('button', name='Запази и влез').click()
        b.wait_for_url('**/app')
        b.get_by_text('Във фонд „Ремонт“').wait_for()

        # Двама записват: вторият не презаписва първия
        def pay(page, amount):
            page.locator('form select').first.select_option(index=1)
            page.locator('input[placeholder="35,00"]').first.fill(amount)
            page.get_by_role('button', name='Запиши плащането').click()
            page.wait_for_timeout(500)

        for t in (a, b):
            t.goto(URL + '/app/payments')
            t.get_by_role('heading', name='Ново плащане').wait_for()
        pay(a, '11')
        pay(b, '22')
        ok('сблъсък: казва се и се показва записаното от другия', b.get_by_text('Някой друг е записал промяна').count() == 1 and b.get_by_text('11,00').count() > 0)
        pay(b, '22')
        ok('вторият опит минава', b.locator('.receipt').get_by_text('22,00').count() > 0)
        a.evaluate("dispatchEvent(new Event('focus'))")
        a.get_by_text('22,00').first.wait_for()
        ok('първият вижда плащането на втория без презареждане', True)
        shot(b, '4-razpiska')

        b.goto(URL + '/app/history')
        b.get_by_text('Мария Домоуправителева').first.wait_for()
        ok('историята казва кой', 'Техник Примеров' in b.locator('table').inner_text())
        b.goto(URL + '/app/table')
        b.get_by_role('button', name='Всички записи').wait_for()
        ok('домоуправителят няма режим „Администратор“', b.get_by_role('button', name='Администратор').count() == 0)

        # Администраторът: лог на всички
        a.goto(URL + '/app/table')
        a.get_by_role('button', name='Администратор').click()
        a.get_by_role('button', name='Лог', exact=True).click()
        a.get_by_label('Търсене в таблицата').wait_for()
        a.wait_for_timeout(400)
        txt = a.locator('table.tbl').inner_text()
        ok('логът е за всички хора', all(x in txt for x in ('Мария Домоуправителева', 'Приета покана', 'Създадена книга', 'Страница /app/payments')), txt[:500])
        shot(a, '5-log')

        with a.expect_download() as d:
            a.goto(URL + '/app/settings')
            a.get_by_role('button', name='Изтегли архив').click()
        arch = json.loads(Path(d.value.path()).read_text())
        ok('архивът е като в Personal, без имената на хората с достъп', arch['format'] == 'domovapp' and not any('who' in e for e in arch['book']['entries']))

        # Втора защита: код от приложение на телефона (RG-66)
        def code(key, step=0):
            h = hmac.new(base64.b32decode(key), struct.pack('>Q', int(time.time()) // 30 + step), hashlib.sha1).digest()
            return f"{(struct.unpack('>I', h[h[19] & 15:][:4])[0] & 0x7fffffff) % 10**6:06d}"

        b.goto(URL + '/')
        b.get_by_text('Включете втора защита').wait_for()
        ok('домоуправителят се подканя за втора защита', True)
        b.get_by_role('button', name='Включи', exact=True).click()
        b.get_by_label('Парола', exact=True).fill(PASS)
        b.get_by_role('button', name='Напред').click()
        b.get_by_role('img', name='QR код за приложението').wait_for()
        shot(b, '7-vtora-zashtita')
        key = b.locator('.key strong').inner_text().replace(' ', '')
        b.get_by_label('Кодът, който показва').fill(code(key))
        b.get_by_role('button', name='Включи защитата').click()
        b.get_by_text('Втората защита е включена').wait_for()
        spare = b.locator('dialog li').all_inner_texts()
        spare = [x for x in spare if re.fullmatch(r'[A-Z2-9]{4}-[A-Z2-9]{4}', x)]
        ok('дава осем резервни кода', len(spare) == 8, spare)
        shot(b, '8-rezervni-kodove')
        for _ in range(3):
            b.keyboard.press('Escape')
            b.wait_for_timeout(100)
        ok('Esc не скрива кодовете, които се виждат само веднъж', b.locator('dialog li').first.is_visible() and b.get_by_role('button', name='Затвори').count() == 0)
        b.get_by_role('button', name='Записах ги').click()
        ok('подканата изчезва', b.get_by_text('Включете втора защита').count() == 0)
        profile(b, 'Изход').click()
        b.get_by_role('button', name='Домоуправител').click()
        b.get_by_label('Имейл').fill('maria@example.com')
        b.get_by_label('Парола', exact=True).fill(PASS)
        b.get_by_role('button', name='Влез').click()
        b.get_by_label('Код от телефона').wait_for()
        shot(b, '9-kod')
        b.get_by_label('Код от телефона').fill('000000')
        b.get_by_role('button', name='Влез').click()
        b.get_by_text('Кодът не е верен').wait_for()
        b.get_by_label('Код от телефона').fill(code(key, 1))
        b.get_by_role('button', name='Влез').click()
        b.wait_for_url('**/app')
        ok('влиза се само с паролата и кода от телефона', True)
        a.goto(URL + '/app/settings')
        a.get_by_text('втора защита ✓').wait_for()
        ok('вижда се кой е с втора защита', a.get_by_text('без втора защита').count() == 1)

        # Спрян достъп
        a.once('dialog', lambda x: x.accept())
        a.locator('li', has_text='maria@example.com').get_by_role('button', name='Спри достъпа').click()
        a.get_by_text('Предишни (1)').wait_for()
        b.goto(URL + '/app')
        b.get_by_text('Още нямате достъп').wait_for()
        ok('спреният достъп спира веднага', True)
        # Предаване на управлението (RG-99…101): преброява се, новият влиза с връзката и приема
        a.goto(URL + '/app/settings')
        card = a.locator('#predavane')
        card.get_by_role('button', name='Започни').click()
        ok('казва кои месеци не са приключени', card.get_by_text('По-добре първо приключете').count() == 1)
        card.get_by_label('Новият домоуправител').fill('Нов Домоуправителев')
        card.get_by_label('Имейл, с който ще влиза').fill('nov@example.com')
        cash = card.get_by_label('Преброени').first
        was = cash.input_value()
        cash.fill('1,00')
        ok('казва разликата в парите', card.get_by_text('Липсват:').count() == 1, was)
        cash.fill(was)
        card.get_by_text('Парите излизат').wait_for()
        card.get_by_label('Ключове').check()
        shot(a, '8-predavane')
        a.once('dialog', lambda x: x.accept())
        card.get_by_role('button', name='Предай', exact=True).click()
        card.get_by_text('Чака се Нов Домоуправителев').wait_for()
        card.get_by_role('button', name='Виж текста').click()
        link = card.locator('pre').inner_text()
        three = ctx(is_mobile=True, has_touch=True)
        n = three.new_page()
        n.add_init_script(OWN)
        n.set_viewport_size({'width': 390, 'height': 844})
        catch(n, errors)
        n.goto(link)
        n.get_by_label('Нова парола').fill(PASS)
        n.get_by_role('button', name='Запази и влез').click()
        n.wait_for_url('**/app')
        n.get_by_role('link', name='Вижте и приемете').click()
        n.get_by_role('heading', name='ви предава управлението').wait_for()
        ok('новият вижда какво получава', n.locator('#predavane').get_by_text('Ключове').count() == 1)
        shot(n, '9-priemane')
        n.evaluate("() => { window.print = () => { window.printed = document.getElementById('print').innerText; }; }")
        n.get_by_role('button', name='Протокол за печат').first.click()
        n.wait_for_function('window.printed')
        text = n.evaluate('window.printed')
        ok('протоколът е с двете имена и мястото за подписи', all(x in text for x in ('Техник Примеров', 'Нов Домоуправителев', 'чл. 23, ал. 7', 'Контрольор', 'Касиер')), text[:500])
        n.evaluate("() => { dispatchEvent(new Event('afterprint')); }")
        n.get_by_role('button', name='Приемам управлението').click()
        n.get_by_text('Управлението е ваше').wait_for()
        n.get_by_role('link', name='Вижте и приемете').wait_for(state='detached')
        ok('досегашният вече е в „Предишни“', n.get_by_text('Предишни (2)').wait_for() is None)
        a.reload()
        a.get_by_role('heading', name='Хора с достъп').wait_for()
        a.locator('li', has_text='nov@example.com').first.wait_for()
        ok('Администраторът на сървъра остава, защото не е предаден', a.locator('li', has_text='nov@example.com').count() == 1)

        a.goto(URL + '/start')
        profile(a, 'Изход').click()
        a.wait_for_url('**/login')
        ok('след изход данните ги няма', a.evaluate("async () => (await own('/api/books')).status") == 401)

        m = ctx()
        c = m.new_page()
        c.add_init_script(OWN)
        c.set_viewport_size({'width': 380, 'height': 800})
        c.goto(URL + '/login')
        c.get_by_role('button', name='Домоуправител').click()
        c.get_by_label('Имейл').fill('admin@example.com')
        c.get_by_label('Парола', exact=True).fill(PASS)
        c.get_by_role('button', name='Влез').click()
        c.wait_for_url('**/app')
        c.get_by_text('Във фонд „Ремонт“').wait_for()
        for r in ('/login', '/', '/app', '/app/settings', '/app/table'):
            c.goto(URL + r)
            c.wait_for_timeout(400)
            w = c.evaluate('document.documentElement.scrollWidth')
            ok(f'телефон: {r} се събира в екрана', w <= 380, w)
        shot(c, '6-telefon')
        ok('няма грешки в страницата', not errors, errors)
        browser.close()

    h = urllib.request.urlopen(URL + '/')
    ok('страниците са защитени', "frame-ancestors 'none'" in h.headers['content-security-policy'])
    ok('архив на базата е направен при пускането', any(f.startswith('domovapp-') for f in os.listdir(Path(data) / 'backups')))

    # Спиране и пускане пак: данните са там
    proc.terminate()
    ok('спира чисто', proc.wait(10) == 0)
    proc = subprocess.Popen(['node', '--disable-warning=ExperimentalWarning', 'server/main.ts'], cwd=ROOT, env=env, stdout=subprocess.PIPE, text=True)
    time.sleep(1.5)
    body = json.dumps({'email': 'admin@example.com', 'password': PASS}).encode()
    r = urllib.request.urlopen(urllib.request.Request(URL + '/api/login', body, {'content-type': 'application/json'}))
    books = json.load(urllib.request.urlopen(urllib.request.Request(URL + '/api/books', headers={'x-domovapp-format': '99', 'cookie': r.headers['set-cookie'].split(';')[0]})))
    ok('след рестарт книгата е там', len(books) == 1, books)
    link = subprocess.run(['node', '--disable-warning=ExperimentalWarning', 'server/main.ts', 'parola', 'admin@example.com'], cwd=ROOT, env=env, capture_output=True, text=True).stdout
    ok('забравена парола: връзка от командния ред', '/login#' in link, link)
finally:
    proc.kill()

sys.exit(1 if failed else 0)
