#!/usr/bin/env python3
"""Всички екрани на всякакви устройства: нищо не излиза извън екрана и нищо не се застъпва.

    npm run build
    node node_modules/vite/bin/vite.js preview --port 4173 --strictPort   # в друг терминал
    python3 scripts/e2e-screens.py [chromium|webkit|firefox] [папка за снимки]

webkit е машината на Safari в iPhone и iPad. В GitHub се пуска при всяко качване (.github/workflows/screens.yml).
"""
import json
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
    pages = ['/', '/features', '/download#phone', '/download#setup-personal', '/download', '/download#docker', '/demo', '/demo/neighbor', '/start', '/new', '/import', '/import/ai', '/import/excel', '/import/other', '/app', '/app/units', f'/app/unit?id={unit}', '/app/expenses', '/app/payments', '/app/report', f'/app/report?unit={unit}', '/app/history', '/app/news', '/app/assembly', '/app/documents', '/app/issues', '/app/settings', '/app/table', '/app/table?v=units', '/app/table?v=records']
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
    # Вход, внесен без етажи, с гаражи, паркоместа и мазета, записани на етаж 1 (RG-157…RG-160)
    unit = lambda n, kind='apartment': {'id': f'u{n}', 'entranceId': 'e', 'number': str(n), 'kind': kind, 'floor': 1, 'residents': 1, 'kidsUnder6': 0, 'pets': 0, 'occupancy': 'occupied', 'participates': kind == 'apartment', 'opening': -500 if n == 7 else 0}
    ops = [{'t': 'init', 'settings': {'name': 'Измислен вход 23', 'startMonth': '2026-01', 'openingCash': 0, 'fund': {'method': 'off', 'amount': 0}, 'minWage': {}}},
           {'t': 'put', 'c': 'buildings', 'r': {'id': 'b', 'name': 'Б'}}, {'t': 'put', 'c': 'entrances', 'r': {'id': 'e', 'buildingId': 'b', 'name': 'А'}}, {'t': 'put', 'c': 'categories', 'r': {'id': 'g', 'name': 'Ток гаражи', 'method': 'equal', 'onlyKinds': ['garage']}},
           *[{'t': 'put', 'c': 'units', 'r': unit(n)} for n in range(1, 30)], *[{'t': 'put', 'c': 'units', 'r': unit(f'{x}{n}', k)} for x, k in (('С', 'storage'), ('П', 'parking'), ('Г', 'garage')) for n in range(1, 13)],
           *[{'t': 'put', 'c': 'expenses', 'r': {'id': f'x{m}', 'month': f'2026-{m:02d}', 'categoryId': 'g', 'amount': 100, 'scope': {'level': 'all'}, 'paid': {'from': 'cash'}}} for m in range(1, 13)]]
    body = json.dumps({'format': 'domovapp', 'version': 12, 'exportedAt': '2026-12-02T10:00:00.000Z', 'book': {'id': 'ploska', 'name': 'Измислен вход 23', 'people': {}, 'entries': [{'n': n + 1, 'at': '2026-12-01T10:00:00.000Z', 'text': 'x', 'op': op} for n, op in enumerate(ops)]}})
    a.set_viewport_size({'width': 1440, 'height': 900})
    a.goto(URL + '/start?all')
    a.locator('input[type=file]').first.set_input_files({'name': 'x.json', 'mimeType': 'application/json', 'buffer': body.encode()})
    a.get_by_role('button', name='Възстанови и отвори').click()
    a.wait_for_url('**/app')
    a.locator('.facade').wait_for()
    top = lambda no: a.locator('.win', has=a.get_by_text(no, exact=True)).first.bounding_box()['y']
    ground = a.locator('.ground').bounding_box()['y']
    ok('RG-157: ап. 1 е най-долу, а ап. 29 — най-горе', top('29') < top('13') < top('1') < ground, (top('29'), top('13'), top('1'), ground))
    ok('RG-157: под земята са гаражите, паркоместата и мазетата, в този ред', ground < top('Г1') < top('П1') < top('С1') and a.locator('.lname').all_inner_texts() == ['Гаражи', 'Паркоместа', 'Мазета'], a.locator('.lname').all_inner_texts())
    ok('RG-160: дванайсет еднакви бележки са една', a.locator('.notice.warn li').count() == 1 and 'януари–декември 2026' in a.locator('.notice.warn li').inner_text(), a.locator('.notice.warn').all_inner_texts())
    a.get_by_role('button', name='Подреди по етажи').click()
    a.get_by_label('Колко етажа има?').fill('6')
    for n, x in zip((6, 5, 4, 3, 2, 1), (2, 5, 6, 6, 7, 3)):
        a.locator('.plan .floors label', has_text=f'ет. {n}').locator('input').fill(str(x))
    a.get_by_role('button', name='Подреди', exact=True).click()
    a.locator('.plan').wait_for(state='detached')
    ok('RG-159: етажите се подреждат от таблото, а гаражите не мърдат', rows() == [2, 5, 6, 6, 7, 3] and a.locator('.level').count() == 3 and a.get_by_text('етажите не са въведени').count() == 0, rows())
    for name, (w, h, font) in SIZES.items():
        a.set_viewport_size({'width': w, 'height': h})
        a.goto(URL + '/app')
        a.locator('.facade').wait_for()
        if font != 100:
            a.add_style_tag(content=f':root {{ font-size: {font}% }}')
        bad = a.evaluate(CHECK)
        ok(f'{name} {w}: сграда с подземие', not bad, bad)
        if (w, font) == (390, 100):
            two = [a.locator('.floor').nth(n).locator('.win').evaluate_all('l => new Set(l.map(e => Math.round(e.getBoundingClientRect().top))).size') for n in range(6)]
            ok('на телефон всеки етаж е на един ред', two == [1] * 6, two)
            for theme in ('aqua', 'orange', 'clay', 'green', 'blue', 'pink'):
                a.evaluate('(x) => (document.documentElement.dataset.theme = x)', theme)
                a.wait_for_timeout(250)
                bad = a.evaluate(CONTRAST)
                ok(f'подземието се чете в цвят {theme}', not bad, bad)
        if SHOTS:
            a.screenshot(path=SHOTS / f'{ENGINE}-{w}-{font}-podzemie.png', full_page=True)
    ok('няма грешки в страницата', not errors, errors[:3])
    browser.close()

print(f'\nГрешни: {len(failed)}')
sys.exit(1 if failed else 0)
