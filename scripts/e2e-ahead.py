#!/usr/bin/env python3
"""Сметка, платена предварително, и сметка за няколко месеца (RG-169), в истински браузър.

    python3 scripts/e2e-ahead.py [chromium|webkit] [папка за снимки]

Случаят е от първата истинска сграда: книгата започва от януари, а на 31 декември се плаща за януари
и за първото тримесечие. Данните са измислени. Втората част е браузър без прозорче за въпроси.
"""
import re
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

URL = 'http://localhost:4173'
ENGINE = sys.argv[1] if len(sys.argv) > 1 else 'chromium'
SHOTS = Path(sys.argv[2]) if len(sys.argv) > 2 else None
failed = []


def ok(name, cond, info=''):
    print(('✓ ' if cond else '✗ ') + name, '' if cond else info)
    if not cond:
        failed.append(name)


with sync_playwright() as p:
    browser = p.webkit.launch() if ENGINE == 'webkit' else p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx = browser.new_context(viewport={'width': 1200, 'height': 900}, locale='bg-BG', timezone_id='Europe/Sofia')
    ctx.clock.set_fixed_time('2026-12-31T15:00:00+02:00')
    # Вграден браузър, като този в приложението на Claude: prompt() гърми.
    ctx.add_init_script("window.prompt = () => { throw new Error('prompt() is not supported.'); };")
    a = ctx.new_page()
    errors = []
    a.on('pageerror', lambda e: errors.append(str(e)))

    def shot(name):
        if SHOTS:
            SHOTS.mkdir(parents=True, exist_ok=True)
            a.screenshot(path=SHOTS / f'{name}.png', full_page=True)

    def text():
        return re.sub(r'\s+', ' ', a.locator('main').inner_text())

    a.goto(URL + '/new')
    a.get_by_label('Име (как я наричате)').fill('Предварителна 1')
    a.get_by_label('До номер').fill('6')
    a.get_by_label('Етажи', exact=True).fill('3')
    a.get_by_label('Първи месец в Domovapp').fill('2027-01')
    a.get_by_label(re.compile('Пари в касата')).fill('300')
    a.get_by_text('Както са решили собствениците').click()
    a.get_by_role('button', name='Създай (6 имота)').click()
    a.wait_for_url('**/app/units')

    a.goto(URL + '/app/expenses')
    add = a.locator('form.add')
    add.wait_for()
    ok('формата я има и за месец, който не е започнал', 'Месецът още не е започнал' in text() and add.get_by_label('За месец').input_value() == '2027-01', text()[:300])
    ok('предлага днешната дата', add.get_by_label('Платена на').input_value() == '2026-12-31')
    ok('казва откъде излизат парите, когато е платена преди началото', 'преди началото на воденето' in text())
    add.get_by_label('Категория').select_option(label='Ток асансьор')
    add.get_by_label('Сума (€)').fill('24')
    add.get_by_role('button', name='Добави сметката').click()
    a.get_by_text('Добавено: Ток асансьор').wait_for()
    row = a.locator('table tbody tr').first.inner_text()
    ok('в реда личи за кога е и кога е платена', 'януари 2027' in row and '31.12.2026' in row, row)

    add.get_by_label('Категория').select_option(label='Поддръжка на асансьора')
    add.get_by_label('Сума (€)').fill('100')
    add.get_by_label('До месец').fill('2027-03')
    ok('показва по колко е на месец', 'За януари–март 2027 г.: по 33,33' in text(), text()[-900:])
    shot('ahead-1-forma')
    add.get_by_role('button', name='Добави сметката').click()
    a.get_by_text('Добавено: Поддръжка на асансьора').wait_for()
    row = a.locator('table tbody tr', has_text='Поддръжка на асансьора').inner_text()
    ok('всеки месец носи своята част', '33,34' in row and 'част от 100,00' in row and 'януари–март 2027' in row, row)
    shot('ahead-2-yanuari')
    a.get_by_role('button', name='Следващ месец').click()
    ok('и през февруари я има', '33,33' in a.locator('table tbody tr').first.inner_text())

    a.goto(URL + '/app')
    a.get_by_text('Чии са парите').click()
    t = text()
    ok('парите са излезли от касата веднага', '176,00 €' in t, t[:600])
    ok('„Чии са парите“ казва колко е платено предварително', re.search(r'платени предварително −124,00', t) and re.search(r'Общи пари 300,00', t), t[:900])
    ok('никой още не дължи: месецът не е започнал', 'Никой не дължи' in t, t[:600])
    shot('ahead-3-tablo')

    # Картата на имота: какво предстои и поправка на контакта (RG-171)
    a.goto(URL + '/app/units')
    a.locator('main tr a.no').nth(1).click()
    a.get_by_text('Предстои за януари 2027').wait_for()
    ok('в картата на имота личи какво предстои', all(x in text() for x in ('Предстои за януари 2027', 'Предстои за март 2027')), text()[:700])
    a.get_by_role('button', name='Поправи: собственика и имота').click()
    a.get_by_label('Име', exact=True).fill('Мария Примерова')
    a.get_by_label('Телефон', exact=True).fill('02 000 00 11')
    a.get_by_label('Площ м²').fill('64.5')
    a.get_by_label('Идеални части %').fill('40')
    a.get_by_label('Статус').select_option('empty')
    shot('ahead-3a-popravi')
    a.get_by_role('button', name='Запази', exact=True).click()
    a.get_by_text('Запазено: Ап. 2').wait_for()
    ok('собственикът и имотът се сменят с един бутон', all(x in text() for x in ('Мария Примерова', '02 000 00 11', '64,5 м²', '40 %', 'Необитаван')), text()[:900])
    a.goto(URL + '/app/history')
    a.get_by_text('сменен контакт').wait_for()
    ok('името не влиза в историята', 'Примерова' not in text() and 'необитаван' in text(), text()[:400])
    a.goto(URL + '/app/units')
    ok('сборът на идеалните части се вижда и колко липсва', 'общо 40 %, липсват 60 %' in text() and '5 апартамента са без идеални части' in text(), text()[:900])
    for n, part in (('1', '20'), ('3', '10'), ('4', '10'), ('5', '10'), ('6', '10')):
        box = a.get_by_label(f'Идеални части {n}', exact=True)
        box.fill(part)
        box.press('Tab')
        a.wait_for_timeout(120)
    ok('когато излиза, пише общо 100 %', 'Идеални части: общо 100 %' in text(), text()[:900])
    a.locator('table').get_by_role('button', name='Още').last.click()
    a.get_by_role('heading', name='Ап. 6').wait_for()
    a.wait_for_timeout(200)
    ok('формата идва на екрана и от края на списъка', a.evaluate("(() => { const r = document.querySelector('.edit').getBoundingClientRect(); return r.top >= 0 && r.top < innerHeight / 2; })()"))
    a.get_by_role('button', name='Отказ', exact=True).click()

    # Поправка и изтриване на цялата, без прозорче от браузъра
    a.goto(URL + '/app/expenses')
    line = a.locator('table tbody tr', has_text='Поддръжка на асансьора')
    line.get_by_role('button', name='Поправи').click()
    fix = a.locator('form.fix')
    ok('поправя се цялата сметка', fix.get_by_label('Сума (€)').input_value().startswith('100') and fix.get_by_label('До месец').input_value() == '2027-03' and 'за цялата' in fix.inner_text())
    fix.get_by_label('Сума (€)').fill('90')
    fix.get_by_label('До месец').fill('2027-02')
    if fix.get_by_label('Защо се променя').count():
        fix.get_by_label('Защо се променя').fill('грешен месец')
    fix.get_by_role('button', name='Запази поправката').click()
    a.get_by_text('Поправено:').wait_for()
    ok('частите са преразпределени', '45,00' in line.inner_text() and 'януари–февруари 2027' in line.inner_text(), line.inner_text())
    line.get_by_role('button', name='Изтрий').click()
    box = a.get_by_role('dialog')
    ok('въпросът излиза на страницата, когато браузърът няма свое прозорче', 'Защо изтривате' in box.inner_text())
    shot('ahead-4-vapros')
    box.get_by_role('button', name='Отказ').click()
    ok('„Отказ“ не изтрива', line.count() == 1 and not a.get_by_role('dialog').count())
    line.get_by_role('button', name='Изтрий').click()
    box.get_by_role('textbox').fill('въведена два пъти')
    box.get_by_role('button', name='Продължи').click()
    line.wait_for(state='detached')
    a.goto(URL + '/app')
    ok('изтрива се цялата и парите се връщат', '276,00 €' in text(), text()[:400])

    # На 1 януари: дяловете влизат в личните сметки
    ctx.clock.set_fixed_time('2027-01-01T09:00:00+02:00')
    a.goto(URL + '/app')
    a.get_by_text('Чии са парите').click()
    t = text()
    ok('щом месецът започне, дяловете влизат в сметките', 'предварително' not in t and re.search(r'Още дължат −24,00', t), t[:900])

    for w in (390, 360):
        a.set_viewport_size({'width': w, 'height': 800})
        a.goto(URL + '/app/expenses')
        a.locator('form.add').wait_for()
        ok(f'на телефон {w} няма излизане встрани', a.evaluate('document.documentElement.scrollWidth <= innerWidth'))
    shot('ahead-5-telefon')
    ok('няма грешки в страницата', not errors, errors)
    browser.close()

print(f'\n{len(failed)} неуспешни' if failed else '\nВсичко мина')
sys.exit(1 if failed else 0)
