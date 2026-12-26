#!/usr/bin/env python3
"""Съседите в Domovapp Server: бележка с код, вход с ПИН и с имейл, допитване, известие, екраните на телефон.

    npm run build:server && python3 scripts/e2e-neighbors.py [chromium|webkit] [папка за снимки]

Пуска сам сървъра и измислена поща на този компютър. Данните са измислени.
"""
import base64
import json
import os
import re
import socketserver
import subprocess
import sys
import tempfile
import threading
import time
import traceback
from pathlib import Path

from playwright.sync_api import sync_playwright

from screens import bring, catch, children, done, github, watch, CHECK, CONTRAST, SIZES
OWN = "window.own = (u, o = {}) => fetch(u, { ...o, headers: { 'x-domovapp-format': '99', ...o.headers } })"  # заявка като от приложението

ENGINE = sys.argv[1] if len(sys.argv) > 1 else 'chromium'
SHOTS = Path(sys.argv[2]) if len(sys.argv) > 2 else None
ROOT = Path(__file__).resolve().parent.parent
PORT = 4181
URL = f'http://localhost:{PORT}'
PASS = 'дълга парола 1'
failed = []
inbox = []
watch(3)


def ok(name, cond, info=''):
    print(('✓ ' if cond else '✗ ') + name, '' if cond else info, flush=True)
    done[0] = name
    if not cond:
        github(name, info)
        failed.append(name)


def shot(page, name):
    if SHOTS:
        SHOTS.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=SHOTS / f'{ENGINE}-n-{name}.png', full_page=True)


class Post(socketserver.StreamRequestHandler):
    """Толкова поща, колкото ни трябва: приема всичко и го помни."""

    def handle(self):
        say = lambda s: self.wfile.write((s + '\r\n').encode())
        say('220 proba')
        to = ''
        while line := self.rfile.readline().decode().strip():
            if line.startswith('EHLO'):
                say('250-proba\r\n250 AUTH PLAIN')
            elif line.startswith('AUTH'):
                say('235 ok')
            elif line.startswith('RCPT'):
                to = re.search(r'<(.*)>', line)[1]
                say('250 ok')
            elif line == 'DATA':
                say('354 go')
                raw = b''
                while (row := self.rfile.readline()) != b'.\r\n':
                    raw += row
                text = re.search(r'text/plain[\s\S]*?\r\n\r\n([\s\S]*?)\r\n--', raw.decode())[1]
                inbox.append({'to': to, 'text': base64.b64decode(text).decode()})
                say('250 ok')
            elif line == 'QUIT':
                return say('221 bye')
            else:
                say('250 ok')


def letter(to, n=1):
    for _ in range(50):
        got = [m for m in inbox if m['to'] == to]
        if len(got) >= n:
            return got[-1]['text']
        time.sleep(0.1)
    raise AssertionError(f'няма имейл до {to}')


post = socketserver.ThreadingTCPServer(('127.0.0.1', 0), Post)
post.daemon_threads = True
threading.Thread(target=post.serve_forever, daemon=True).start()

env = {**os.environ, 'PORT': str(PORT), 'DATA_DIR': tempfile.mkdtemp()}
proc = subprocess.Popen(['node', '--disable-warning=ExperimentalWarning', 'server/main.ts'], cwd=ROOT, env=env, stdout=subprocess.PIPE, text=True)
children.append(proc)
out = ''
while 'Код:' not in out:
    line = proc.stdout.readline()
    assert line, 'Сървърът не тръгна:\n' + out
    out += line
setup = re.search(r'Код: (\S+)', out)[1]

try:
    with sync_playwright() as p:
        chrome = '/usr/bin/google-chrome'
        browser = getattr(p, ENGINE).launch(**({'executable_path': chrome, 'args': ['--no-sandbox']} if ENGINE == 'chromium' and os.path.exists(chrome) else {}))
        errors = []

        def person(w=390, h=844, **k):
            page = browser.new_context(viewport={'width': w, 'height': h}, locale='bg-BG', timezone_id='Europe/Sofia', **k).new_page()
            page.add_init_script(OWN)
            catch(page, errors)
            return page

        # Домоуправителят: профил и книга
        a = person(1200, 900)
        a.goto(URL + '/login')
        a.get_by_label('Код от сървъра').fill(setup)
        a.get_by_label('Име', exact=True).fill('Мария Примерова')
        a.get_by_label('Имейл').fill('maria@example.com')
        a.get_by_label('Нова парола').fill(PASS)
        a.get_by_role('button', name='Създай профила').click()
        a.get_by_role('button', name='Изход').wait_for()
        a.goto(URL + '/import/excel')
        a.locator('input[type=file]').set_input_files(ROOT / 'static/shablon/domovapp-primer-popalnen.xlsx')
        bring(a)
        a.wait_for_url('**/app')
        a.get_by_text('Във фонд „Ремонт“').wait_for()

        # Бележки с код за печат
        a.locator('nav .more button').click()
        a.get_by_role('link', name='Съседи').click()
        a.get_by_role('heading', name='Съседи с профил').wait_for()
        a.get_by_text('0 от 14 имота').wait_for()
        ok('без поща поканите по имейл казват защо', a.get_by_text('Пощата на сградата още не е настроена').count() == 1)
        a.evaluate('window.print = () => {}')
        with a.expect_response(lambda r: r.url.endswith('/notes')) as got:
            a.get_by_role('button', name='Направи и отпечатай').click()
        notes = got.value.json()['notes']
        a.wait_for_timeout(500)
        if SHOTS and ENGINE == 'chromium':
            SHOTS.mkdir(parents=True, exist_ok=True)
            a.pdf(path=SHOTS / 'belezhki.pdf', format='A4')
        ok('има бележка за всеки собственик', 1 < len(notes) <= 14 and all(re.fullmatch(r'[A-Z0-9]{4}-?[A-Z0-9]{4}', n['code']) for n in notes), notes[:2])
        book = a.evaluate("async () => (await (await own('/api/books')).json())[0].id")
        units = a.evaluate("async (id) => { const b = await (await own('/api/books/' + id)).json(); return Object.fromEntries((b.entries ?? b.book.entries).filter(e => e.op.t === 'put' && e.op.c === 'units').map(e => [e.op.r.number, e.op.r.id])); }", book)
        by = {n: next(x['code'] for x in notes if i in x['units']) for n, i in units.items()}

        # Съсед с бележка: телефон и ПИН
        c = person()
        c.goto(f"{URL}/login#k-{by['3'].replace('-', '')}")
        c.get_by_role('button', name='Да, това съм аз').wait_for()
        ok('кодът не остава в адреса и се вижда чий е имотът', '#' not in c.url and 'Апартамент 3, вх. Б. Вие ли сте?' in c.locator('h1').inner_text(), c.locator('h1').inner_text())
        shot(c, '1-belezhka')
        c.get_by_role('button', name='Искам да влизам с телефон и ПИН').click()
        c.get_by_label('Измислете ПИН').wait_for()
        ok('пита собственик или наемател е', c.get_by_label('Собственик').is_checked())
        c.get_by_label('Как се казвате').fill('Петя Измислена')
        c.get_by_label('Телефон').fill('0888 000 111')
        c.get_by_label('Измислете ПИН').fill('1234')
        c.get_by_role('button', name='Влез').click()
        c.get_by_role('alert').wait_for()
        ok('лесен ПИН не минава', 'ПИН' in c.get_by_role('alert').inner_text(), c.get_by_role('alert').inner_text())
        c.get_by_label('Измислете ПИН').fill('4826')
        c.get_by_role('button', name='Влез').click()
        c.get_by_role('heading', name='Вашите лични данни').wait_for()
        shot(c, '2-lichni-danni')
        c.get_by_role('button', name='Разбрах').click()
        c.locator('.sum').wait_for()
        ok('съседът е при своята сметка', c.url.endswith('/home') and 'Ап. 3' in c.locator('.sum').inner_text(), (c.url, c.locator('.sum').inner_text()))
        shot(c, '3-moyata-smetka')
        seen = json.dumps(c.evaluate("async (id) => (await fetch('/api/home/' + id)).json()", book), ensure_ascii=False)
        ok('съседът не получава чужди имена и телефони', 'example.com' not in seen and 'phone' not in seen and len(re.findall('"contact"', seen)) <= 1, seen[:300])
        ok('книгата на домоуправителя е затворена за него', c.evaluate("async (id) => (await own('/api/books/' + id)).status", book) in (403, 404))
        c.get_by_role('button', name='Входът').click()
        c.get_by_text('В касата на входа').wait_for()
        c.locator('article.rep').wait_for()
        ok('другите имоти са без цвят', c.locator('.win.owes').count() + c.locator('.win.paid').count() <= 1, c.locator('.facade').first.inner_html()[:300])
        shot(c, '4-vhodat')

        # Поща на сградата и покана
        a.reload()
        a.get_by_role('button', name='Настрой пощата').click()
        ok('Gmail иска само адрес и парола', a.get_by_label('Пощенски сървър').count() == 0)
        a.get_by_role('button', name='Друг', exact=True).click()
        f = a.locator('form', has=a.get_by_label('Пощенски сървър'))
        f.get_by_label('Пощенски сървър').fill('127.0.0.1')
        f.get_by_label('Порт').fill(str(post.server_address[1]))
        f.get_by_label('Потребител').fill('vhod@example.com')
        f.get_by_label('Парола').fill('proba')
        f.get_by_role('button', name='Запази и прати пробен имейл').click()
        a.get_by_text('Пробният имейл отиде').wait_for()
        ok('пощата е настроена с пробен имейл', len(letter('maria@example.com')) > 20)
        shot(a, '5-sasedi')
        send = a.get_by_role('button', name=re.compile(r'Прати \d+ покан'))
        send.click()
        a.get_by_text(re.compile(r'Пратен[аи] (е|са) \d+ покан')).wait_for()
        time.sleep(1)
        who = [m for m in inbox if '/login#v-' in m['text']]
        ok('поканите са тръгнали', len(who) > 0, inbox[-1:])
        link = re.search(r'http\S+/login#v-\S+', who[0]['text'])[0]
        d = person()
        d.goto(link)
        d.get_by_role('heading', name='Влезте в домовата книга').wait_for()
        d.get_by_role('button', name='Влез').click()
        d.get_by_role('button', name='Разбрах').click()
        d.locator('.sum').wait_for()
        ok('с имейл се влиза без парола', d.url.endswith('/home'))

        # Допитване
        a.goto(URL + '/app/news')
        a.get_by_role('button', name='+ Допитване').click()
        a.get_by_label('Въпрос').fill('Да сменим ли входната врата?')
        a.get_by_label('Подробности').fill('С домофон и доводчик.')
        a.get_by_label('Колко ще струва').fill('950')
        before = len(inbox)
        a.get_by_role('button', name='Прати допитването').click()
        a.locator('article.poll').wait_for()
        ok('новината тръгва и по имейл', 'входната врата' in letter(who[0]['to'], 2))
        c.goto(URL + '/home')
        c.get_by_text('Дайте гласа си').click()
        c.get_by_role('button', name='Съгласен', exact=False).first.wait_for()
        shot(c, '6-dopitvane')
        c.locator('.choices .yes').click()
        c.locator('.choices .yes.on').wait_for()
        ok('гласът е записан, а резултатът чака края', c.get_by_text('Гласували 1 от').count() == 1 and c.get_by_text('Резултатът се вижда след края').count() == 1)
        c.locator('.choices .no').click()
        c.locator('.choices .no.on').wait_for()
        ok('гласът може да се смени', c.locator('.choices .on').count() == 1)
        shot(c, '7-glas')
        a.evaluate("dispatchEvent(new Event('focus'))")
        a.get_by_text('Гласували 1 от').wait_for()
        a.get_by_text('Гласове по имоти').click()
        ok('домоуправителят вижда гласа', a.locator('.votes .no').count() == 1)
        a.get_by_text('Впиши глас, даден').click()
        paper = a.locator('article.poll form')
        paper.get_by_label('Имот').select_option(units['5'])
        paper.get_by_role('button', name='Впиши').click()
        a.get_by_text('Гласували 2 от').wait_for()
        ok('глас на хартия се вписва', a.get_by_text('(вписан)').count() == 1)
        shot(a, '8-resheniya')
        if SHOTS and ENGINE == 'chromium':
            a.evaluate('window.print = () => {}')
            a.get_by_role('button', name='Протокол за печат').click()
            a.wait_for_timeout(300)
            a.pdf(path=SHOTS / 'protokol.pdf', format='A4')
            a.evaluate("dispatchEvent(new Event('afterprint'))")
            a.get_by_role('button', name='Лист за таблото').click()
            a.wait_for_timeout(300)
            a.pdf(path=SHOTS / 'tablo.pdf', format='A4')
            a.evaluate("dispatchEvent(new Event('afterprint'))")
        a.get_by_role('button', name='Запиши решение').click()
        a.get_by_label('Подробности').or_(a.get_by_label('Текст')).first.fill('Избрана е фирмата с най-ниска цена.')
        a.get_by_role('button', name='Запази', exact=True).click()
        a.get_by_role('heading', name='№ 1. Да сменим').wait_for()
        c.reload()
        c.get_by_role('button', name='Новини').click()
        c.get_by_text('№ 1. Да сменим').wait_for()
        ok('решението е при съседа', True)
        a.goto(URL + '/app/expenses')
        a.get_by_label('По решение').wait_for()
        ok('сметка може да се върже с решение', a.get_by_label('По решение').locator('option').count() == 2)

        # Общо събрание: съседът вижда поканата, щом е сложена на входа
        a.goto(URL + '/app/assembly')
        a.get_by_role('button', name='+ Общо събрание').click()
        a.get_by_label('Място').fill('пред входа')
        a.get_by_role('button', name='Отчет и бюджет').click()
        a.get_by_role('button', name='Избор на домоуправител').click()
        a.get_by_role('button', name='Запази', exact=True).click()
        a.get_by_role('button', name='Отбележи, че е сложена').click()
        a.get_by_text('Поканата е сложена на').wait_for()
        shot(a, '9-sabranie')
        c.goto(URL + '/home')
        c.get_by_role('button', name='Общо събрание:').click()
        c.get_by_text('1. ').or_(c.get_by_text('Избор на домоуправител')).first.wait_for()
        ok('съседът вижда поканата, частите си и колко гласа трябват', c.get_by_text('% от гласовете').count() >= 1 and c.get_by_text('повече от половината от всички').count() == 1, c.locator('article').first.inner_text())
        shot(c, '9-pokana')

        # Месечният отчет тръгва към съседите с приключването (RG-102)
        a.goto(URL + '/app/expenses')
        a.get_by_role('heading', name='Приключване на месеца').wait_for()
        a.locator('input[type=month]').first.fill('2026-10')
        ok('по начало отчетът се праща с приключването', a.get_by_label('После прати на съседите').is_checked())
        a.once('dialog', lambda x: x.accept())
        a.get_by_role('button', name='Приключи октомври 2026').click()
        a.get_by_text('с известие.').wait_for()
        for _ in range(50):
            if any('Отчет за октомври' in m['text'] for m in inbox):
                break
            a.wait_for_timeout(100)
        month = next((m for m in inbox if 'Отчет за октомври' in m['text']), {'text': '', 'to': ''})
        ok('в имейла е сметката на съседа и общото за входа', 'Вашата сметка' in month['text'] and 'В касата' in month['text'], month['text'][:300])
        a.goto(URL + '/app/report?m=2026-10')
        a.once('dialog', lambda x: x.dismiss())
        a.get_by_role('button', name='Прати на съседите').click()
        a.wait_for_timeout(300)
        again = [m for m in inbox if m['to'] == month['to'] and 'Отчет за октомври' in m['text']]
        ok('второ пращане пита', len(again) == 1, len(again))

        # Спешна обява и лист за таблото
        a.goto(URL + '/app/news')
        a.get_by_role('button', name='+ Обява').click()
        a.get_by_label('Заглавие').fill('Спряна е водата')
        a.get_by_label('Спешно: авария').check()
        a.get_by_role('button', name='Публикувай').click()
        a.get_by_role('heading', name='Спряна е водата').wait_for()
        c.goto(URL + '/home')
        c.locator('.alarm').wait_for()
        ok('спешната обява стои над всичко', 'Спешно: Спряна е водата' in c.locator('.alarm').inner_text())
        shot(c, '10-speshno')

        # Документ: споделеният се отваря от съседа
        a.goto(URL + '/app/documents')
        a.get_by_role('button', name='+ Документ').click()
        a.get_by_label('Заглавие').fill('Протокол от общо събрание')
        a.locator('form input[type=file]').set_input_files({'name': 'p.pdf', 'mimeType': 'application/pdf', 'buffer': b'%PDF-1.4 proba'})
        ok('протоколът е по начало за всички', a.get_by_label('Съседите го виждат').is_checked())
        a.get_by_role('button', name='Запази', exact=True).click()
        a.locator('article .files a').wait_for()
        shot(a, '11-dokumenti')
        c.goto(URL + '/home?t=docs')
        c.get_by_role('button', name='Протокол от общо събрание').click()
        file = c.locator('.files a')
        file.wait_for()
        got = c.evaluate("async (u) => { const r = await fetch(u); return [r.status, r.headers.get('content-type'), (await r.text()).slice(0, 5)]; }", file.get_attribute('href'))
        ok('съседът отваря протокола', got == [200, 'application/pdf', '%PDF-'], got)

        # Сигнал за повреда със снимка
        c.goto(URL + '/home?t=news')
        c.get_by_role('button', name='Съобщи за повреда').click()
        c.get_by_label('Какво не е наред').fill('Не свети на етаж 2')
        c.get_by_label('Подробности').fill('От вчера.')
        c.locator('form input[type=file]').set_input_files({'name': 'IMG_1.png', 'mimeType': 'image/png', 'buffer': c.screenshot()})
        shot(c, '12-signal')
        c.get_by_role('button', name='Прати сигнала').click()
        c.locator('article .files img').wait_for()
        ok('снимката се вижда', c.evaluate("() => { const i = document.querySelector('article .files img'); return i.decode().then(() => i.naturalWidth > 0); }"))
        a.goto(URL + '/app')
        a.get_by_text('Има 1 нов сигнал').click()
        a.get_by_role('heading', name='Не свети на етаж 2').wait_for()
        ok('домоуправителят вижда подробностите и имота', a.get_by_text('От вчера.').count() == 1 and a.get_by_text('ап. 3 (вх. Б)').count() == 1)
        a.get_by_role('button', name='В работа').click()
        a.get_by_label('Отговор').fill('Утре идва техник.')
        a.locator('article form button.primary').click()
        a.locator('ol').wait_for()
        shot(a, '13-signali')
        c.reload()
        c.get_by_role('button', name='Новини').click()
        c.get_by_text('Утре идва техник.').wait_for()
        ok('отговорът е при съседа', True)

        # Наемател: вижда, но не гласува
        a.goto(URL + '/app/neighbors')
        a.get_by_label('Какъв е: Петя Измислена').select_option('tenant')
        a.wait_for_timeout(400)
        rights = c.evaluate("async (id) => { const v = await (await fetch('/api/home/' + id)).json(); return v.votes; }", book)
        ok('наемателят не гласува', rights is False, rights)
        a.get_by_label('Какъв е: Петя Измислена').select_option('owner')
        a.wait_for_timeout(400)

        # Известие: service worker го показва
        if ENGINE == 'chromium':
            c.context.grant_permissions(['notifications'], origin=URL)
            c.evaluate('navigator.serviceWorker.ready.then(() => 1)')
            cdp = c.context.new_cdp_session(c)
            regs = []
            cdp.on('ServiceWorker.workerRegistrationUpdated', lambda e: regs.extend(e['registrations']))
            cdp.send('ServiceWorker.enable')
            c.wait_for_timeout(500)
            cdp.send('ServiceWorker.deliverPushMessage', {'origin': URL, 'registrationId': regs[0]['registrationId'], 'data': json.dumps({'title': 'Допитване: проба', 'body': 'Кажете до утре', 'url': '/home?t=news', 'tag': 'q1'})})
            c.wait_for_timeout(700)
            shown = c.evaluate("async () => (await (await navigator.serviceWorker.ready).getNotifications()).map(n => [n.title, n.body, n.data.url])")
            ok('известието се показва от телефона', shown == [['Допитване: проба', 'Кажете до утре', '/home?t=news']], shown)

        # Изход и пак вход с ПИН
        c.goto(URL + '/home')
        c.get_by_role('button', name='Изход').click()
        c.wait_for_url('**/login')
        c.get_by_label('Телефон').fill('+359 888 000 111')
        c.get_by_label('ПИН код').fill('0000')
        c.get_by_role('button', name='Влез').click()
        c.get_by_role('alert').wait_for()
        shot(c, '9-vhod')
        c.get_by_label('ПИН код').fill('4826')
        c.get_by_role('button', name='Влез').click()
        c.locator('.sum').wait_for()
        ok('влиза се с телефон и ПИН', c.url.endswith('/home'))
        c.goto(URL + '/')
        c.wait_for_url('**/home')
        ok('началната страница води съседа при сметката му', True)
        # Втори имот към същия профил
        c.goto(f"{URL}/login#k-{by['4'].replace('-', '')}")
        c.get_by_role('button', name='Добави имота').click()
        c.locator('.sum').wait_for()
        ok('втора бележка добавя имот', 'Ап. 3 (вх. Б), Ап. 4 (вх. Б)' in c.locator('.sum').inner_text(), c.locator('.sum').inner_text())

        # Всички екрани във всички размери
        for name, (w, h, font) in SIZES.items():
            for who_, page, paths in (('съсед', c, ('/home', '/home?t=house', '/home?t=news', '/home?t=docs')), ('домоуправител', a, ('/app/neighbors', '/app/news', '/app/documents', '/app/issues', '/app/settings'))):
                page.set_viewport_size({'width': w, 'height': h})
                for path in paths:
                    page.goto(URL + path)
                    page.wait_for_load_state('networkidle')
                    if font != 100:
                        page.add_style_tag(content=f':root {{ font-size: {font}% }}')
                    if path == '/home':
                        page.get_by_role('button', name='Профил').click()
                    done[0] = f'отворен {w} {path}'
                    bad = page.evaluate(CHECK)
                    ok(f'{name} {w}: {who_} {path}', not bad, bad)
                    if (w, font) == (390, 100):
                        bad = page.evaluate(CONTRAST)
                        ok(f'{who_} {path} се чете', not bad, bad)
                    if w in (320, 768) or font != 100:
                        shot(page, f'{w}-{font}{path.replace("/", "_").replace("?", "-")}')

        # Спрян достъп и изтрит профил
        a.goto(URL + '/app/neighbors')
        a.once('dialog', lambda x: x.accept())
        a.locator('tr', has_text='Петя Измислена').first.get_by_role('button', name='Спри достъпа').click()
        a.wait_for_timeout(500)
        ok('спряният достъп спира веднага', c.evaluate("async (id) => (await (await fetch('/api/home/' + id)).json()).book?.units.length", book) == 1)
        c.goto(URL + '/home')
        c.get_by_role('button', name='Профил').click()
        c.once('dialog', lambda x: x.accept())
        c.get_by_role('button', name='Изтрий профила ми').click()
        c.wait_for_url('**/login')
        ok('съседът сам изтрива профила си', c.evaluate("async () => (await fetch('/api/home')).status") == 401)
        ok('гласът остава в книгата', a.evaluate("async (id) => JSON.stringify(await (await own('/api/books/' + id)).json()).includes('\"choice\":\"no\"')", book))
        ok('няма грешки в страницата', not errors, errors[:3])
        browser.close()
except Exception as e:
    github('Съседите', f'{type(e).__name__}, ред {[f.lineno for f in traceback.extract_tb(e.__traceback__) if "e2e-neighbors" in f.filename]}: {e}')
    raise
finally:
    proc.kill()
    post.shutdown()

print(f'\nГрешни: {len(failed)}')
sys.exit(1 if failed else 0)
