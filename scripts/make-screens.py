#!/usr/bin/env python3
"""Екранните снимки за сайта: истинската програма, с измислен вход (scripts/sample-year.ts).

    python3 scripts/make-screens.py [само имена, напр. windows phone-1]

Сам прави двата билда (Personal и Server), пуска ги, снима и записва static/brand/screen-*.webp.
Пуска се, когато екраните се променят видимо. Датата е в sample-year.ts (TODAY): Server брои допитванията
по истинския часовник, затова при снимане в друг месец тя се мести.
"""
import json
import os
import re
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
from pathlib import Path

from openpyxl import load_workbook
from PIL import Image
from playwright.sync_api import sync_playwright

from screens import entered

OWN = "window.own = (u, o = {}) => fetch(u, { ...o, headers: { 'x-domovapp-format': '99', ...o.headers } })"  # заявка като от приложението

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'static/brand'
ONLY = set(sys.argv[1:])
TMP = Path(tempfile.mkdtemp())
PORT = 4191
NOW = '2026-12-23T12:00:00+02:00'
PASS = 'дълга парола 1'
NODE = ['node', '--disable-warning=ExperimentalWarning']


class Pages(SimpleHTTPRequestHandler):
    def translate_path(self, path):
        p = super().translate_path(path.split('?')[0].split('#')[0])
        return p + '.html' if not p.endswith('/') and os.path.exists(p + '.html') else p

    def log_message(self, *_):
        pass


def build(mode):
    subprocess.run(['npm', 'run', mode], cwd=ROOT, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    shutil.copytree(ROOT / 'build', TMP / mode.replace(':', '-'))


def save(page, name, clip=None):
    if ONLY and name not in ONLY:
        return
    page.mouse.move(0, 0)
    page.wait_for_load_state('networkidle')
    page.wait_for_timeout(400)
    im = Image.open(BytesIO(page.screenshot(clip=clip))).convert('RGB')
    im.save(OUT / f'screen-{name}.webp', quality=82, method=6)
    print(f'screen-{name}.webp', im.size, f'{(OUT / f"screen-{name}.webp").stat().st_size // 1024} KB')


def part(page, name, what, height=None):
    """Само едно парче от екрана, за да се чете и когато снимката е малка."""
    if ONLY and name not in ONLY:
        return
    page.wait_for_timeout(400)
    im = Image.open(BytesIO(what.screenshot())).convert('RGB')
    im = im.crop((0, 0, im.width, min(im.height, int(height * 1.6)))) if height else im
    im.save(OUT / f'screen-{name}.webp', quality=84, method=6)
    print(f'screen-{name}.webp', im.size, f'{(OUT / f"screen-{name}.webp").stat().st_size // 1024} KB')


archive = TMP / 'primer.json'
archive.write_text(subprocess.run([*NODE, 'scripts/sample-year.ts'], cwd=ROOT, check=True, capture_output=True, text=True).stdout)
# Таблото е без последните два записа (сигнала и договора), за да се вижда сградата, а не бележките над нея.
calm = TMP / 'primer-tablo.json'
data = json.loads(archive.read_text())
data['book']['entries'] = data['book']['entries'][:-2]
calm.write_text(json.dumps(data))
# Попълненият пример с два реда, каквито се срещат в истинските таблици: сбор вместо имот и сбъркана запетая.
wrong = TMP / 'moyata-tablitsa.xlsx'
wb = load_workbook(ROOT / 'static/shablon/domovapp-primer-popalnen.xlsx')
row = next(r for r in wb['Разходи'].iter_rows(min_row=3) if r[0].value == '2026-12' and r[1].value == 'Почистване')
row[2].value = 240
units = wb['Обекти']
last = next(r for r in range(3, 200) if not any(c.value for c in units[r]))
for col, value in ((2, 'А'), (3, 'Общо'), (5, 1)):
    units.cell(last, col, value)
wb.save(wrong)
build('build:server')
build('build')
site = ThreadingHTTPServer(('localhost', 0), partial(Pages, directory=str(TMP / 'build')))
threading.Thread(target=site.serve_forever, daemon=True).start()
personal = f'http://localhost:{site.server_port}'

env = {**os.environ, 'PORT': str(PORT), 'PUBLIC_URL': 'https://vhod.example.com', 'DATA_DIR': str(TMP / 'data'), 'WEB_DIR': str(TMP / 'build-server')}
proc = subprocess.Popen([*NODE, 'server/main.ts'], cwd=ROOT, env=env, stdout=subprocess.PIPE, text=True)
server = f'http://localhost:{PORT}'
try:
    out = ''
    while 'Код:' not in out:
        line = proc.stdout.readline()
        assert line, 'Сървърът не тръгна:\n' + out
        out += line
    with sync_playwright() as p:
        chrome = '/usr/bin/google-chrome'
        args = {'executable_path': chrome} if os.path.exists(chrome) else {}
        # Български и в самия браузър: така полетата за дата не са на английски.
        browser = p.chromium.launch(args=['--no-sandbox', '--lang=bg'], env={**os.environ, 'LANGUAGE': 'bg'}, **args)

        def tab(w, h, scale):
            ctx = browser.new_context(viewport={'width': w, 'height': h}, device_scale_factor=scale, locale='bg-BG', timezone_id='Europe/Sofia')
            ctx.clock.set_fixed_time(NOW)
            ctx.add_init_script(OWN)
            return ctx.new_page()

        def restore(a, base, file=archive):
            a.goto(base + '/start?all')
            # Personal първо пита какво искате да направите (RG-107).
            first = a.get_by_role('button', name='Създай сграда')
            a.locator('input[type=file]').or_(first).first.wait_for(state='attached')
            if first.count():
                first.click()
            a.locator('input[type=file]').set_input_files(file)
            a.get_by_role('button', name='Възстанови и отвори').click()
            a.wait_for_url('**/app')
            a.locator('.facade').wait_for()

        # Personal на компютър
        a = tab(1200, 750, 1.6)
        restore(a, personal, calm)
        # Самата сграда, с гаражите и мазетата под земята
        part(a, 'house', a.locator('.block').first)
        a.locator('.facade .win', has_text='11').click()
        a.evaluate('scrollTo(0, 0)')
        save(a, 'windows')
        # Касата, дълговете и сметката на имота, едро
        a.set_viewport_size({'width': 1200, 'height': 1000})
        part(a, 'cash', a.locator('.card', has=a.locator('.acc')).locator('xpath=..'), 534)
        a = tab(1200, 750, 1.6)
        restore(a, personal)
        a.set_viewport_size({'width': 1200, 'height': 750})
        a.goto(personal + '/app/report')
        save(a, 'mac')
        part(a, 'report', a.locator('article.rep'), 620)
        a.goto(personal + '/app/table')
        save(a, 'linux')
        # Менюто със значките: какво чака и къде (RG-162)
        a.goto(personal + '/app')
        a.get_by_role('button', name='Още').click()
        a.locator('.menu').wait_for()
        a.set_viewport_size({'width': 1200, 'height': 750})
        save(a, 'pins', {'x': 604, 'y': 0, 'width': 580, 'height': 470})

        # Входът от демото: таблото на таблет и съседът на телефон (RG-168)
        a = tab(1180, 853, 1.39)
        a.goto(personal + '/app?demo')
        a.locator('.facade').wait_for()
        a.add_style_tag(content='.bar, .notice { display: none !important }')
        a.locator('.facade .win.owes').first.click()
        a.evaluate('scrollTo(0, 0)')
        save(a, 'tablet')
        a = tab(390, 826, 2)
        a.goto(personal + '/home?demo=12')
        a.locator('.sum').wait_for()
        save(a, 'demo-phone')

        # Проверката при внасяне: попълненият пример с два сбъркани реда
        a = tab(1200, 750, 1.6)
        a.goto(personal + '/import/excel')
        a.locator('input[type=file]').set_input_files(wrong)
        a.get_by_role('heading', name='Проверете данните').wait_for()
        save(a, 'check')

        # Server: домоуправителят
        a = tab(1200, 710, 1.6)
        a.goto(server + '/login')
        a.get_by_label('Код от сървъра').fill(re.search(r'Код: (\S+)', out)[1])
        a.get_by_label('Име', exact=True).fill('Мария Примерова')
        a.get_by_label('Имейл').fill('maria@example.com')
        a.get_by_label('Нова парола').fill(PASS)
        a.get_by_role('button', name='Създай профила').click()
        entered(a)
        # Втората защита вече е включена, както е редно: без код, защото входът вече е станал.
        with sqlite3.connect(TMP / 'data/domovapp.db', timeout=10) as db:
            db.execute("UPDATE users SET otp = 'JBSWY3DPEHPK3PXP'")
        restore(a, server)
        a.goto(server + '/app/neighbors')
        a.get_by_role('heading', name='Съседи с профил').wait_for()
        a.evaluate('window.print = () => {}')
        with a.expect_response(lambda r: r.url.endswith('/notes')) as got:
            a.get_by_role('button', name='Направи и отпечатай').click()
        notes = got.value.json()['notes']
        book = a.evaluate("async () => (await (await own('/api/books')).json())[0].id")
        units = a.evaluate("async (id) => { const b = await (await own('/api/books/' + id)).json(); return Object.fromEntries((b.entries ?? b.book.entries).filter(e => e.op.t === 'put' && e.op.c === 'units').map(e => [e.op.r.number, e.op.r.id])); }", book)
        code = next(x['code'] for x in notes if units['3'] in x['units'])
        later = a.get_by_role('button', name='По-късно')
        a.goto(server + '/app/news')
        a.locator('article.poll').wait_for()
        if later.count():
            later.click()
        save(a, 'nas')
        a.set_viewport_size({'width': 720, 'height': 900})
        part(a, 'poll', a.locator('article.poll').first)

        # Server: съседът от имот 3, на телефон
        # Колкото е екранът в рамката на сайта (Device.svelte), без лентата с часа.
        c = tab(390, 826, 2)
        c.goto(f"{server}/login#k-{code.replace('-', '')}")
        c.get_by_role('button', name='Да, това съм аз').click()
        c.locator('.sum').wait_for()
        save(c, 'phone-1')
        c.goto(server + '/home')
        c.get_by_text('Дайте гласа си').click()
        c.locator('.choices .yes').click()
        c.locator('.choices .yes.on').wait_for()
        save(c, 'phone-2')
        c.get_by_role('button', name='Входът').click()
        c.get_by_text('В касата на входа').wait_for()
        save(c, 'phone-3')
        c.goto(server + '/home?t=docs')
        c.locator('li.card').first.wait_for()
        save(c, 'phone-4')
        browser.close()
finally:
    proc.terminate()
    site.shutdown()
    shutil.rmtree(TMP, ignore_errors=True)
