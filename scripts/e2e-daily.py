#!/usr/bin/env python3
"""Какво още търси съседът (RG-133…RG-138): документите, важните телефони, как се плаща, данните му, календарът и Viber.

    npm run build:server && python3 scripts/e2e-daily.py [chromium|webkit] [папка за снимки]
"""
import json
import os
import re
import sqlite3
import subprocess
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

from screens import CHECK, CONTRAST, SIZES, bring, catch, children, entered, face, profile, watch
OWN = "window.own = (u, o = {}) => fetch(u, { ...o, headers: { 'x-domovapp-format': '99', ...o.headers } })"  # заявка като от приложението

ROOT = Path(__file__).resolve().parent.parent
ENGINE = sys.argv[1] if len(sys.argv) > 1 else 'chromium'
SHOTS = Path(sys.argv[2]) if len(sys.argv) > 2 else None
PORT = 4187
URL = f'http://localhost:{PORT}'
PASS = 'дълга парола 1'
failed = []
watch(6)


def ok(name, cond, info=''):
    print(('✓ ' if cond else '✗ ') + name, '' if cond else info, flush=True)
    if not cond:
        failed.append(name)


def shot(page, name):
    if SHOTS:
        SHOTS.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=SHOTS / f'{name}.png', full_page=True)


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
            return page

        a = person(1200, 900)
        a.goto(URL + '/login')
        a.get_by_label('Код от сървъра').fill(setup)
        a.get_by_label('Име', exact=True).fill('Мария Примерова')
        a.get_by_label('Имейл').fill('maria@example.com')
        a.get_by_label('Нова парола').fill(PASS)
        a.get_by_role('button', name='Създай профила').click()
        entered(a)
        a.goto(URL + '/import/excel')
        a.locator('input[type=file]').set_input_files(ROOT / 'static/shablon/domovapp-primer-popalnen.xlsx')
        bring(a)
        a.wait_for_url('**/app')
        a.get_by_text('Във фонд „Ремонт“').wait_for()
        book = a.evaluate("async () => (await (await own('/api/books')).json())[0].id")
        raw = a.evaluate("async (id) => (await (await own('/api/books/' + id)).json())", book)
        ops = [e['op'] for e in raw.get('entries') or raw['book']['entries']]
        # Апартамент с плащане, собственик само на него: така има и разписка.
        flats = [o['r'] for o in ops if o['t'] == 'put' and o['c'] == 'units' and o['r']['kind'] == 'apartment' and not o['r'].get('owner')]
        paid = {o['r']['unitId'] for o in ops if o['t'] == 'put' and o['c'] == 'payments'}
        unit = next(u['id'] for u in flats if u['id'] in paid and u.get('residents', 0) > 0)

        # Важните телефони и кой вдига (RG-134)
        a.goto(URL + '/app/neighbors')
        a.get_by_role('button', name='+ Асансьор, авария').click()
        a.get_by_label('Телефон 1').fill('асансьорната')
        a.get_by_role('button', name='Запази телефоните').click()
        ok('думи не стават телефон', a.get_by_text('Проверете телефона за „Асансьор, авария“').wait_for() is None)
        a.get_by_label('Телефон 1').fill('0888 000 911')
        a.get_by_label('Бележка, напр. денонощно 1').fill('денонощно')
        a.get_by_role('button', name='+ ВиК, авария').click()
        a.get_by_label('Телефон 2').fill('02 000 00 00')
        a.get_by_role('button', name='Запази телефоните').click()
        a.get_by_text('Телефоните са запазени').wait_for()
        phone = a.get_by_label('Телефон, на който съседите')
        phone.fill('0888 000 555')
        phone.blur()
        name = a.get_by_label('Име, което съседите виждат')
        name.fill('Мария')
        name.blur()
        a.wait_for_timeout(500)
        shot(a, 'd1-telefoni')
        text = a.evaluate("async (id) => JSON.stringify((await (await own('/api/books/' + id)).json()).entries ?? '')", book)
        ok('телефоните и името не са в историята', '000 911' not in text and '000 555' not in text)

        # Документи: кои видове са за всички (RG-133)
        a.goto(URL + '/app/documents')
        a.get_by_text('Кои документи виждат съседите').click()
        ok('протоколи, правилник, договори и фактури са за всички, писмата не', [a.locator('.kinds').get_by_label(x, exact=True).is_checked() for x in ('Протокол', 'Правилник', 'Договор', 'Фактура или бележка', 'Писмо')] == [True, True, True, True, False])

        def doc(kind, title, date, shared=None):
            a.get_by_role('button', name='+ Документ').click()
            a.locator('form').get_by_label('Вид').select_option(kind)
            a.get_by_label('Заглавие').fill(title)
            a.get_by_label('Дата на документа').fill(date)
            a.locator('form input[type=file]').set_input_files({'name': 'd.pdf', 'mimeType': 'application/pdf', 'buffer': b'%PDF-1.4 ' + title.encode()})
            if shared is not None:
                a.get_by_label('Съседите го виждат').set_checked(shared)
            on = a.get_by_label('Съседите го виждат').is_checked()
            a.get_by_role('button', name='Запази', exact=True).click()
            a.get_by_role('heading', name=title).wait_for()
            return on

        ok('договорът е по начало за всички', doc('contract', 'Договор за поддръжка на асансьора', '2026-10-02'))
        ok('писмото не е', not doc('letter', 'Писмо от застрахователя', '2026-11-03'))
        doc('invoice', 'Фактура за нова брава', '2026-11-20', False)
        a.get_by_text('Кои документи виждат съседите').click()
        ok('казва, че има скрит документ от видовете за всички', a.get_by_text('Един вече качен документ от тези видове е скрит').is_visible())
        shot(a, 'd2-dokumenti-upravitel')

        # Обява с ден: в календара и във Viber (RG-137, RG-138)
        a.goto(URL + '/app/news')
        a.get_by_role('button', name='+ Обява').click()
        a.get_by_label('Заглавие').fill('Спират водата')
        a.get_by_label('Текст').fill('Подменят щранга в мазето. Напълнете си вода за през деня и затворете крановете, преди да излезете. ' * 3)
        a.get_by_label('Ден на събитието').fill('2099-01-14')
        a.get_by_label('Час', exact=True).fill('09:00')
        ok('обявата важи до деня на събитието', a.get_by_label('Важи до').input_value() == '2099-01-14')
        a.get_by_role('button', name='Публикувай').click()
        a.get_by_role('heading', name='Спират водата').wait_for()
        google = a.get_by_role('link', name='Google').first.get_attribute('href')
        ok('връзката за Google е с българския час', 'dates=20990114T070000Z%2F20990114T080000Z' in google, google)
        with a.expect_download() as got:
            a.get_by_role('link', name='Apple и друг').first.click()
        ok('файлът за другите календари се сваля', 'SUMMARY:Спират водата' in Path(got.value.path()).read_text())
        shot(a, 'd3-obyava')
        # Браузърът без Viber чака отговор на своя въпрос и повече не приема натискания, затова е в отделен прозорец.
        w = a.context.new_page()
        w.add_init_script(OWN)
        w.goto(URL + '/app/news')
        w.locator('article', has_text='Спират водата').get_by_role('button', name='Във Viber').click()
        ok('дългата обява се съкращава и целият текст е копиран', w.get_by_text('влизат до 200 знака').wait_for() is None)
        w.close()

        # Съседът: телефоните, как се плаща
        code = a.evaluate("async ([id, u]) => (await (await own('/api/books/' + id + '/notes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ units: [u], temp: true }) })).json()).notes[0].code", [book, unit])
        c = person()
        c.goto(f"{URL}/login#k-{code.replace('-', '')}")
        c.get_by_role('button', name='Да, това съм аз').click()
        c.locator('.sum').wait_for()
        ok('без банкова сметка няма „Плати“, а пише на кого се плаща в брой', c.get_by_role('button', name='Плати', exact=True).count() == 0 and c.get_by_text('Плаща се в брой на домоуправителя (Мария)').count() >= 1)
        ok('бутонът за обаждане е с името', c.get_by_role('link', name='Обади се на домоуправителя (Мария)').get_attribute('href') == 'tel:0888000555')
        c.get_by_text('Важни телефони').click()
        lift = c.get_by_role('link', name='Асансьор, авария')
        ok('асансьорът се набира с едно натискане, а 112 е отгоре', lift.get_attribute('href') == 'tel:0888000911' and 'денонощно' in lift.inner_text() and c.locator('details ul a').first.get_attribute('href') == 'tel:112')
        shot(c, 'n1-smetka')

        # Документите при съседа
        c.get_by_role('button', name='Документи', exact=True).click()
        items = lambda: c.locator('li.card .head strong').all_inner_texts()
        c.locator('li.card').first.wait_for()
        ok('вижда договора и отчетите, а писмото и скритата фактура ги няма', 'Договор за поддръжка на асансьора' in items() and any(x.startswith('Отчет за') for x in items()) and not any('Писмо' in x or 'брава' in x for x in items()), items())
        shot(c, 'n2-dokumenti')
        c.get_by_label('Търсене, напр. асансьор').fill('асансьор')
        ok('търсенето намира договора', items() == ['Договор за поддръжка на асансьора'], items())
        c.get_by_role('button', name='Договор за поддръжка на асансьора').click()
        file = c.locator('.files a')
        file.wait_for()
        got = c.evaluate("async (u) => { const r = await fetch(u); return [r.status, r.headers.get('content-type')]; }", file.get_attribute('href'))
        ok('договорът се отваря', got == [200, 'application/pdf'], got)
        c.get_by_label('Търсене, напр. асансьор').fill('няма такова')
        ok('без резултат казва какво да се опита', c.get_by_text('Няма такъв документ').count() == 1)
        c.get_by_label('Търсене, напр. асансьор').fill('')
        c.get_by_role('button', name='Отчети', exact=True).click()
        c.get_by_role('button', name=re.compile(r'^Отчет за 2026 г\.')).click()
        c.get_by_text('В касата в края').first.wait_for()
        total = a.evaluate("async ([id, u]) => (await (await own('/api/books/' + id + '/asyear?u=' + u + '&y=2026')).json()).end.total", [book, unit])
        ok('годишният отчет е със сбора на домоуправителя', f'{total / 100:.2f}'.replace('.', ',') in c.locator('.sum').first.inner_text().replace('\xa0', '').replace(' ', ''), c.locator('.sum').first.inner_text())
        shot(c, 'n3-godishen')
        c.get_by_role('button', name=re.compile(r'^Отчет за ноември 2026')).click()
        c.locator('article.rep').wait_for()
        ok('месечният отчет се отваря на място', 'ноември 2026' in c.locator('article.rep').inner_text())
        c.get_by_role('button', name='Моите разписки').click()
        mine = items()
        ok('разписките му са тук', len(mine) > 0 and all(x.startswith('Разписка №') for x in mine), mine)
        c.locator('li.card .head').first.click()
        c.locator('.receipt').wait_for()
        ok('разписката е без реда за подпис', 'Получил' not in c.locator('.receipt').inner_text())
        shot(c, 'n4-razpiska')

        # Обявата с ден при съседа
        c.get_by_role('button', name='Новини', exact=True).click()
        c.get_by_text('14.01.2099 г. в 09:00 ч.').first.wait_for()
        href = c.get_by_role('link', name='Apple и друг').first.get_attribute('href')
        got = c.evaluate("async (u) => { const r = await fetch(u); return [r.status, r.headers.get('content-type'), (await r.text()).includes('DTSTART:20990114T070000Z')]; }", href)
        ok('събитието идва от сървъра като календар', got == [200, 'text/calendar; charset=utf-8', True], got)
        shot(c, 'n5-novini')

        # Значка за новото при съседа (RG-164): първия път нищо не е ново, после се вижда, докато се отвори разделът
        c.get_by_role('button', name='Сметка', exact=True).click()
        ok('няма значка за вече видяното', c.locator('nav .pin').count() == 0, c.locator('nav').inner_text())
        a.goto(URL + '/app/news')
        a.get_by_role('button', name='+ Обява').click()
        a.get_by_label('Заглавие').fill('Сменена крушка на входа')
        a.get_by_label('Текст').fill('Свети отново.')
        a.get_by_role('button', name='Публикувай').click()
        a.get_by_role('heading', name='Сменена крушка на входа').wait_for()
        c.goto(URL + '/home')
        news = c.get_by_role('button', name='Новини (едно ново)')
        news.wait_for()
        shot(c, 'n5-znachka')
        news.click()
        c.get_by_role('heading', name='Сменена крушка на входа').wait_for()
        c.get_by_role('button', name='Новини', exact=True).wait_for()
        c.reload()
        c.get_by_role('button', name='Сметка', exact=True).wait_for()
        c.wait_for_timeout(500)
        ok('след отварянето значката я няма, и след презареждане', c.locator('nav .pin').count() == 0, c.locator('nav').inner_text())

        # Променени данни (RG-135)
        c.get_by_role('button', name='Сметка', exact=True).click()
        c.get_by_role('button', name='Има промяна').click()
        form = c.locator('form')
        was = form.get_by_label('Живущи').input_value()
        form.get_by_label('Живущи').fill(str(int(was) + 1))
        form.get_by_label('Нов телефон за връзка').fill('0888 000 333')
        form.get_by_label('Бележка').fill('Пристигна бебе')
        shot(c, 'n6-promyana')
        form.get_by_role('button', name='Прати на домоуправителя').click()
        c.get_by_text('Чака домоуправителя').wait_for()
        a.goto(URL + '/app')
        a.get_by_role('button', name='Още (чака').wait_for()
        a.get_by_role('button', name='Още (чака').click()
        ok('RG-162: значката е и до „Съседи“ в менюто', a.get_by_role('link', name='Съседи (чака едно нещо)').count() == 1, a.locator('header nav').inner_text())
        shot(a, 'd4-znachka')
        a.keyboard.press('Escape')
        a.goto(URL + '/start?all')
        a.locator('.books .pin').wait_for()
        ok('и до името на сградата в „Всички сгради“', a.locator('.books .pin').inner_text().startswith('1'), a.locator('.books').inner_text())
        shot(a, 'd4-sgradi')
        a.goto(URL + '/app')
        a.get_by_text('Един съсед чака да одобрите').click()
        a.get_by_role('heading', name='Съсед иска промяна').wait_for()
        ok('домоуправителят вижда старото и новото', f'{was} → {int(was) + 1}' in a.locator('#iskania').inner_text() and '→ 0888 000 333' in a.locator('#iskania').inner_text(), a.locator('#iskania').inner_text())
        shot(a, 'd4-iskane')
        a.get_by_role('button', name='Одобри').click()
        a.locator('#iskania').wait_for(state='detached')
        ok('и се маха, щом няма какво да чака', a.locator('header nav .pin').count() == 0, a.locator('header nav').inner_text())
        c.reload()
        c.get_by_text('Домоуправителят прие промяната').wait_for()
        ok('новият брой е при съседа', f'Живущи: {int(was) + 1}' in c.locator('body').inner_text())

        # Чужди опити за вход (RG-163): редове в лога, все едно някой е пробвал от друг адрес
        db = sqlite3.connect(Path(env['DATA_DIR']) / 'domovapp.db', timeout=10)
        for minute in (10, 11, 12):
            at = a.evaluate(f'() => new Date(Date.now() - {minute} * 60000).toISOString()')
            db.execute("INSERT INTO log (at, kind, text, ip) VALUES (?, 'refused', 'Неуспешен вход с maria@example.com', '203.0.113.7')", (at,))
        db.commit()
        db.close()
        a.goto(URL + '/app')
        a.get_by_role('button', name=re.compile(r'^Профил: .*\(ча')).wait_for()
        ok('RG-163: на кръгчето свети червена удивителна', a.locator('.me .dot.bad').inner_text() == '!', a.locator('.me').inner_text())
        profile(a)
        shot(a, 'd5-parola')
        ok('в менюто пише до „Парола“ какво е', profile(a, '(3 грешни опита за вход от непознато място)').count() == 1, profile(a).inner_text())
        profile(a, 'Парола').click()
        a.get_by_text('3 пъти някой е опитал да влезе').wait_for()
        a.wait_for_timeout(300)
        bad = a.evaluate(CHECK)
        ok('RG-163: червената значка казва кога и колко пъти, и всичко се чете', not bad, bad)
        shot(a, 'd5-parola-otvorena')
        a.get_by_role('button', name='Аз бях').click()
        a.get_by_role('button', name='Затвори').click()
        a.locator('dialog').wait_for(state='detached')
        a.reload()
        entered(a)
        a.wait_for_timeout(600)
        ok('„Аз бях“ я маха и след презареждане', a.locator('.me .dot.bad').count() == 0 and '(3 грешни' not in profile(a).inner_text(), profile(a).inner_text())
        a.keyboard.press('Escape')
        a.locator('.sheet').wait_for(state='detached')
        ok('Esc затваря менюто и връща на кръгчето', a.evaluate("document.activeElement?.classList.contains('face')"))
        # Отвореното меню на всички размери и двете менюта едно до друго (RG-166)
        for name, (w, h, scale) in SIZES.items():
            a.set_viewport_size({'width': w, 'height': h})
            a.goto(URL + '/app')
            entered(a)
            a.evaluate(f"document.documentElement.style.fontSize = '{scale}%'")
            profile(a)
            a.wait_for_timeout(250)
            box = a.locator('.sheet').bounding_box()
            bad = a.evaluate(CHECK)
            ok(f'{name}: менюто се побира', not bad and box['x'] >= 0 and box['x'] + box['width'] <= w + 1 and box['y'] + box['height'] <= h + 1, (box, bad))
            if name in ('iPhone', 'компютър'):
                bad = a.evaluate(CONTRAST)
                ok(f'{name}: в менюто всичко се чете', not bad, bad)
                shot(a, f'd6-menu-{w}')
            if w <= 640:
                a.mouse.click(w / 2, 6)  # потъмненото отгоре
                a.locator('.sheet').wait_for(state='detached')
            elif w < 1080:
                a.keyboard.press('Escape')  # на таблет менюто застава над реда с „Още“
            before = a.locator('nav').bounding_box()
            a.get_by_role('button', name=re.compile('^Още')).click()
            a.locator('.menu').wait_for()
            ok(f'{name}: горният ред не мърда, когато се отвори „Още“', a.locator('nav').bounding_box() == before, (before, a.locator('nav').bounding_box()))
            ok(f'{name}: отворено е само едното меню', a.locator('.sheet').count() == 0)
            a.wait_for_timeout(200)
            box = a.locator('.menu').bounding_box()
            ok(f'{name}: „Още“ се побира', box['x'] >= 0 and box['x'] + box['width'] <= w + 1 and (w > 640 or box['y'] + box['height'] <= h + 1), box)
            if name in ('iPhone', 'компютър'):
                shot(a, f'd6-oshte-{w}')

        # С банкова сметка „Плати“ излиза сам (RG-136)
        a.goto(URL + '/app/settings')
        a.get_by_role('button', name='Включи модула').click()
        f = a.locator('form', has=a.get_by_label('IBAN'))
        f.get_by_label('IBAN').fill('BG80BNBG96611020345678')
        f.get_by_label('Титуляр').fill('Вход Измислен')
        f.locator('button.primary').first.click()
        a.wait_for_timeout(800)
        month = a.evaluate("() => new Date().toISOString().slice(0, 7)")
        a.evaluate("""async ([id, month]) => {
          const b = await (await own('/api/books/' + id)).json();
          const list = b.entries ?? b.book.entries;
          const cat = list.find(e => e.op.t === 'put' && e.op.c === 'categories' && !e.op.r.onlyUnits).op.r.id;
          const r = await own('/api/books/' + id + '/ops', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ rev: b.rev, n: list.length, items: [{ op: { t: 'put', c: 'expenses', r: { id: 'x-proba', month, categoryId: cat, amount: 500000, scope: { level: 'all' }, paid: { from: 'cash' } } }, text: 'Разход' }] }) });
          const j = await r.json(); if (!r.ok || j.error) throw new Error(JSON.stringify(j));
        }""", [book, month])
        c.reload()
        c.get_by_role('button', name='Плати', exact=True).click()
        c.get_by_text('BG80 BNBG 9661 1020 3456 78').wait_for()
        ok('с банкова сметка има „Плати“ с данните за превода', c.get_by_text('Плаща се в брой').count() == 0 and c.get_by_role('button', name='Копирай: IBAN').count() == 1)
        c.wait_for_timeout(500)
        shot(c, 'n7-plati')

        # „Виж както съседа“ е със същите раздели, но само гледа
        a.goto(f'{URL}/home?as={book}&u={unit}')
        a.get_by_role('button', name='Документи', exact=True).click()
        a.get_by_role('button', name=re.compile(r'^Отчет за 2026 г\.')).click()
        a.get_by_text('В касата в края').first.wait_for()
        a.get_by_role('button', name='Сметка', exact=True).click()
        ok('както съседа: няма „Има промяна“', a.get_by_role('button', name='Има промяна').count() == 0 and a.get_by_role('heading', name='Данни за имота').count() == 1)

        for name, (w, h, font) in SIZES.items():
            for who, page, paths in (('съсед', c, ('/home', '/home?t=docs', '/home?t=news')), ('домоуправител', a, ('/app/neighbors', '/app/documents', '/app/news', '/app/report'))):
                page.set_viewport_size({'width': w, 'height': h})
                for path in paths:
                    page.goto(URL + path)
                    page.wait_for_load_state('networkidle')
                    if font != 100:
                        page.add_style_tag(content=f':root {{ font-size: {font}% }}')
                    if path == '/home':
                        page.get_by_text('Важни телефони').click()
                        page.get_by_role('button', name='Има промяна').click()
                    if path == '/home?t=docs':
                        page.get_by_role('button', name=re.compile(r'^Отчет за 2026 г\.')).click()
                        page.get_by_text('По месеци').click()
                    bad = page.evaluate(CHECK)
                    ok(f'{name} {w}: {who} {path}', not bad, bad)
                    if SHOTS and (w == 320 or font != 100) and who == 'съсед':
                        shot(page, f'{w}-{font}{path.replace("/", "_").replace("?", "-")}')
        ok('няма грешки в страницата', not errors, errors[:3])
        browser.close()
finally:
    proc.terminate()
print(f'\nГрешни: {len(failed)}')
sys.exit(1 if failed else 0)
