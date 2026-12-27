#!/usr/bin/env python3
"""Демото (RG-168): истинската програма с измислен вход, като домоуправител и като съсед, и нищо не остава на устройството.

    npm run build
    node node_modules/vite/bin/vite.js preview --port 4173 --strictPort   # в друг терминал
    python3 scripts/e2e-demo.py [chromium|webkit] [папка за снимки]
"""
import os
import re
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

from screens import CHECK, CONTRAST, SIZES, bring, catch, github, watch

ENGINE = sys.argv[1] if len(sys.argv) > 1 else 'chromium'
SHOTS = Path(sys.argv[2]) if len(sys.argv) > 2 else None
ROOT = Path(__file__).resolve().parent.parent
URL = 'http://localhost:4173'
failed = []
# Какво има на устройството: базите с броя на записите им и ключовете.
KEPT = """async () => {
  const out = { local: Object.keys(localStorage).sort(), dbs: {} };
  for (const { name } of await indexedDB.databases()) {
    const d = await new Promise(r => { const q = indexedDB.open(name); q.onsuccess = () => r(q.result); });
    for (const s of d.objectStoreNames) out.dbs[name] = await new Promise(r => { const q = d.transaction(s).objectStore(s).count(); q.onsuccess = () => r(q.result); });
    d.close();
  }
  return out;
}"""


PATHS = ('/app/units', '/app/expenses', '/app/payments', '/app/news', '/app/assembly', '/app/bank', '/app/documents', '/app/issues', '/app/report', '/app/table', '/app/history', '/app/settings')


def ok(name, cond, info=''):
    print(('✓ ' if cond else '✗ ') + name, '' if cond else info, flush=True)
    if not cond:
        github(name, info)
        failed.append(name)


watch(6)
with sync_playwright() as p:
    chrome = '/usr/bin/google-chrome'
    kind = getattr(p, ENGINE)
    browser = kind.launch(**({'executable_path': chrome, 'args': ['--no-sandbox']} if ENGINE == 'chromium' and os.path.exists(chrome) else {}))
    errors = []

    def tab(**kw):
        ctx = browser.new_context(**{'viewport': {'width': 1280, 'height': 900}, 'locale': 'bg-BG', **kw})
        a = ctx.new_page()
        catch(a, errors)
        return ctx, a

    def shot(a, name, **kw):
        if SHOTS:
            SHOTS.mkdir(exist_ok=True, parents=True)
            a.screenshot(path=SHOTS / f'demo-{name}.png', **kw)

    def win(a, no):
        return a.locator('.facade .win, .under .win').filter(has=a.locator('.no', has_text=re.compile(f'^{no}$')))

    # ── Домоуправителят ──
    ctx, a = tab()
    a.goto(URL + '/demo')
    a.wait_for_load_state('networkidle')
    ok('има два входа', a.locator('.door').count() == 2)
    before = a.evaluate(KEPT)
    a.locator('.door', has_text='Виж като домоуправител').click()
    a.wait_for_url('**/app?demo')
    a.locator('.facade').first.wait_for()
    ok('сградата е 20 апартамента, 2 магазина и 40 имота под земята', a.locator('.facade .win').count() == 22 and a.locator('.under .win').count() == 40, a.locator('.win').count())
    ok('пише, че е демо и че нищо не се записва', a.get_by_text('Демо с измислен вход. Нищо не се записва.').count() == 1)
    ok('има длъжници и един освободен', a.locator('.facade .win.owes').count() >= 3 and a.locator('.facade .win.exempt').count() == 1, a.locator('.facade .win.owes').count())
    ok('няма „Всички сгради“ и напомняне за архив', a.get_by_role('link', name='Всички сгради').count() == 0 and a.get_by_text('Данните са само в този браузър').count() == 0)
    shot(a, 'tablo', full_page=True)
    win(a, '8').click()
    ok('„Дължи“ е без минус и се казва веднъж', re.fullmatch(r'Дължи \d[\d\s]*,\d\d €', a.locator('.bal').first.inner_text().replace('\xa0', ' ')) is not None, a.locator('.bal').first.inner_text())
    for path in PATHS:
        a.goto(URL + path)
        a.locator('main .title, main h1').first.wait_for()
        a.wait_for_timeout(150)
        bad = a.evaluate(CHECK)
        ok(f'{path} работи и след презареждане', not bad and a.get_by_text('Демо с измислен вход').count() == 1, bad)
    ok('в „Настройки“ няма архив, внасяне и изтриване', a.get_by_role('button', name='Изтегли архив').count() == 0 and a.get_by_role('link', name='Внеси данни').count() == 0 and a.get_by_role('heading', name='Изтриване').count() == 0)

    # Плащане: прозорецът на ап. 8 светва
    a.goto(URL + '/app')
    a.get_by_role('link', name='Плащания').click()
    a.wait_for_url('**/app/payments')
    f = a.locator('form').first
    f.locator('option', has_text='Ап. 8').first.wait_for(state='attached')
    f.locator('select').first.select_option(label=next(x for x in f.locator('select').first.locator('option').all_inner_texts() if re.match(r'Ап\. 8\b', x)))
    f.get_by_label('Сума').first.fill('200')
    a.get_by_role('button', name='Запиши плащането').click()
    a.locator('main .notice', has_text='Плащане').or_(a.get_by_role('button', name='Отвори разписка № ')).first.wait_for()
    a.get_by_role('link', name='Табло').click()
    win(a, '8').wait_for()
    ok('записаното плащане се вижда веднага', 'paid' in win(a, '8').get_attribute('class'), win(a, '8').get_attribute('class'))

    # ── Съседът, на същата книга ──
    a.get_by_role('link', name='Виж като съсед').click()
    a.wait_for_url('**/demo/neighbor')
    c = a.frame_locator('iframe')
    c.locator('.sum').wait_for()
    ok('съседът от ап. 12 дължи', c.locator('.sum .big').inner_text().startswith('Дължите') and 'Ап. 12' in c.locator('.sum').inner_text(), c.locator('.sum').inner_text())
    ok('няма „Профил“, „Изход“ и „само в Server“', c.get_by_role('button', name='Изход').count() == 0 and c.get_by_text('Domovapp Server').count() == 0)
    ok('за живущите се пита само при апартамента, не при гаража и мазето', c.get_by_role('button', name='Има промяна').count() == 1 and c.get_by_role('heading', name='Данни за имота, Ап. 12').count() == 1)
    ok('„19:00 ч.“ не се къса на два реда', '19:00\u00a0ч.' in c.get_by_role('button', name=re.compile('^Общо събрание')).inner_text())
    a.wait_for_timeout(400)
    box = a.locator('.cols > .phone').bounding_box()
    ok('целият телефон се вижда наведнъж', box['y'] + box['height'] <= 900, box)
    shot(a, 'sased')
    c.get_by_role('button', name=re.compile('^Новини')).click()
    c.locator('.choices .yes').first.click()
    c.locator('.choices .yes.on').wait_for()
    c.get_by_role('button', name='Съобщи за повреда').click()
    c.get_by_label('Какво').first.fill('Звънецът не работи')
    c.locator('form button.primary').click()
    c.get_by_text('Звънецът не работи').wait_for()
    ok('гласува и съобщава за повреда', True)
    c.get_by_role('button', name='Документи').click()
    c.get_by_role('searchbox').or_(c.locator('input[type=search]')).first.fill('асансьор')
    c.get_by_text('Договор за поддръжка на асансьора').first.click()
    ok('намира договора с търсене, а файлът му се отваря', c.locator('.files a[href^="blob:"]').first.get_attribute('href') is not None)
    c.get_by_role('button', name='Входът').click()
    c.get_by_text('В касата на входа').wait_for()
    c.locator('article.rep').wait_for()
    ok('вижда касата и месечния отчет', True)
    a.get_by_role('button', name='Ап. 5, платил напред').click()
    a.frame_locator('iframe').get_by_text('Платено напред').first.wait_for()
    a.get_by_role('button', name='Ап. 11, наемател').click()
    c = a.frame_locator('iframe')
    c.get_by_text('Ап. 11').first.wait_for()
    c.get_by_role('button', name=re.compile('^Новини')).click()
    c.get_by_text('Да сложим ли камера').first.wait_for()
    ok('наемателят вижда допитването, но не гласува', c.locator('.choices').count() == 0)

    # ── Домоуправителят вижда каквото съседът е направил ──
    a.get_by_role('link', name='Виж като домоуправител').click()
    a.wait_for_url('**/app')
    a.get_by_text('Има 2 нови сигнала').wait_for()
    a.get_by_text('Има 2 нови сигнала').click()
    a.get_by_text('Звънецът не работи').first.wait_for()
    a.locator('.files img').first.wait_for()
    ok('сигналът от телефона е при домоуправителя, а до лампата има снимка', a.locator('.files img').first.evaluate('i => i.complete ? i.naturalWidth > 0 : new Promise(r => (i.onload = () => r(true)))'))

    # ── Отначало, презареждане, изход ──
    a.get_by_role('button', name='Започни отначало').click()
    a.get_by_text('Всичко е както в началото.').wait_for()
    a.get_by_text('Има 1 нов сигнал').wait_for()
    ok('„Започни отначало“ връща всичко', 'owes' in win(a, '8').get_attribute('class'), win(a, '8').get_attribute('class'))
    after = a.evaluate(KEPT)
    ok('на устройството не остава нищо', after['dbs'] == before['dbs'] and [k for k in after['local'] if k not in before['local'] and 'view' not in k and 'izgled' not in k] == [], (before, after))
    a.get_by_role('link', name='Изход', exact=True).click()
    a.wait_for_url('**/demo')
    a.goto(URL + '/app')
    a.wait_for_url('**/start')
    ok('след изхода демото го няма', a.locator('.books li').count() == 0)

    # ── Който има своя книга, не я губи и не я смесва ──
    a.goto(URL + '/import/excel')
    a.locator('input[type=file]').set_input_files(ROOT / 'static/shablon/domovapp-primer-popalnen.xlsx')
    bring(a)
    a.wait_for_url('**/app')
    a.locator('.facade').first.wait_for()
    a.wait_for_timeout(500)
    own = a.evaluate(KEPT)
    mine = a.locator('.brand .sub').inner_text()
    a.goto(URL + '/app?demo')
    a.get_by_text('Демо с измислен вход').wait_for()
    a.get_by_role('link', name='Сметки').click()
    a.locator('form.add').wait_for()
    a.locator('form.add').get_by_label('Категория').select_option(label='Други')
    a.get_by_label('Сума').first.fill('60')
    a.get_by_role('button', name='Добави сметката').click()
    a.get_by_text(re.compile('Добавено')).wait_for()
    now = a.evaluate(KEPT)
    ok('записаното в демото не стига до книгите на човека', now['dbs'] == own['dbs'], (own, now))
    a.goto(URL + '/start')
    a.wait_for_url('**/app')
    a.locator('.facade').first.wait_for()
    ok('от „Старт“ се отваря неговата сграда, без лентата на демото', a.locator('.brand .sub').inner_text() == mine and a.get_by_text('Демо с измислен вход').count() == 0, (mine, a.locator('.brand .sub').inner_text()))
    ctx.close()

    # ── Всички размери ──
    ctx, a = tab()
    for name, (w, h, font) in SIZES.items():
        a.set_viewport_size({'width': w, 'height': h})
        for path in ('/demo', '/demo/neighbor', '/app?demo'):
            a.goto(URL + path)
            a.wait_for_load_state('networkidle')
            if path == '/demo/neighbor':
                a.frame_locator('iframe').locator('.sum').wait_for()
            if font != 100:
                a.add_style_tag(content=f':root {{ font-size: {font}% }}')
            a.wait_for_timeout(200)
            bad = a.evaluate(CHECK)
            ok(f'{name} {w}: {path}', not bad, bad)
            if (w, font) in ((390, 100), (1440, 100)):
                bad = a.evaluate(CONTRAST)
                ok(f'{name} {w}: {path} се чете', not bad, bad)
            shot(a, f'{w}-{font}{path.replace("/", "_").replace("?", "-")}')
        # Пълната сграда на телефон: собственик с няколко имота, значки в менюто, много редове
        for path in (*PATHS, '/app/report?unit=udemo12', '/app/unit?id=udemo12', '/app/table?v=units') if w < 640 else ():
            a.goto(URL + path)
            a.wait_for_load_state('networkidle')
            if font != 100:
                a.add_style_tag(content=f':root {{ font-size: {font}% }}')
            a.wait_for_timeout(120)
            bad = a.evaluate(CHECK)
            ok(f'{name} {w}: демото, {path}', not bad, bad)
    a.set_viewport_size({'width': 390, 'height': 844})
    a.goto(URL + '/demo/neighbor')
    a.frame_locator('iframe').locator('.sum').wait_for()
    box = a.locator('iframe').bounding_box()
    ok('на телефон програмата е на целия екран, без рамка', box['width'] == 390 and box['height'] > 760, box)
    a.get_by_label('Кой съсед').select_option('5')
    a.frame_locator('iframe').get_by_text('Платено напред').first.wait_for()
    ok('и там се сменя съседът', True)
    ctx.close()
    ok('няма грешки в конзолата', not errors, errors[:5])
    browser.close()

print(f'\n{"ИМА ПРОБЛЕМИ: " + str(len(failed)) if failed else "Всичко е наред"}')
sys.exit(1 if failed else 0)
