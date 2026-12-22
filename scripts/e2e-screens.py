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

ENGINE = sys.argv[1] if len(sys.argv) > 1 else 'chromium'
SHOTS = Path(sys.argv[2]) if len(sys.argv) > 2 else None
ROOT = Path(__file__).resolve().parent.parent
URL = 'http://localhost:4173'
SIZES = {
    'малък телефон': (320, 568, 100),
    'iPhone': (390, 844, 100),
    'Android': (412, 915, 100),
    'телефон с едър шрифт': (390, 844, 140),
    'таблет': (768, 1024, 100),
    'таблет настрани': (1024, 768, 100),
    'компютър': (1440, 900, 100),
}
# Елемент, който стърчи от екрана, без да е в кутия, която се плъзга. Кирилица в бутон не бива да се реже.
CHECK = """() => {
  const w = document.documentElement.clientWidth, bad = [];
  if (document.documentElement.scrollWidth > w) bad.push('страницата е ' + document.documentElement.scrollWidth + ' от ' + w);
  const scrolls = e => { for (let p = e.parentElement; p; p = p.parentElement) if (['auto', 'scroll', 'hidden', 'clip'].includes(getComputedStyle(p).overflowX)) return true; return false; };
  for (const e of document.querySelectorAll('button, a, input, select, h1, h2, h3, p, label, svg, .win, .card')) {
    const r = e.getBoundingClientRect();
    if (!r.width || e.closest('[hidden]') || getComputedStyle(e).position === 'absolute') continue;
    if ((r.right > w + 1 || r.left < -1) && !scrolls(e)) bad.push(e.tagName + ' „' + (e.innerText || e.name || '').slice(0, 30) + '“ до ' + Math.round(r.right));
    if ((e.tagName === 'BUTTON' || e.classList.contains('win')) && e.scrollWidth > e.clientWidth + 1) bad.push('срязан ' + e.tagName + ' „' + e.innerText.slice(0, 30) + '“');
  }
  // Прозорците на фасадата не се застъпват.
  const wins = [...document.querySelectorAll('.win')].map(e => e.getBoundingClientRect());
  for (let i = 1; i < wins.length; i++) { const a = wins[i - 1], b = wins[i]; if (a.right > b.left + 1 && b.right > a.left + 1 && a.bottom > b.top + 1 && b.bottom > a.top + 1) { bad.push('застъпени прозорци'); break; } }
  return bad.slice(0, 4);
}"""
failed = []


def ok(name, cond, info=''):
    print(('✓ ' if cond else '✗ ') + name, '' if cond else info)
    if not cond:
        failed.append(name)


with sync_playwright() as p:
    kind = getattr(p, ENGINE)
    chrome = '/usr/bin/google-chrome'
    browser = kind.launch(**({'executable_path': chrome, 'args': ['--no-sandbox']} if ENGINE == 'chromium' and os.path.exists(chrome) else {}))
    ctx = browser.new_context(viewport={'width': 1440, 'height': 900}, locale='bg-BG', timezone_id='Europe/Sofia')
    ctx.clock.set_fixed_time('2027-01-05T12:00:00+02:00')
    a = ctx.new_page()
    errors = []
    a.on('pageerror', lambda e: errors.append(str(e)))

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
    a.goto(URL + '/')
    ok('извън книгата цветът е на Domovapp', theme() == 'aqua', theme())
    a.goto(URL + '/app')
    a.locator('.facade').wait_for()
    ok('етажите са преподредени, цветът е запазен', rows() == [3, 3, 4, 5, 3] and theme() == 'orange', (rows(), theme()))

    # Пълен пример, за да има дълги имена и суми
    a.goto(URL + '/import/excel')
    a.locator('input[type=file]').set_input_files(ROOT / 'static/shablon/domovapp-primer-popalnen.xlsx')
    a.get_by_role('button', name='Внеси 14 имота').click()
    a.wait_for_url('**/app')
    unit = a.evaluate("""async () => {
      const d = await new Promise(r => { const q = indexedDB.open('domovapp'); q.onsuccess = () => r(q.result); });
      const all = await new Promise(r => { const q = d.transaction('books').objectStore('books').getAll(); q.onsuccess = () => r(q.result); });
      return all.find(b => b.id === localStorage.getItem('domovapp.current')).entries.find(e => e.op.c === 'units').op.r.id;
    }""")
    pages = ['/', '/demo', '/new', '/import', '/import/ai', '/import/excel', '/import/other', '/app', '/app/units', f'/app/unit?id={unit}', '/app/expenses', '/app/payments', '/app/report', f'/app/report?unit={unit}', '/app/history', '/app/settings', '/app/table', '/app/table?v=units', '/app/table?v=records']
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
            if SHOTS and (w in (320, 768) or font != 100):
                a.screenshot(path=SHOTS / f'{ENGINE}-{w}-{font}{clean.replace("/", "_").replace("?", "-").replace("…", "x")}.png', full_page=True)
    ok('няма грешки в страницата', not errors, errors[:3])
    browser.close()

print(f'\nГрешни: {len(failed)}')
sys.exit(1 if failed else 0)
