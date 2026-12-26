#!/usr/bin/env python3
"""Общо събрание от поканата до съобщението за протокола (RG-90…RG-98), на телефон и на компютър.

    npm run build && node node_modules/vite/bin/vite.js preview --port 4173 --strictPort
    python3 scripts/e2e-meeting.py [chromium|webkit|firefox] [папка за снимки и PDF]

Данните са от попълнения пример и са измислени.
"""
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

from screens import bring, catch, github, watch, CHECK

ENGINE = sys.argv[1] if len(sys.argv) > 1 else 'chromium'
SHOTS = Path(sys.argv[2]) if len(sys.argv) > 2 else None
URL = 'http://localhost:4173'
ROOT = Path(__file__).resolve().parent.parent
failed = []
watch()


def ok(name, cond, info=''):
    print(('✓ ' if cond else '✗ ') + name, '' if cond else info, flush=True)
    if not cond:
        failed.append(name)
        github(name, info)


with sync_playwright() as p:
    kw = {'executable_path': '/usr/bin/google-chrome', 'args': ['--no-sandbox']} if ENGINE == 'chromium' and Path('/usr/bin/google-chrome').exists() else {}
    browser = getattr(p, ENGINE).launch(**kw)
    ctx = browser.new_context(viewport={'width': 390, 'height': 844}, locale='bg-BG', timezone_id='Europe/Sofia')
    ctx.clock.set_fixed_time('2027-01-05T18:10:00+02:00')
    ctx.add_init_script("window.print = () => { const b = document.getElementById('print'); window.papers = [...(window.papers || []), b.innerText]; window.paper = b.innerHTML; dispatchEvent(new Event('afterprint')); }")
    a = ctx.new_page()
    errors = []
    catch(a, errors)
    answers = []
    a.on('dialog', lambda d: d.accept(answers.pop(0) if answers and d.type == 'prompt' else ''))

    def shot(name):
        if SHOTS:
            SHOTS.mkdir(parents=True, exist_ok=True)
            a.screenshot(path=SHOTS / f'{name}.png', full_page=True)

    def fits(name):
        bad = a.evaluate(CHECK)
        ok(f'телефон: {name} се събира', not bad, bad)

    def paper(button, *must):
        n = a.evaluate('(window.papers || []).length')
        a.get_by_role('button', name=button, exact=True).click()
        a.wait_for_function(f'(window.papers || []).length > {n}')
        text = a.evaluate('window.papers.at(-1)')
        ok(f'за печат: {button}', all(m in text for m in must), text[:600])
        if SHOTS and ENGINE == 'chromium':
            q = ctx.new_page()
            q.goto(URL + '/app/assembly')
            q.evaluate("(h) => { const b = document.createElement('div'); b.id = 'print'; b.innerHTML = h; document.body.append(b); document.body.classList.add('printing'); }", a.evaluate('window.paper'))
            # Стиловете на документа идват от страницата, на която е правен.
            css = a.evaluate("[...document.styleSheets].map(s => { try { return [...s.cssRules].map(r => r.cssText).join('\\n'); } catch { return ''; } }).join('\\n')")
            q.add_style_tag(content=css)
            q.pdf(path=SHOTS / f'{button}.pdf', format='A4', prefer_css_page_size=True)
            q.close()
        return text

    a.goto(URL + '/import/excel')
    # Файл, избран преди страницата да е оживяла, се губи (хваща се на бавна машина).
    a.wait_for_load_state('networkidle')
    a.locator('input[type=file]').set_input_files(ROOT / 'static/shablon/domovapp-primer-popalnen.xlsx')
    bring(a)
    a.wait_for_url('**/app')

    # ── Поканата ──
    a.goto(URL + '/app/assembly')
    a.get_by_text('Още няма общи събрания').wait_for()
    a.get_by_role('button', name='+ Общо събрание').click()
    ok('предлага се работен ден поне 8 дни напред', a.get_by_label('Ден').input_value() == '2027-01-14', a.get_by_label('Ден').input_value())
    a.get_by_label('Място').fill('пред входа, партер')
    a.get_by_label('Имейл на домоуправителя').fill('vhod@example.com')
    a.get_by_role('button', name='Отчет и бюджет').click()
    a.get_by_role('button', name='Избор на домоуправител').click()
    a.get_by_role('button', name='+ Друга точка').click()
    third = a.locator('form .item').nth(2)
    third.get_by_label('Въпрос', exact=True).fill('Саниране на сградата')
    third.get_by_label('Какъв е въпросът').select_option('renovation')
    ok('казва колко гласа трябват', third.get_by_text('поне 51 % от всички идеални части').count() == 1)
    third.get_by_label('Проект за решение').fill('Сградата кандидатства за саниране.')
    a.get_by_label('Който не дойде').check()
    a.get_by_role('button', name='Разни').click()
    a.get_by_label('Ден').fill('2027-01-08')
    ok('казва, че поканата закъснява', a.get_by_text('няма 8 дни').count() == 1)
    a.get_by_label('Ден').fill('2027-03-03')
    ok('казва за празник', a.get_by_text('официален празник').count() == 1)
    a.get_by_label('Ден').fill('2027-01-14')
    shot('1-pokana')
    fits('поканата')
    a.get_by_role('button', name='Запази', exact=True).click()
    a.get_by_text('Сложете поканата на входа най-късно на 6.01.2027').wait_for()
    a.goto(URL + '/app')
    a.get_by_text('сложете поканата до 6.01.2027').click()
    ok('таблото напомня за поканата', True)
    paper('Покана', 'Покана за общо събрание', '14.01.2027', 'четвъртък', '19:00', 'Саниране на сградата', 'vhod@example.com', '26 %', 'чл. 17а')
    paper('Протокол, че е сложена', 'чл. 13, ал. 1')
    paper('Пълномощно', 'Упълномощител', 'Избор на домоуправител')
    a.get_by_role('button', name='Отбележи, че е сложена').click()
    a.get_by_text('Поканата е сложена на 5.01.2027').wait_for()
    ok('кой е дошъл се отбелязва в деня', a.get_by_text('Отбелязва се в деня на събранието').count() == 1)
    shot('2-slozhena')

    # ── Събранието ──
    ctx.clock.set_fixed_time('2027-01-14T19:05:00+02:00')
    a.reload()
    a.get_by_text('Представени 0 %').wait_for()
    rows = a.locator('li:has(.how)')
    ok('без кворум няма гласуване', a.get_by_role('heading', name='Гласуване').count() == 0)
    total = rows.count()
    for i in range(3):
        rows.nth(i).get_by_role('button', name='Тук', exact=True).click()
    ok('казва колко липсват до кворум', a.get_by_text('Трябват поне 51 %').count() == 1, a.locator('.bar').inner_text())
    ok('и какво става след час', a.get_by_text('до 20:00 ч. не дойдат').count() == 1)
    # Без кворум: за избора на домоуправител законът не го иска, за другите точки — да (RG-150)
    ok('казва по коя точка може да се гласува и без кворум', a.get_by_text('Без кворум може да се гласува само по: точка 2.').count() == 1, a.locator('.bar').inner_text())
    shot('3-bez-kvorum')
    fits('без кворум')
    a.get_by_role('button', name='Запази кой е дошъл').click()
    a.get_by_role('heading', name='Гласуване').wait_for()
    marks = [x.inner_text().split('\n')[-1] for x in a.locator('details:has(summary strong) > summary').all()]
    ok('точките без кворум са отбелязани', sum('няма кворум' in x for x in marks) == 2 and 'няма кворум' not in marks[1], marks)
    ok('списъкът на дошлите остава отворен', rows.first.is_visible())
    shot('3-glasuvane-bez-kvorum')
    fits('гласуване без кворум')
    for i in range(3, total - 3):
        if rows.nth(i).get_by_role('button', name='Тук', exact=True).get_attribute('aria-pressed') == 'false':
            rows.nth(i).get_by_role('button', name='Тук', exact=True).click()
    rows.nth(1).get_by_role('button', name='Пълномощник').click()
    rows.nth(1).get_by_label('Име на пълномощника').fill('Пълномощник Примеров')
    ok('има кворум', a.get_by_text('Има кворум').count() == 1, a.locator('.bar').inner_text())
    shot('4-kvorum')
    fits('кой е дошъл')
    a.get_by_role('button', name='Запази кой е дошъл').click()
    a.locator('summary .badge', has_text='няма кворум').first.wait_for(state='detached')
    ok('с кворум се гласува по всички точки', a.locator('summary .badge', has_text='няма кворум').count() == 0)

    def vote(n, change=None, decision=None):
        d = a.locator('details:has(summary strong)').nth(n - 1)
        if d.get_attribute('open') is None:
            d.locator('summary').first.click()
        if d.get_by_role('button', name='Всички са „за“').count():
            d.get_by_role('button', name='Всички са „за“').click()
        if change:
            change(d)
        if decision:
            d.get_by_label('Решението').fill(decision)
        a.get_by_role('button', name=f'Запази точка {n}').click()
        a.get_by_text('Записано.').wait_for()
        a.wait_for_timeout(150)

    vote(1)
    shot('5-glasuvane')
    fits('гласуването')
    vote(2, lambda d: d.get_by_role('button', name='Против').first.click(), 'Избира собственика на Апартамент 3 за домоуправител за 2 години.')
    vote(3, lambda d: [d.get_by_role('button', name='Против').nth(i).click() for i in range(5)])
    third = a.locator('details:has(summary strong)').nth(2)
    ok('санирането не събира гласовете', third.locator('summary .badge').inner_text() == 'Не се приема', third.locator('summary').first.inner_text())
    d = third
    if d.get_attribute('open') is None:
        d.locator('summary').first.click()
    d.get_by_text('Гласове с декларация').click()
    late = d.locator('details ul li')
    for i in range(late.count()):
        late.nth(i).get_by_role('button', name='За', exact=True).click()
    a.get_by_role('button', name='Запази точка 3').click()
    a.get_by_text('Записано.').wait_for()
    ok('с декларациите се приема', third.locator('summary .badge').inner_text() == 'Приема се', third.inner_text()[:300])
    fourth = a.locator('details:has(summary strong)').nth(3)
    if fourth.get_attribute('open') is None:
        fourth.locator('summary').first.click()
    ok('„Разни“ е без гласуване', fourth.get_by_role('button', name='Всички са „за“').count() == 0)
    fourth.get_by_label('Изказвания').fill('Госпожа Примерова помоли входът да се заключва.')
    a.get_by_role('button', name='Запази точка 4').click()
    a.get_by_text('Записано.').wait_for()

    # ── Протоколът ──
    a.get_by_label('Председател').fill('Председател Примеров')
    a.get_by_label('Протоколчик').fill('Протоколчик Примерова')
    ok('чакат се декларациите', a.get_by_text('Чакат се гласове с декларация до 21.01.2027').count() == 1)
    a.get_by_role('button', name='Протоколът е готов').click()
    a.get_by_role('button', name='Отбележи, че съобщението е сложено').wait_for()
    text = paper('Протокол от събранието', 'Председател Примеров', 'Пълномощник Примеров', 'Решението е прието', 'Гласували с декларация', 'чл. 17, ал. 2, т. 7', 'Госпожа Примерова')
    ok('в протокола имотите са с цели думи', 'Апартамент 1' in text and 'Ап. 1' not in text)
    paper('Съобщение за протокола', 'Решенията накратко', '7 дни')
    paper('Списък за подписи', 'Подпис')
    ok('напомня за вписване в общината', a.get_by_text('до 14.02.2027').count() == 1)
    a.get_by_role('button', name='Отбележи, че съобщението е сложено').click()
    a.get_by_text('Съобщението за протокола е сложено на').wait_for()
    shot('6-protokol')
    fits('протоколът')
    raw = a.evaluate("""async () => {
      const d = await new Promise(r => { const q = indexedDB.open('domovapp'); q.onsuccess = () => r(q.result); });
      const all = await new Promise(r => { const q = d.transaction('books').objectStore('books').getAll(); q.onsuccess = () => r(q.result); });
      const b = all.find(b => b.id === localStorage.getItem('domovapp.current'));
      return { log: JSON.stringify(b.entries), people: JSON.stringify(b.people) };
    }""")
    ok('имената не са в историята', not any(x in raw['log'] for x in ('Председател Примеров', 'Госпожа', 'vhod@')) and 'Госпожа' in raw['people'])
    a.goto(URL + '/app/news')
    a.get_by_role('heading', name='№ 3. Саниране').wait_for()
    ok('решенията са с номера', a.locator('h3', has_text='№').count() == 3, a.locator('h3').all_inner_texts())

    # Поправка: решенията се махат и се записват пак
    a.go_back()
    answers.append('грешно записан глас')
    a.get_by_role('button', name='Поправи протокола').click()
    a.get_by_role('button', name='Протоколът е готов').wait_for()
    a.goto(URL + '/app/news')
    ok('поправката маха решенията', a.get_by_text('Още няма записани решения').wait_for() is None)
    a.goto(URL + '/app/assembly')
    a.locator('a.one').click()
    a.set_viewport_size({'width': 1280, 'height': 900})
    a.get_by_role('heading', name='Гласуване').wait_for()
    shot('7-kompyutar')
    ok('няма грешки в страницата', not errors, errors[:3])
    browser.close()

print(f'\nГрешни: {len(failed)}')
sys.exit(1 if failed else 0)
