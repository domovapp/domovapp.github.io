#!/usr/bin/env python3
"""Чисто начало на Domovapp Server: празен сървър → файл → проверка → сграда → всичко се изтрива → същият файл пак → съсед с телефон.

    npm run build:server && python3 scripts/e2e-start.py [папка за снимки] [файл.xlsx]

Без файл е попълненият пример с измислени данни. С друг файл не се отпечатва нищо от него и не се правят снимки.
"""
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

from screens import CHECK, catch, children, watch
OWN = "window.own = (u, o = {}) => fetch(u, { ...o, headers: { 'x-domovapp-format': '99', ...o.headers } })"  # заявка като от приложението

ROOT = Path(__file__).resolve().parent.parent
SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 and sys.argv[1] else None
EXAMPLE = ROOT / 'static/shablon/domovapp-primer-popalnen.xlsx'
FILE = Path(sys.argv[2]) if len(sys.argv) > 2 else EXAMPLE
OURS = FILE == EXAMPLE
PORT = 4183
URL = f'http://localhost:{PORT}'
PASS = 'дълга парола 1'
failed = []
watch(4)


def ok(name, cond, info=''):
    print(('✓ ' if cond else '✗ ') + name, '' if cond or not OURS else info, flush=True)
    if not cond:
        failed.append(name)


def shot(page, name):
    if SHOTS and OURS:
        SHOTS.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=SHOTS / f'c-{name}.png', full_page=True)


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
        browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        errors = []

        def person(w, h, **k):
            page = browser.new_context(viewport={'width': w, 'height': h}, locale='bg-BG', timezone_id='Europe/Sofia', **k).new_page()
            page.add_init_script(OWN)
            catch(page, errors)
            return page

        a = person(1366, 768)
        books = lambda: a.evaluate("async () => (await (await own('/api/books')).json()).map(b => b.id)")
        a.goto(URL)
        a.get_by_label('Код от сървъра').fill(setup)
        a.get_by_label('Име', exact=True).fill('Администратор Измислен')
        a.get_by_label('Имейл').fill('admin@example.com')
        a.get_by_label('Нова парола').fill(PASS)
        a.get_by_role('button', name='Създай профила').click()
        a.get_by_role('button', name='Изход').wait_for()

        def bring(first):
            """От празния първи екран до готовата сграда. Връща сборовете и крайната сметка на всеки имот, както ги показва проверката."""
            a.goto(URL + '/start?all')
            a.get_by_role('link', name='Внеси данни').wait_for()
            ok('първият екран е чист', a.locator('.books').count() == 0 and a.locator('.notice.err').count() == 0)
            a.get_by_role('link', name='Внеси данни').click()
            a.get_by_role('link', name='Excel шаблон на Domovapp').click()
            a.wait_for_load_state('networkidle')
            a.locator('input[type=file]').set_input_files(str(FILE))
            a.get_by_role('heading', name='Проверете данните').wait_for()
            a.wait_for_timeout(300)
            ok('не пита за сграда, която я няма', a.get_by_text('Къде да влязат данните?').count() == 0)
            ok('няма грешки за поправяне', a.locator('.review .notice.err').count() == 0)
            bad = a.evaluate(CHECK)
            ok('екранът за проверка стои добре', not bad, bad)
            sums = a.locator('.review dl').inner_text()
            ends = a.locator('.rows .r').evaluate_all("l => Object.fromEntries(l.map(e => [e.querySelector('.who strong').textContent, e.querySelector('.sum .num').textContent]))")
            for tab in ('Имоти', 'Сметки', 'Плащания'):
                a.get_by_role('tab', name=tab).click()
                a.locator('.done input').check()
            shot(a, f'{first}-proverka')
            a.get_by_role('button', name='Продължи', exact=True).click()
            a.get_by_role('heading', name='Постройте сградата').wait_for()
            ok('пита какво виждат съседите', a.get_by_label('Не, всеки вижда само своята сметка').is_checked())
            if first == '1':
                a.get_by_label('Да, само номерата').check()
                a.get_by_label('Телефон, на който съседите').fill('0888 000 777')
                a.get_by_label('Телефон, на който съседите').press('Tab')
            bad = a.evaluate(CHECK)
            ok('екранът за сградата стои добре', not bad, bad)
            ok('преди „Създай“ на сървъра няма нищо', not books())
            shot(a, f'{first}-sgrada')
            a.get_by_role('button', name=re.compile('^Създай сградата')).click()
            a.wait_for_url('**/app')
            a.locator('.facade').first.wait_for()
            ok('сградата е една', len(books()) == 1)
            cash = re.search(r'Каса сега\s+(\S+ €)', sums)[1]
            ok('касата на таблото е тази от проверката', cash.replace('\xa0', ' ') in a.inner_text('main, body').replace('\xa0', ' '), cash)
            return sums, ends

        def notes():
            a.goto(URL + '/app/neighbors')
            a.get_by_role('heading', name='Съседи с профил').wait_for()
            a.evaluate('window.print = () => {}')
            with a.expect_response(lambda r: r.url.endswith('/notes')) as got:
                a.get_by_role('button', name='Направи и отпечатай').click()
            return got.value.json()['notes']

        def names():
            """Номер на записа → „Ап. 5, вх. А“, както в проверката."""
            raw = a.evaluate("async () => { const id = (await (await own('/api/books')).json())[0].id; return (await own('/api/books/' + id)).json(); }")
            ops = [e['op'] for e in raw.get('entries') or raw['book']['entries']]
            ent = {o['r']['id']: o['r']['name'] for o in ops if o['t'] == 'put' and o['c'] == 'entrances'}
            return {o['r']['id']: (o['r']['number'], ent[o['r']['entranceId']]) for o in ops if o['t'] == 'put' and o['c'] == 'units'}

        def enter(c, note, pin):
            c.goto(f"{URL}/login#k-{note['code'].replace('-', '')}")
            c.get_by_role('button', name='Искам да влизам с телефон и ПИН').click()
            c.get_by_label('Измислете ПИН').wait_for()
            c.get_by_label('Как се казвате').fill('Съсед Измислен')
            c.get_by_label('Телефон').fill('0888 000 222')
            c.get_by_label('Измислете ПИН').fill(pin)
            c.get_by_role('button', name='Влез').click()
            c.get_by_role('heading', name='Вашите лични данни').or_(c.locator('.sum')).first.wait_for()
            if c.get_by_role('button', name='Разбрах').count():
                c.get_by_role('button', name='Разбрах').click()
            c.locator('.sum').wait_for()

        def same(c, note, ends):
            """Сметката на телефона на съседа е тази от проверката."""
            (no, ent), = [names()[i] for i in note['units']]
            hits = [v for k, v in ends.items() if re.search(rf'(^|\s){re.escape(no)}(, вх\. {re.escape(ent)})?$', k)]
            flat = lambda s: re.sub(r'[\s\xa0]', '', s)
            seen = flat(c.locator('.sum').inner_text())
            return len(hits) == 1 and flat(hits[0]).lstrip('+-−') in seen, (hits, seen)

        # ── Първо внасяне ──
        s1, e1 = bring('1')
        first = books()[0]
        one = next(n for n in notes() if len(n['units']) == 1)
        phone = dict(has_touch=True, is_mobile=True)
        c = person(390, 844, **phone)
        enter(c, one, '4826')
        good, info = same(c, one, e1)
        ok('съседът вижда на телефона сметката от проверката', good, info)
        bad = c.evaluate(CHECK)
        ok('екранът на съседа стои добре', not bad, bad)
        ok('телефонът от създаването е бутон при съседа', c.get_by_role('link', name='Обади се на домоуправителя').get_attribute('href') == 'tel:0888000777')
        shot(c, '1-sased')

        # ── Всичко се изтрива ──
        a.goto(URL + '/app/settings')
        a.on('dialog', lambda d: d.accept('ИЗТРИЙ'))
        a.get_by_role('button', name='Изтрий от сървъра').click()
        a.wait_for_url('**/start?all')
        ok('сградата е изтрита', books() == [])
        c.goto(URL + '/home')
        c.wait_for_timeout(600)
        ok('съседът вече не я вижда', c.locator('.sum').count() == 0)
        shot(c, '2-bez-sgrada')

        # ── Същият файл пак ──
        s2, e2 = bring('2')
        ok('сградата е нова, а сметките са същите до цент', books() != [first] and s1 == s2 and e1 == e2, (s1, s2))
        a.goto(URL + '/start?all')
        a.locator('.books li').first.wait_for()
        ok('в списъка е само една сграда', a.locator('.books li').count() == 1)
        two = next(n for n in notes() if n['units'] and len(n['units']) == 1)
        d = person(390, 844, **phone)
        enter(d, two, '4826')
        good, info = same(d, two, e2)
        ok('новата бележка отваря новата сграда със същия телефон', good, info)
        shot(d, '3-sased')

        # Същият файл в готовата сграда не добавя нищо
        a.goto(URL + '/import/excel?into=1')
        a.wait_for_load_state('networkidle')
        a.locator('input[type=file]').set_input_files(str(FILE))
        a.get_by_role('button', name='Продължи', exact=True).click()
        ok('трето внасяне в нея не повтаря нищо', a.get_by_text('Всичко от файла вече е в сградата').is_visible())

        # Недовършен преглед не остава за следващия на този компютър
        a.goto(URL + '/start?all')
        a.get_by_role('button', name='Изход').click()
        a.wait_for_url('**/login')
        ok('след изход от прегледа не остава нищо', a.evaluate("Object.keys(sessionStorage).filter(k => k.startsWith('domovapp-vnasyane')).length") == 0)
        ok('няма грешки в страниците', not errors, errors)
        browser.close()
finally:
    proc.kill()

print(f'\n{len(failed)} неуспешни' if failed else '\nВсичко мина')
sys.stdout.flush()
os._exit(1 if failed else 0)
