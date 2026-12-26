#!/usr/bin/env python3
"""Всички екрани на всякакви устройства: нищо не излиза извън екрана и нищо не се застъпва.

    npm run build
    node node_modules/vite/bin/vite.js preview --port 4173 --strictPort   # в друг терминал
    python3 scripts/e2e-screens.py [chromium|webkit|firefox] [папка за снимки]

webkit е машината на Safari в iPhone и iPad. В GitHub се пуска при всяко качване (.github/workflows/screens.yml).
"""
import os
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

from screens import bring, catch, github, watch, CHECK, CONTRAST, SIZES

ENGINE = sys.argv[1] if len(sys.argv) > 1 else 'chromium'
SHOTS = Path(sys.argv[2]) if len(sys.argv) > 2 else None
ROOT = Path(__file__).resolve().parent.parent
URL = 'http://localhost:4173'
failed = []


def ok(name, cond, info=''):
    print(('✓ ' if cond else '✗ ') + name, '' if cond else info, flush=True)
    if not cond:
        github(name, info)
        failed.append(name)


with sync_playwright() as p:
    kind = getattr(p, ENGINE)
    chrome = '/usr/bin/google-chrome'
    browser = kind.launch(**({'executable_path': chrome, 'args': ['--no-sandbox']} if ENGINE == 'chromium' and os.path.exists(chrome) else {}))
    ctx = browser.new_context(viewport={'width': 1440, 'height': 900}, locale='bg-BG', timezone_id='Europe/Sofia')
    ctx.clock.set_fixed_time('2027-01-05T12:00:00+02:00')
    a = ctx.new_page()
    errors = []
    catch(a, errors)

    # Нов вход: етажи с различен брой и цвят на сградата (RG-64, RG-65)
    a.goto(URL + '/new')
    a.get_by_label('Име (как я наричате)').fill('бл. 9 (проба)')
    a.get_by_label('До номер').fill('18')
    group = a.get_by_role('group', name='имоти по етажи')
    for floor, n in ((1, 3), (2, 5), (5, 2)):
        group.get_by_label(f'ет. {floor}', exact=True).fill(str(n))
    ok('общият брой се смята от етажите', a.get_by_label('До номер').input_value() == str(3 + 5 + 4 + 4 + 2), a.get_by_label('До номер').input_value())
    rows = lambda: a.eval_on_selector_all('.facade .floor', 'l => l.map(f => f.querySelectorAll(".win").length)')
    ok('прегледът показва истинските етажи', rows() == [2, 4, 4, 5, 3], rows())
    a.get_by_text('Глина', exact=True).click()
    theme = lambda: a.evaluate('document.documentElement.dataset.theme || "aqua"')
    ok('цветът се вижда веднага', theme() == 'clay', theme())
    if SHOTS:
        SHOTS.mkdir(parents=True, exist_ok=True)
        a.screenshot(path=SHOTS / f'{ENGINE}-nov-vhod.png', full_page=True)
    a.get_by_role('button', name='Създай (18 имота)').click()
    a.wait_for_url('**/app/units')
    a.goto(URL + '/app')
    a.locator('.facade').wait_for()
    ok('таблото е с цвета на сградата', theme() == 'clay' and rows() == [2, 4, 4, 5, 3], (theme(), rows()))
    a.goto(URL + '/app/settings')
    a.get_by_text('Оранж', exact=True).click()
    a.wait_for_function('document.documentElement.dataset.theme === "orange"')
    a.get_by_role('button', name='Етажи', exact=True).click()
    a.get_by_label('ет. 5', exact=True).fill('3')
    ok('подреждането чака броят да излезе', a.get_by_role('button', name='Подреди').is_disabled() and a.get_by_text('С 1 повече').count() == 1)
    a.get_by_label('ет. 4', exact=True).fill('3')
    a.get_by_role('button', name='Подреди').click()
    a.get_by_role('button', name='Етажи', exact=True).wait_for()
    a.goto(URL + '/start')
    ok('извън книгата цветът е на Domovapp', theme() == 'aqua', theme())
    a.goto(URL + '/app')
    a.locator('.facade').wait_for()
    ok('етажите са преподредени, цветът е запазен', rows() == [3, 3, 4, 5, 3] and theme() == 'orange', (rows(), theme()))

    # Пълен пример, за да има дълги имена и суми
    a.goto(URL + '/import/excel')
    a.locator('input[type=file]').set_input_files(ROOT / 'static/shablon/domovapp-primer-popalnen.xlsx')
    a.get_by_role('radio', name='Нова етажна собственост').check()
    bring(a)
    a.wait_for_url('**/app')
    unit = a.evaluate("""async () => {
      const d = await new Promise(r => { const q = indexedDB.open('domovapp'); q.onsuccess = () => r(q.result); });
      const all = await new Promise(r => { const q = d.transaction('books').objectStore('books').getAll(); q.onsuccess = () => r(q.result); });
      return all.find(b => b.id === localStorage.getItem('domovapp.current')).entries.find(e => e.op.c === 'units').op.r.id;
    }""")
    pages = ['/', '/install#phone', '/setup#personal', '/download', '/install', '/setup', '/start', '/demo', '/new', '/import', '/import/ai', '/import/excel', '/import/other', '/app', '/app/units', f'/app/unit?id={unit}', '/app/expenses', '/app/payments', '/app/report', f'/app/report?unit={unit}', '/app/history', '/app/news', '/app/assembly', '/app/documents', '/app/issues', '/app/settings', '/app/table', '/app/table?v=units', '/app/table?v=records']
    for name, (w, h, font) in SIZES.items():
        a.set_viewport_size({'width': w, 'height': h})
        for path in pages:
            a.goto(URL + path)
            a.wait_for_load_state('networkidle')
            if font != 100:
                a.add_style_tag(content=f':root {{ font-size: {font}% }}')
            bad = a.evaluate(CHECK)
            clean = path.replace(unit, '…')
            ok(f'{name} {w}: {clean}', not bad, bad)
            if (w, font) in ((390, 100), (1440, 100)):
                bad = a.evaluate(CONTRAST)
                ok(f'{name} {w}: {clean} се чете', not bad, bad)
            if SHOTS and (w in (320, 768) or font != 100):
                a.screenshot(path=SHOTS / f'{ENGINE}-{w}-{font}{clean.replace("/", "_").replace("?", "-").replace("#", "-").replace("…", "x")}.png', full_page=True)
    # Всеки цвят на сградата се чете
    a.set_viewport_size({'width': 390, 'height': 844})
    for path in ('/app', '/app/units', f'/app/unit?id={unit}', '/app/expenses', '/app/news', '/app/settings', '/app/table'):
        a.goto(URL + path)
        a.wait_for_load_state('networkidle')
        for name in ('orange', 'clay', 'green', 'blue', 'pink'):
            a.evaluate('(x) => (document.documentElement.dataset.theme = x)', name)
            a.wait_for_timeout(250)
            bad = a.evaluate(CONTRAST)
            ok(f'{path.replace(unit, "…")} се чете в цвят {name}', not bad, bad)
    # Проверката преди внасяне: отворен файл, отворен ред, сметки, плащания и изграждането (RG-117, RG-120)
    for name, (w, h, font) in SIZES.items():
        a.set_viewport_size({'width': w, 'height': h})
        a.goto(URL + '/import/excel')
        a.wait_for_load_state('networkidle')
        a.locator('input[type=file]').set_input_files(ROOT / 'static/shablon/domovapp-primer-popalnen.xlsx')
        a.get_by_role('radio', name='Нова етажна собственост').check()
        if font != 100:
            a.add_style_tag(content=f':root {{ font-size: {font}% }}')

        def stage(what):
            bad = a.evaluate(CHECK)
            ok(f'{name} {w}: преглед на файл, {what}', not bad, bad)
            if (w, font) == (390, 100):
                bad = a.evaluate(CONTRAST)
                ok(f'{name} {w}: преглед на файл, {what} се чете', not bad, bad)
            if SHOTS:
                a.screenshot(path=SHOTS / f'{ENGINE}-{w}-{font}-pregled-{what}.png', full_page=True)

        for tab in ('Имоти', 'Сметки', 'Плащания'):
            a.get_by_role('tab', name=tab).click()
            row = a.locator('.rows .r').nth(2)
            row.locator('.sum, .wide-only .btn').locator('visible=true').first.click()
            if tab == 'Имоти':
                a.get_by_text('Махни излишното наведнъж').click()
                a.get_by_role('button', name='Сравни с моята таблица').click()
            stage(tab.lower())
        a.get_by_role('button', name='Продължи', exact=True).click()
        stage('изграждане')
        a.get_by_role('button', name='Друг файл').click()
    ok('няма грешки в страницата', not errors, errors[:3])
    browser.close()

print(f'\nГрешни: {len(failed)}')
sys.exit(1 if failed else 0)
