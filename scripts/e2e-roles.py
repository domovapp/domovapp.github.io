#!/usr/bin/env python3
"""Сценарии по роли: техник, управител, заместник, контрольор и съседи, с две сгради на един сървър
и общото приложение отделно. Проверява и това, което всеки НЕ бива да може.

    npm run build && cp -r build /tmp/site && npm run build:server && python3 scripts/e2e-roles.py /tmp/site [папка за снимки]

Данните са измислени. Всичко е във временна папка.
"""
import json
import os
import re
import subprocess
import sys
import tempfile
import time
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from datetime import date
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright

from screens import bring, catch, entered, face

# Воденето започва два месеца назад: проверката не зависи от днешния ден.
_m = date.today().year * 12 + date.today().month - 3
START = f'{_m // 12}-{_m % 12 + 1:02d}'
ROOT = Path(__file__).resolve().parent.parent
SITE = Path(sys.argv[1]).resolve()
SHOTS = Path(sys.argv[2]) if len(sys.argv) > 2 else None
EXAMPLE = ROOT / 'static/shablon/domovapp-primer-popalnen.xlsx'
URL, APP, PASS = 'http://localhost:4190', 'http://localhost:4174', 'измислена парола 7'
failed = []


def ok(name, cond, info=''):
    print(('✓ ' if cond else '✗ ') + name, '' if cond else info, flush=True)
    if not cond:
        failed.append(name)


class Pages(SimpleHTTPRequestHandler):
    """Общото приложение, както го дава GitHub Pages: /start е start.html."""

    def translate_path(self, path):
        full = super().translate_path(path)
        return full if os.path.isfile(full) or not os.path.isfile(full.rstrip('/') + '.html') else full.rstrip('/') + '.html'

    log_message = lambda *a: None


Thread(target=ThreadingHTTPServer(('127.0.0.1', 4174), partial(Pages, directory=str(SITE))).serve_forever, daemon=True).start()
env = {**os.environ, 'PORT': '4190', 'DATA_DIR': tempfile.mkdtemp()}
node = ['node', '--disable-warning=ExperimentalWarning', 'server/main.ts']


def serve(until):
    global server
    server = subprocess.Popen(node, cwd=ROOT, env=env, stdout=subprocess.PIPE, text=True)
    out = ''
    while until not in out:
        line = server.stdout.readline()
        assert line, 'Сървърът не тръгна:\n' + out
        out += line
    return out


code = re.search(r'Код: (\S+)', serve('Код:'))[1]
try:
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        errors = []

        def person(w=1280, h=900, **k):
            g = browser.new_context(viewport={'width': w, 'height': h}, locale='bg-BG', timezone_id='Europe/Sofia', service_workers='block', **k).new_page()
            g.set_default_timeout(15000)
            catch(g, errors)
            g.on('dialog', lambda d: d.accept('причина от проба') if d.type == 'prompt' else d.accept())
            return g

        phone = lambda: person(390, 844, has_touch=True, is_mobile=True)

        def go(g, path, base=URL):
            g.goto(base + path)
            g.wait_for_load_state('networkidle')

        def shot(g, name):
            if SHOTS:
                SHOTS.mkdir(parents=True, exist_ok=True)
                g.screenshot(path=SHOTS / f'r-{name}.png', full_page=True)

        def api(g, method, path, body=None):
            return g.evaluate("""async ([m, u, b]) => {
                const r = await fetch('/api/' + u, { method: m, headers: { 'x-domovapp-format': '99', ...(b ? { 'content-type': 'application/json' } : {}) }, ...(b ? { body: JSON.stringify(b) } : {}) });
                return [r.status, await r.json().catch(() => null)];
            }""", [method, path, body])

        def enter(g, link, password=PASS):
            """Приема покана или връзка за нова парола."""
            g.goto(link if link.startswith('http') else URL + link)
            g.get_by_label('парола').fill(password)
            g.locator('form button.primary').click()
            entered(g)

        def invite(email, name, role, **k):
            g = person()
            enter(g, api(tech, 'POST', f'books/{lipa}/members', {'email': email, 'name': name, 'role': role, **k})[1]['link'])
            return g

        def open_book(g, name):
            go(g, '/start?all')
            g.locator('.books li', has_text=name).get_by_role('button', name='Отвори').click()
            g.wait_for_url('**/app')
            g.wait_for_load_state('networkidle')

        entries = lambda: api(tech, 'GET', f'books/{lipa}')[1]['entries']

        # ── Техникът прави първия профил, а управителят — сградата, на ръка ──
        tech = person()
        go(tech, '/login')
        tech.get_by_label('Код от сървъра').fill(code)
        tech.get_by_label('Име', exact=True).fill('Техник Измислен')
        tech.get_by_label('Имейл').fill('tech@example.com')
        tech.get_by_label('Нова парола').fill(PASS)
        tech.get_by_role('button', name='Създай профила').click()
        entered(tech)
        go(tech, '/new')
        tech.get_by_label('Име (как я наричате)').fill('Липа 5')
        tech.get_by_label('До номер').fill('11')
        tech.get_by_label('Етажи', exact=True).fill('4')
        tech.get_by_label('Гаражи').fill('3')
        for floor, n in enumerate((2, 4, 3, 2), 1):
            tech.get_by_label(f'ет. {floor}', exact=True).first.fill(str(n))
        tech.get_by_label('Първи месец в Domovapp').fill(START)
        tech.get_by_label('Пари в касата към началото').fill('150,50')
        tech.get_by_role('button', name='Създай').click()
        tech.wait_for_url('**/app/units')
        lipa = api(tech, 'GET', 'books')[1][0]['id']
        go(tech, '/app')
        rows = tech.evaluate("[...document.querySelectorAll('.floor, .level')].map((f) => f.querySelectorAll('.win').length)")
        ok('фасадата е с етажите, както са въведени, а гаражите са под земята', rows == [2, 3, 4, 2, 3] and tech.locator('.under .level.garage .win').count() == 3, rows)

        man = invite('upravitel@example.com', 'Управител Измислен', 'manager')
        open_book(man, 'Липа 5')
        ok('управителят няма лога на техника', api(man, 'GET', f'books/{lipa}/log')[0] == 403)

        # ── Работа с книгата ──
        for back, bills in ((2, (('Ток общи части', '23,45'), ('Ремонти', '400'))), (1, (('Почистване', '60'),)), (0, (('Ток общи части', '27,99'),))):
            go(man, '/app/expenses')
            for _ in range(back):
                man.get_by_role('button', name='Предишен месец').click()
            for name, amount in bills:
                add = man.locator('form.add')
                add.get_by_label('Категория').select_option(label=name)
                add.get_by_label('Сума').fill(amount)
                add.get_by_role('button', name='Добави сметката').click()
                man.locator('tbody', has_text=amount).wait_for()
        go(man, '/app/payments')
        man.locator('form').first.locator('select').first.select_option(index=1)
        man.locator('form').first.get_by_label('Сума').first.fill('50')
        man.get_by_role('button', name='Запиши плащането').click()
        man.get_by_role('button', name='Отвори разписка № 1').wait_for()
        go(man, '/app/units')
        man.get_by_label('Етаж 3', exact=True).fill('абв')
        man.get_by_label('Етаж 3', exact=True).press('Tab')
        man.get_by_text('невалиден етаж').wait_for()
        ok('грешен етаж не остава в полето', man.get_by_label('Етаж 3', exact=True).input_value() == '2')

        # ── Втора сграда от файл: в първата вече има сметки, затова се предлага нова ──
        go(tech, '/import/excel')
        tech.locator('input[type=file]').set_input_files(str(EXAMPLE))
        tech.get_by_text('Къде да влязат данните?').wait_for()
        ok('при сграда със сметки файлът предлага нова', tech.get_by_role('radio', name='Нова етажна собственост').is_checked())
        bring(tech)
        tech.wait_for_url('**/app')
        tech.get_by_text('Във фонд „Ремонт“').wait_for()
        other = next(b['id'] for b in api(tech, 'GET', 'books')[1] if b['id'] != lipa)
        go(man, '/start?all')
        ok('управителят вижда само своята сграда', man.locator('.books li').count() == 1 and api(man, 'GET', f'books/{other}')[0] in (403, 404))
        go(man, '/import/excel')
        man.locator('input[type=file]').set_input_files({'name': 'snimka.xlsx', 'mimeType': 'application/octet-stream', 'buffer': b'not a sheet'})
        ok('повреден файл се казва с думи', man.get_by_text('Файлът не е Excel таблица или е повреден').wait_for() is None)

        # ── Контрольорът само гледа ──
        aud = invite('kontrola@example.com', 'Контрольор Измислен', 'auditor')
        open_book(aud, 'Липа 5')
        for path in ('/app/units', '/app/expenses', '/app/payments', '/app/settings'):
            go(aud, path)
            shown = [x for x in aud.locator('.ro button:visible, .ro a.btn:visible').all_inner_texts() if re.search(r'Поправи|Изтрий|Сторно|Запиши|Запази|Добави|Внеси|Приключи|^\+ |Махни', x)]
            ok(f'контрольор: {path} е без бутони за промяна', not shown, shown)
            shot(aud, f'kontroliar{path.replace("/", "-")}')
        ok('контрольор: полетата са заключени', api(aud, 'GET', 'session')[0] == 200 and (go(aud, '/app/units') or aud.get_by_label('Живущи 1', exact=True).is_disabled()))
        ok('контрольор: и сървърът отказва', api(aud, 'POST', f'books/{lipa}/ops', {'rev': 1, 'n': 1, 'items': [{'op': {'t': 'settings', 'settings': {'name': 'Х'}}, 'text': 'х'}]})[0] == 403)

        # ── Съседът идва от общото приложение ──
        notes = api(man, 'POST', f'books/{lipa}/notes', {})[1]['notes']
        units = {e['op']['r']['number']: e['op']['r']['id'] for e in entries() if e['op'].get('c') == 'units' and e['op']['t'] == 'put'}
        note = lambda n: next(x['code'] for x in notes if units[n] in x['units'])
        ana = phone()
        go(ana, '/start', APP)
        ana.get_by_role('button', name='Включи се към сграда').click()
        # Кодът е на екрана на управителя, а тя го снима от общото приложение (RG-123, RG-129).
        go(man, f'/app/unit?id={units["1"]}')
        man.get_by_role('button', name='Покажи код на съседа').click()
        man.locator('dialog .qr svg').wait_for()
        man.wait_for_timeout(300)
        ana.locator('.scan .btn.primary').click()
        ana.get_by_role('alert').wait_for()
        ana.locator('.scan input[type=file]').set_input_files({'name': 'kod.png', 'mimeType': 'image/png', 'buffer': man.locator('dialog .qr svg').screenshot()})
        ana.wait_for_url(URL + '/login**')
        ok('общото приложение чете кода и води в сградата', ana.get_by_role('button', name='Да, това съм аз').wait_for() is None)
        man.keyboard.press('Escape')

        def claim(g, tel, pin):
            g.get_by_role('button', name='Искам да влизам с телефон и ПИН').click()
            g.get_by_label('Измислете ПИН').wait_for()
            g.get_by_label('Телефон').fill(tel)
            g.get_by_label('Измислете ПИН').fill(pin)
            g.get_by_role('button', name='Влез').click()
            g.get_by_role('button', name='Разбрах').click()
            g.locator('.sum').wait_for()

        claim(ana, '0888 000 101', '4826')
        before = ana.locator('.sum').inner_text()
        ok('съседът стига от общото приложение до своята сметка', 'Ап. 1' in before, before)
        shot(ana, 'sased')
        for path in ('/app', '/app/settings', '/import', '/new', '/phone'):
            go(ana, path)
            ana.wait_for_url('**/home')
        ok('съседът се връща при своята сметка, каквото и да отвори', True)
        ok('съседът не може да чете книгата, да прави сграда и да вижда адреса на сървъра', api(ana, 'GET', f'books/{lipa}')[0] in (403, 404) and api(ana, 'POST', 'books', {'id': 'es-x', 'entries': []})[0] in (400, 403) and 'url' not in api(ana, 'GET', 'session')[1])

        # Изключената настройка наистина се изключва (RG-110)
        def colours():
            go(ana, '/home')
            ana.get_by_role('button', name='Входът').click()
            ana.locator('.facade').first.wait_for()
            return ana.locator('.win.owes, .win.paid').count()

        go(man, '/start?all')
        open_book(man, 'Липа 5')
        go(man, '/app/neighbors')
        box = man.get_by_label('Да, само номерата')
        box.check()
        man.wait_for_timeout(500)
        seen = colours()
        man.get_by_label('Не, всеки вижда само своята сметка').check()
        man.wait_for_timeout(500)
        man.reload()
        box.wait_for()
        ok('„виждат кои дължат“ се включва и се изключва', seen > 1 and colours() <= 1 and not box.is_checked(), (seen, box.is_checked()))

        # ── Поправка, която съседът вижда ──
        go(man, '/app/payments')
        man.get_by_role('button', name='Поправи', exact=True).click()
        fix = man.locator('form.fix')
        fix.get_by_label('Сума').fill('75')
        fix.get_by_label('Защо се променя').fill('грешно преброени')
        fix.get_by_role('button', name='Запази поправката').click()
        man.get_by_text('Поправено:').wait_for()
        go(ana, '/home')
        ana.locator('.sum').wait_for()
        ok('съседът вижда поправената сума', ana.locator('.sum').inner_text() != before)
        last = entries()[-2]
        ok('старото плащане е сторнирано с причина', last['op']['t'] == 'reverse' and 'грешно преброени' in last['text'], last['text'])

        # ── Приключен месец: управителят не може, техникът може ──
        go(man, '/app/expenses')
        man.get_by_label('Месец', exact=True).fill(START)
        man.get_by_role('button', name=re.compile('^Приключи')).click()
        man.get_by_text('Месецът е приключен').wait_for()
        ok('в приключен месец управителят няма „Поправи“', man.get_by_role('button', name='Поправи', exact=True).count() == 0)
        open_book(tech, 'Липа 5')
        go(tech, '/app/table')
        tech.get_by_role('button', name='Администратор', exact=True).click()
        tech.get_by_role('button', name='Всички записи').click()
        tech.locator('tbody tr', has_text='400,00').first.get_by_role('button', name='Поправи').click()
        tech.locator('form.fix').get_by_label('Сума').fill('380')
        tech.locator('form.fix').get_by_role('button', name='Запази поправката').click()
        tech.get_by_text('Поправено:').wait_for()
        last = entries()[-3:]
        ok('техникът отваря, поправя и приключва пак', [e['op']['t'] for e in last] == ['reopen', 'put', 'close'] and last[-1].get('by') == 'admin', [e['op']['t'] for e in last])

        # ── Съсед с имоти в две сгради; чужд човек налучква ПИН ──
        boyan = phone()
        go(boyan, '/login#k-' + note('2'))
        claim(boyan, '+359 888 000 202', '5937')
        go(boyan, '/login#k-' + api(tech, 'POST', f'books/{other}/notes', {})[1]['notes'][0]['code'])
        boyan.get_by_role('button', name='Добави имота').click()
        boyan.wait_for_url('**/home')
        ok('съсед с имоти в две сгради вижда и двете', len(api(boyan, 'GET', 'home')[1]['books']) == 2)
        thief = phone()
        go(thief, '/login')
        tries = [api(thief, 'POST', 'pin', {'phone': '0888 000 202', 'pin': '0000'})[0] for _ in range(12)]
        ok('налучкването на ПИН се заключва, а влезлият остава вътре', tries[-1] == 429 and api(boyan, 'GET', 'home')[0] == 200, tries)

        # ── Двама пишат едновременно ──
        two = person()
        go(two, '/login')
        two.get_by_role('button', name='Домоуправител').click()
        two.get_by_label('Имейл').fill('upravitel@example.com')
        two.get_by_label('Парола').fill(PASS)
        two.get_by_role('button', name='Влез', exact=True).click()
        entered(two)
        open_book(two, 'Липа 5')
        go(two, '/app/units')
        go(man, '/app/units')

        def residents(g, unit, n):
            g.get_by_label(f'Живущи {unit}', exact=True).fill(str(n))
            g.get_by_label(f'Живущи {unit}', exact=True).press('Tab')

        residents(man, 5, 4)
        man.get_by_text('Запазено:').wait_for()
        residents(two, 6, 2)
        two.get_by_text('Някой друг е записал промяна преди вас').wait_for()
        ok('при сблъсък отказаното не остава в полето', two.get_by_label('Живущи 6', exact=True).input_value() == '1' and two.get_by_label('Живущи 5', exact=True).input_value() == '4')

        # ── Продажба ──
        go(man, f'/app/unit?id={units["1"]}')
        man.get_by_role('button', name='Имотът е продаден').click()
        man.get_by_label('Нов собственик').fill('Нов Измислен')
        man.get_by_role('button', name='Запиши смяната').click()
        man.get_by_role('button', name='Имотът е продаден').wait_for()
        go(ana, '/home')
        ok('след продажба старият собственик вече не вижда сметката', ana.get_by_text('Още нямате достъп').wait_for() is None)

        # ── Сървърът спира и тръгва ──
        go(man, '/app/units')
        server.terminate()
        server.wait(20)
        residents(man, 7, 3)
        man.get_by_text('Няма връзка със сървъра').wait_for()
        ok('без сървър се казва и полето връща записаното', man.get_by_label('Живущи 7', exact=True).input_value() == '1')
        late = phone()
        go(late, '/start', APP)
        late.get_by_role('button', name='Включи се към сграда').click()
        late.get_by_label('Адрес на сградата').fill('localhost:4190')
        late.get_by_role('button', name='Влез').click()
        ok('вратата казва, че сградата не отговаря', late.get_by_text('не отговаря Domovapp').wait_for() is None)
        serve('работи')
        time.sleep(0.5)
        go(boyan, '/home')
        boyan.locator('.sum').wait_for()
        go(man, '/app')
        ok('след рестарт всички са още вътре', face(man).count() == 1)

        # ── Архив, изтриване, връщане; нова парола ──
        open_book(tech, 'бл. 7')
        go(tech, '/app/settings')
        with tech.expect_download() as d:
            tech.get_by_role('button', name='Изтегли архив').click()
        copy = Path(env['DATA_DIR']) / d.value.suggested_filename
        d.value.save_as(copy)
        api(tech, 'DELETE', f'books/{other}')
        ok('изтритата сграда изчезва и при съседа, а другата му остава', len(api(boyan, 'GET', 'home')[1]['books']) == 1)
        go(tech, '/start?all')
        tech.locator('input[type=file]').set_input_files(str(copy))
        tech.get_by_role('button', name=re.compile('отвори$')).click()
        tech.wait_for_url('**/app')
        tech.get_by_text('Във фонд „Ремонт“').wait_for()
        ok('архивът връща сградата', len(api(tech, 'GET', 'books')[1]) == 2)
        out = subprocess.run([*node, 'parola', 'upravitel@example.com'], cwd=ROOT, env=env, capture_output=True, text=True).stdout
        enter(person(), re.search(r'http\S+', out)[0], 'съвсем друга парола')
        ok('новата парола изгонва старите прозорци', api(man, 'GET', 'books')[0] == 401)
        ok('няма грешки в страниците', not errors, errors[:5])
        browser.close()
finally:
    server.terminate()

print(f'\n{len(failed)} неуспешни' if failed else '\nВсичко мина')
sys.exit(1 if failed else 0)
