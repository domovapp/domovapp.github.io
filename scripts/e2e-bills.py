#!/usr/bin/env python3
"""Сметки от доставчици по пощата (RG-139…RG-141): домоуправителят настройва пощата, идва фактура, той я записва, съседът я вижда.

Пощата е измислена и е тук, в проверката: един SMTP и един IMAP сървър.

    npm run build:server && python3 scripts/e2e-bills.py [chromium|webkit] [папка за снимки]
"""
import os
import re
import socketserver
import subprocess
import sys
import tempfile
import threading
from email.message import EmailMessage
from email.utils import format_datetime
from datetime import datetime, timezone
from pathlib import Path

from playwright.sync_api import sync_playwright

from screens import CHECK, SIZES, bring, catch, children, watch
OWN = "window.own = (u, o = {}) => fetch(u, { ...o, headers: { 'x-domovapp-format': '99', ...o.headers } })"  # заявка като от приложението

ROOT = Path(__file__).resolve().parent.parent
ENGINE = sys.argv[1] if len(sys.argv) > 1 else 'chromium'
SHOTS = Path(sys.argv[2]) if len(sys.argv) > 2 else None
PORT = 4188
URL = f'http://localhost:{PORT}'
PASS = 'дълга парола 1'
PDF = (ROOT / 'server/fixtures/faktura.pdf').read_bytes()
failed = []
watch(6)


def ok(name, cond, info=''):
    print(('✓ ' if cond else '✗ ') + name, '' if cond else info, flush=True)
    if not cond:
        failed.append(name)


def shot(page, name, full=True):
    if SHOTS:
        SHOTS.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=SHOTS / f'{name}.png', full_page=full)


box = []
commands = []


def put(subject, text, pdf=None, auth=None, sender='faktura@asansyori.example.com'):
    m = EmailMessage()
    if auth:
        m['Authentication-Results'] = f'mx.example.com; {auth}'
    m['From'] = f'Асансьори Пример <{sender}>'
    m['Subject'] = subject
    m['Date'] = format_datetime(datetime.now(timezone.utc))
    m['Message-ID'] = f'<{len(box)}@asansyori.example.com>'
    m.set_content(text)
    if pdf:
        m.add_attachment(pdf, maintype='application', subtype='pdf', filename='Фактура.pdf')
    box.append((sender, m.as_bytes().replace(b'\r\n', b'\n').replace(b'\n', b'\r\n')))


class Smtp(socketserver.StreamRequestHandler):
    def handle(self):
        say = lambda s: self.wfile.write(s.encode() + b'\r\n')
        say('220 proba')
        while line := self.rfile.readline().decode().strip():
            if line.startswith('EHLO'):
                say('250-proba\r\n250 AUTH PLAIN')
            elif line.startswith('AUTH'):
                say('235 ok')
            elif line == 'DATA':
                say('354 go')
                while self.rfile.readline() != b'.\r\n':
                    pass
                say('250 ok')
            elif line == 'QUIT':
                return
            else:
                say('250 ok')


class Imap(socketserver.StreamRequestHandler):
    def handle(self):
        say = lambda s: self.wfile.write(s.encode() + b'\r\n')
        say('* OK proba')
        while line := self.rfile.readline().decode().strip():
            tag, _, what = line.partition(' ')
            commands.append(what)
            if m := re.match(r'UID SEARCH UID (\d+):\* SINCE \S+ FROM "(.*)"', what):
                say('* SEARCH' + ''.join(f' {i}' for i, (who, _) in enumerate(box, 1) if i >= int(m[1]) and m[2] in who))
            elif m := re.match(r'UID FETCH (\d+) \((RFC822\.SIZE|BODY\.PEEK\[\])\)', what):
                raw = box[int(m[1]) - 1][1]
                if m[2] == 'RFC822.SIZE':
                    say(f'* 1 FETCH (UID {m[1]} RFC822.SIZE {len(raw)})')
                else:
                    self.wfile.write(f'* 1 FETCH (UID {m[1]} BODY[] {{{len(raw)}}}\r\n'.encode() + raw + b')\r\n')
            say(f'{tag} OK')
            if what == 'LOGOUT':
                return


def serve(handler):
    s = socketserver.ThreadingTCPServer(('127.0.0.1', 0), handler)
    s.daemon_threads = True
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return s.server_address[1]


smtp, imap = serve(Smtp), serve(Imap)
env = {**os.environ, 'PORT': str(PORT), 'DATA_DIR': tempfile.mkdtemp()}
proc = subprocess.Popen(['node', '--disable-warning=ExperimentalWarning', 'server/main.ts'], cwd=ROOT, env=env, stdout=subprocess.PIPE, text=True)
children.append(proc)
out = ''
while 'Код:' not in out:
    line = proc.stdout.readline()
    assert line, 'Сървърът не тръгна:\n' + out
    out += line
setup = re.search(r'Код: (\S+)', out)[1]
chrome = '/usr/bin/google-chrome'

try:
    with sync_playwright() as p:
        browser = getattr(p, ENGINE).launch(**({'executable_path': chrome} if ENGINE == 'chromium' and os.path.exists(chrome) else {}), **({'args': ['--no-sandbox']} if ENGINE == 'chromium' else {}))
        errors = []

        def person(w=390, h=844):
            page = browser.new_context(viewport={'width': w, 'height': h}, locale='bg-BG', timezone_id='Europe/Sofia', accept_downloads=True).new_page()
            page.add_init_script(OWN)
            catch(page, errors)
            page.on('dialog', lambda d: d.accept())
            return page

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
        book = a.evaluate("async () => (await (await own('/api/books')).json())[0].id")

        # Без поща екранът води към нея
        a.goto(URL + '/app/expenses')
        card = a.locator('#poshta')
        card.get_by_role('link', name='Към пощата').click()
        a.get_by_role('button', name='Настрой пощата').click()
        a.get_by_role('button', name='Друг', exact=True).click()
        a.get_by_label('Пощенски сървър (SMTP)').fill('127.0.0.1')
        a.get_by_label('Порт').fill(str(smtp))
        a.get_by_label('Потребител').fill('vhod@example.com')
        a.get_by_label('Парола', exact=True).fill('tajna')
        a.get_by_label('Адрес на подателя, ако е друг').fill('vhod@example.com')
        a.get_by_role('button', name='Запази и прати пробен имейл').click()
        a.get_by_text('Работи. Пробният имейл отиде').wait_for()

        # Доставчик: първо грешен порт, после верен
        put('Фактура за м. 11.2026', 'Здравейте, изпращаме ви фактурата.', PDF, 'dkim=pass header.i=@asansyori.example.com')
        put('Здравей', 'Лично писмо, общо 99,00 €', sender='priyatel@example.net')
        a.goto(URL + '/app/expenses')
        ok('без доставчици се обяснява какво е', card.get_by_text('Препращат ли ви доставчиците фактури').wait_for() is None)
        card.get_by_role('button', name='+ Доставчик').click()
        card.get_by_label('Имейл, от който идват сметките').fill('faktura@asansyori.example.com')
        card.get_by_label('Категория').select_option(label='Поддръжка на асансьора')
        card.get_by_label('Порт').fill('9')
        # Цяла снимка на превъртяна страница обърква следващото натискане в Chrome.
        shot(a, 'p1-dostavchik', full=False)
        card.get_by_role('button', name='Запази').click()
        ok('непознат сървър: казва кой не отговаря', card.get_by_text('Пощата не може да се чете през 127.0.0.1').wait_for() is None)
        card.get_by_label('Порт').fill(str(imap))
        card.get_by_role('button', name='Запази').click()
        first = card.locator('article')
        first.get_by_role('heading', name='Фактура за м. 11.2026').wait_for()
        ok('само писмото на доставчика', first.count() == 1 and not card.get_by_text('Лично писмо').count())
        ok('сумата и номерът са попълнени', first.get_by_label('Сума (€)').input_value() == '52,50' and first.get_by_label('№ на фактурата').input_value() == '0000001234', first.inner_text())
        ok('категорията е на доставчика', first.get_by_label('Категория').locator('option:checked').inner_text() == 'Поддръжка на асансьора')
        ok('файлът се отваря', a.request.get(URL + first.get_by_role('link', name='PDF').get_attribute('href')).body() == PDF)
        shot(a, 'p2-predlozhenie')
        a.goto(URL + '/app')
        a.get_by_role('link', name='Сметки (чака едно нещо)').wait_for()
        a.get_by_role('link', name='По пощата дойде сметка от доставчик').click()
        first.wait_for()
        ok('таблото води до сметката', a.url.endswith('/app/expenses#poshta'))

        # Записва я за месеца и тя чака плащане; съседите виждат фактурата
        month = first.get_by_label('За месец').input_value()
        before = a.evaluate("async (id) => (await (await own('/api/books/' + id)).json()).entries.length", book)
        first.get_by_role('button', name='Запиши сметката').click()
        card.get_by_text('Записана: Поддръжка на асансьора').wait_for()
        ok('списъкът е празен', card.locator('article').count() == 0)
        ok('RG-162: и значката до „Сметки“ я няма', a.locator('header nav .pin').count() == 0, a.locator('header nav').inner_text())
        a.get_by_role('heading', name=re.compile('Чака плащане')).wait_for()
        entries = a.evaluate("async (id) => (await (await own('/api/books/' + id)).json()).entries", book)[before:]
        x = next(e['op']['r'] for e in entries if e['op'].get('c') == 'expenses')
        d = next(e['op']['r'] for e in entries if e['op'].get('c') == 'docs')
        ok('в книгата: сума, номер, месец, неплатена', (x['amount'], x['doc'], x['month'], x.get('unpaid')) == (5250, '0000001234', month, True), x)
        ok('фактурата е към сметката и е за всички', d['expense'] == x['id'] and d.get('shared') is True, d)
        ok('имейлът на доставчика не е в историята', 'asansyori' not in str(entries))
        a.reload()
        card.get_by_text('Няма нови сметки.').wait_for()

        # Измамно писмо: непотвърден подател, друга банкова сметка, вече записан номер
        put('Фактура за м. 12.2026', 'Фактура № 0000001234. Сума за плащане: 52,50 €. IBAN BG80 BNBG 9661 1020 3456 78', auth='dkim=fail; dmarc=fail')
        a.wait_for_timeout(5200)
        card.get_by_role('button', name='Провери пощата сега').click()
        first.get_by_text('Пощата не потвърди').wait_for()
        ok('същият номер се вижда', first.get_by_text('Вече има сметка с № 0000001234').is_visible())
        ok('няма файл', first.get_by_text('В писмото няма файл').is_visible())
        shot(a, 'p3-preduprezhdenie')

        for name, (w, h, font) in SIZES.items():
            a.set_viewport_size({'width': w, 'height': h})
            a.goto(URL + '/app/expenses')
            first.wait_for()
            if font != 100:
                a.add_style_tag(content=f':root {{ font-size: {font}% }}')
            first.get_by_label('Вече е платена').check()
            card.get_by_text('Доставчици (1)').click()
            card.get_by_role('button', name='+ Доставчик').click()
            bad = a.evaluate(CHECK)
            ok(f'{name} {w}: сметки от пощата', not bad, bad)
            if w == 390 and font == 100:
                shot(a, 'p4-telefon')
        a.set_viewport_size({'width': 1200, 'height': 900})
        a.reload()
        first.get_by_role('button', name='Не е сметка').click()
        card.get_by_text('Няма нови сметки.').wait_for()

        # Махнат доставчик: пощата вече не се чете за него
        card.get_by_text('Доставчици (1)').click()
        card.get_by_role('button', name='Махни').click()
        card.get_by_text('Препращат ли ви доставчиците фактури').wait_for()
        n = len(commands)
        a.evaluate("async (id) => own('/api/books/' + id + '/billcheck', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })", book)
        ok('без доставчици пощата не се отваря', len(commands) == n)
        ok('в пощата нищо не е променено', all(re.match(r'LOGIN|EXAMINE|UID SEARCH|UID FETCH \d+ \((RFC822\.SIZE|BODY\.PEEK\[\])\)|LOGOUT', c) for c in commands))
        ok('няма грешки в страницата', not errors, errors[:3])
        browser.close()
finally:
    proc.terminate()
print(f'\nГрешни: {len(failed)}')
sys.exit(1 if failed else 0)
