#!/usr/bin/env python3
"""Проверка на приложението в истински браузър (Playwright + Chrome).

    npm run build
    node node_modules/vite/bin/vite.js preview --port 4173 --strictPort   # в друг терминал
    python3 scripts/e2e.py [папка за снимки]

Всяка стъпка е случай, който веднъж е бил грешка. Данните са измислени.
"""
import os
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

from screens import bring, catch

URL = 'http://localhost:4173'
ROOT = Path(__file__).resolve().parent.parent
SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else None
EXAMPLE = ROOT / 'static/shablon/domovapp-primer-popalnen.xlsx'
DB = """async () => {
  const d = await new Promise(r => { const q = indexedDB.open('domovapp'); q.onsuccess = () => r(q.result); });
  const all = await new Promise(r => { const q = d.transaction('books').objectStore('books').getAll(); q.onsuccess = () => r(q.result); });
  d.close();
  const b = all.find(x => x.id === localStorage.getItem('domovapp.current'));
  const pays = b.entries.filter(e => e.op.c === 'payments').map(e => e.op.r);
  return { raw: JSON.stringify(b.entries), people: b.people, entries: b.entries.length, pays: pays.length, receipts: pays.map(p => p.receipt), last: b.entries.at(-1).text, settings: b.entries[0].op.settings, books: all.length };
}"""
failed = []


def ok(name, cond, info=''):
    print(('✓ ' if cond else '✗ ') + name, '' if cond else info)
    if not cond:
        failed.append(name)


def shot(page, name):
    if SHOTS:
        SHOTS.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=SHOTS / f'{name}.png', full_page=True)


with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    # Датата е замразена, за да не зависи проверката от деня: 5 януари 2027.
    ctx = browser.new_context(viewport={'width': 1200, 'height': 900}, locale='bg-BG', timezone_id='Europe/Sofia')
    ctx.clock.set_fixed_time('2027-01-05T12:00:00+02:00')
    a = ctx.new_page()
    outside, errors = set(), []
    ctx.on('request', lambda r: outside.add(r.url) if not r.url.startswith((URL, 'data:', 'blob:')) else None)
    catch(a, errors)

    # Импорт на примера
    a.goto(URL + '/import')
    shot(a, '0-vnasyane')
    a.get_by_role('link', name='Excel шаблон на Domovapp').click()
    a.wait_for_url('**/import/excel')
    a.get_by_role('button', name='Отвори примера тук').click()
    a.get_by_text('Не виждам грешки и съмнителни редове').wait_for()
    ok('примерът се отваря направо', a.get_by_text('Това е примерът с измислени данни').count() == 1)
    shot(a, '0-primer')
    a.get_by_role('button', name='Друг файл').click()
    a.locator('input[type=file]').set_input_files(EXAMPLE)
    bring(a)
    a.wait_for_url('**/app')
    a.wait_for_timeout(400)
    shot(a, '1-tablo')
    ok('импортът отваря таблото', a.get_by_text('Във фонд „Ремонт“').count() == 1)

    def pay(page, unit, amount, double=False):
        page.locator('form select').first.select_option(index=unit)
        page.locator('input[placeholder="35,00"]').first.fill(amount)
        b = page.get_by_role('button', name='Запиши плащането')
        b.dblclick() if double else b.click()
        page.wait_for_timeout(350)

    # А1: два раздела
    b = ctx.new_page()
    for t in (a, b):
        t.goto(URL + '/app/payments')
        t.wait_for_timeout(500)
    ok('полето „Парите са при“ показва избрания човек', a.get_by_label('Парите са при').input_value() == 'main')
    pay(a, 1, '11')
    pay(b, 2, '22')
    s = a.evaluate(DB)
    ok('А1: два раздела — двете плащания са записани с различни номера', s['pays'] == 13 and len(set(s['receipts'][-2:])) == 2, s)
    ok('А1: първият раздел вижда плащането от втория', a.get_by_text('22,00').count() > 0)

    # А1: сблъсък без известие между разделите
    a.evaluate("() => { BroadcastChannel.prototype.postMessage = () => {}; }")
    b.evaluate("() => { BroadcastChannel.prototype.postMessage = () => {}; }")
    pay(a, 1, '12')
    pay(b, 2, '23')
    ok('А1: при сблъсък нищо не се губи и се казва', a.evaluate(DB)['pays'] == 14 and b.get_by_text('променена в друг раздел').count() == 1, a.evaluate(DB))

    # А2: двоен клик
    n = b.evaluate(DB)['pays']
    pay(b, 3, '33', double=True)
    ok('А2: двоен клик е едно плащане', b.evaluate(DB)['pays'] == n + 1, b.evaluate(DB))
    shot(b, '2-razpiska')
    ok('А12: разписката има име, адрес и сума', all(b.locator('.receipt').get_by_text(t).count() for t in ('бл. 7 (пример)', 'ул. Примерна 7', '33,00')))

    # А3: неуспешен запис
    b.evaluate("() => { IDBObjectStore.prototype.put = () => { throw new DOMException('full', 'QuotaExceededError'); }; }")
    n = b.evaluate(DB)['pays']
    pay(b, 4, '44')
    ok('А3: неуспешен запис се казва и не се показва като записан', b.get_by_text('Не е записано').count() == 1 and b.evaluate(DB)['pays'] == n and '44,00' not in b.locator('table').first.inner_text())
    b.close()

    # RG-41: личните данни са извън историята
    s = a.evaluate(DB)
    ok('RG-41: в историята няма имена и телефони', 'Примеров' not in s['raw'] and '0000 000' not in s['raw'] and len(s['people']) == 14)

    # RG-41: книга отпреди формат 4 и архив без имена
    a.goto(URL + '/start')
    a.evaluate("""async () => {
      const d = await new Promise(r => { const q = indexedDB.open('domovapp'); q.onsuccess = () => r(q.result); });
      const s = d.transaction('books', 'readwrite').objectStore('books');
      const b = await new Promise(r => { const q = s.get(localStorage.getItem('domovapp.current')); q.onsuccess = () => r(q.result); });
      const old = structuredClone({ ...b, id: 'stara', name: 'Стара книга' });
      for (const e of old.entries) if (e.op.t === 'put' && e.op.c === 'units') e.op.r.contact = old.people[e.op.r.id];
      delete old.people;
      await new Promise(r => { const q = s.put(old); q.onsuccess = r; });
      d.close();
      sessionStorage.setItem('e2e', localStorage.getItem('domovapp.current'));
      localStorage.setItem('domovapp.current', 'stara');
    }""")
    a.goto(URL + '/app/units')
    a.wait_for_timeout(500)
    s = a.evaluate(DB)
    ok('RG-41: стара книга се почиства сама, а имената остават видими', 'Примеров' not in s['raw'] and len(s['people']) == 14, len(s['people'] or {}))
    a.goto(URL + '/app/settings')
    a.wait_for_timeout(300)
    with a.expect_download() as d:
        a.get_by_role('button', name='Архив без имена и телефони').click()
    text = Path(d.value.path()).read_text(encoding='utf-8')
    ok('RG-41: архивът без имена няма лични данни', 'Примеров' not in text and '0000 000' not in text and d.value.suggested_filename.endswith('-bez-imena.json'), d.value.suggested_filename)
    with a.expect_download() as d:
        a.get_by_role('button', name='Изтегли архив').last.click()
    ok('RG-41: пълният архив ги има', 'Иван Примеров' in Path(d.value.path()).read_text(encoding='utf-8'))
    a.evaluate("() => { localStorage.setItem('domovapp.current', sessionStorage.getItem('e2e')); }")

    # RG-39: промяна от месец
    a.goto(URL + '/app/units')
    a.wait_for_timeout(400)
    a.get_by_label('Промените важат от').fill('2026-12')
    a.get_by_label('Живущи 1', exact=True).first.fill('5')
    a.get_by_label('Живущи 1', exact=True).first.press('Tab')
    a.wait_for_timeout(300)
    ok('RG-39: промяната носи месеца си', a.evaluate(DB)['last'] == 'Ап. 1: живущи → 5, от декември 2026 г.', a.evaluate(DB)['last'])
    a.get_by_label('Промените важат от').fill('2026-11')
    a.wait_for_timeout(200)
    ok('RG-39: по-ранният месец остава както е бил', a.get_by_label('Живущи 1', exact=True).first.input_value() == '2')
    a.locator('table').get_by_role('button', name='Още').nth(1).click()
    a.get_by_label('Освободен от всички вноски').check()
    a.get_by_label('Причина и основание').fill('Ремонт на имота')
    a.get_by_label('До края на (по желание)').fill('2026-12')
    a.get_by_text('Контакт (по желание)').click()
    a.get_by_label('Име', exact=True).fill('')
    a.get_by_label('Телефон', exact=True).fill('')
    a.get_by_label('Имейл', exact=True).fill('')
    shot(a, '3-imot-ot-mesec')
    a.get_by_role('button', name='Запази').click()
    a.wait_for_timeout(300)
    s = a.evaluate(DB)
    ok('RG-39: освобождаване от–до', s['last'] == 'Ап. 2: освободен: Ремонт на имота до декември 2026 г., от ноември 2026 г.', s['last'])
    ok('RG-41: изтритият контакт изчезва', len(s['people']) == 13 and 'Образцова' not in str(s))

    # RG-40: неплатена сметка
    a.goto(URL + '/app/expenses')
    a.wait_for_timeout(400)
    ok('RG-40: неплатената сметка чака', a.get_by_role('heading', name='Чака плащане (1)').count() == 1)
    shot(a, '4-chaka-plashtane')
    a.get_by_role('button', name='Платена', exact=True).click()
    a.get_by_role('button', name='Запиши', exact=True).click()
    a.wait_for_timeout(300)
    ok('RG-40: отбелязва се като платена', a.get_by_role('heading', name='Чака плащане').count() == 0 and 'Платена на 5.01.2027' in a.evaluate(DB)['last'], a.evaluate(DB)['last'])

    # Общ собственик
    a.goto(URL + '/app/units')
    a.wait_for_timeout(400)
    a.goto(URL + '/app')
    a.wait_for_timeout(400)
    a.get_by_role('button', name='Гараж Г1').click()
    a.wait_for_timeout(200)
    ok('RG-33: гаражът показва общия собственик', a.get_by_text('Общ собственик с ап. 5').count() == 1)
    a.locator('a[href*="unit?id="]').first.click()
    a.wait_for_timeout(500)
    shot(a, '3-obsht-sobstvenik')
    ok('RG-33: таблица по имоти и за какво', a.get_by_role('cell', name='Ток гаражи').count() == 1)

    # Разделяне на сума между имотите
    a.goto(URL + '/app/payments')
    a.wait_for_timeout(400)
    v = a.locator('form select').first.locator('option', has_text='Г1').get_attribute('value')
    a.locator('form select').first.select_option(v)
    a.locator('input[placeholder="35,00"]').first.fill('100')
    a.get_by_role('button', name='Раздели сумата между имотите').click()
    got = [x.input_value() for x in a.locator('input[placeholder="35,00"]').all()]
    ok('RG-33: сумата се разделя без остатък', abs(sum(float(x.replace(',', '.')) for x in got) - 100) < 1e-9, got)

    # Приключване и отваряне
    a.goto(URL + '/app/expenses')
    a.wait_for_timeout(400)
    ok('А4: текущият месец не може да се приключи преди края си', a.get_by_role('button', name='Приключи януари 2027').is_disabled())
    a.on('dialog', lambda d: d.accept('грешен имот') if d.type == 'prompt' else d.accept())
    for m in ('октомври', 'ноември', 'декември'):
        a.get_by_label('Месец', exact=True).fill({'октомври': '2026-10', 'ноември': '2026-11', 'декември': '2026-12'}[m])
        a.get_by_role('button', name=f'Приключи {m}').click()
        a.wait_for_timeout(250)
    shot(a, '4-priklyuchen')
    a.get_by_role('button', name='Отвори пак декември').click()
    a.wait_for_timeout(300)
    ok('RG-37: последният месец се отваря с причина', 'Отворен пак' in a.evaluate(DB)['last'], a.evaluate(DB)['last'])
    a.get_by_role('button', name='Покажи категориите').click()
    ok('А9: етажите без категория се виждат', a.get_by_text('без етаж 1').count() == 1)
    a.get_by_role('button', name='Промени').nth(1).click()
    shot(a, '5-kategorii')

    # Настройки: нов вход
    a.goto(URL + '/app/settings')
    a.wait_for_timeout(400)
    a.get_by_role('button', name='+ Вход').click()
    a.get_by_label('Нов вход').fill('В')
    a.get_by_label('до №', exact=True).fill('6')
    a.get_by_role('button', name='Добави входа').click()
    a.wait_for_timeout(300)
    ok('А10: вход се добавя от настройките', a.evaluate(DB)['last'] == 'Ап. 6', a.evaluate(DB)['last'])
    ok('А5: началните суми са заключени', a.get_by_label('Пари в касата при старта').is_disabled())
    shot(a, '6-nastroyki')

    # RG-50…RG-53: отчети и други приходи
    a.goto(URL + '/app/payments')
    a.wait_for_timeout(400)
    inc = a.locator('section', has=a.get_by_role('heading', name='Друг приход'))
    inc.get_by_label('От какво').select_option('rent')
    inc.get_by_label('Сума (€)').fill('50')
    inc.get_by_label('Бележка (вижда се в отчета)').fill('антена')
    inc.get_by_role('button', name='Запиши прихода').click()
    a.wait_for_timeout(300)
    ok('RG-51: друг приход се записва', a.evaluate(DB)['last'] == 'Наем от общи части: 50,00 € (антена)', a.evaluate(DB)['last'])
    a.goto(URL + '/app')
    a.wait_for_timeout(300)
    a.get_by_text('Чии са парите').click()
    num = lambda t: float(t.replace('\xa0', '').replace(' ', '').replace('€', '').replace('−', '-').replace('.', '').replace(',', '.'))
    parts = [num(x) for x in a.locator('.cash dd').all_inner_texts()]
    ok('RG-52: парите по собственик са точно касата', abs(sum(parts) - num(a.locator('.cash .big').inner_text())) < 0.005, parts)
    shot(a, '1-chii-sa-parite')
    a.goto(URL + '/app/report?m=2026-11')
    a.wait_for_timeout(400)
    body = a.locator('.rep').inner_text()
    ok('RG-50: отчетът има раздели и общо', all(t in body for t in ('Ежемесечен отчет', 'ноември 2026', '3. Електрическа енергия в общите части', 'Общо разходи', 'В касата към 30.11.2026')), body)
    ok('RG-50: в отчета няма имоти и имена', 'Примеров' not in body and 'Имот' not in body)
    shot(a, '11-otchet')
    a.get_by_label('И редовете без суми').check()
    ok('RG-50: пълният образец показва и празните редове', a.get_by_text('Банкови такси').count() == 1)
    a.evaluate("() => { window.print = () => { window.printed = document.querySelector('#print').innerText; window.dispatchEvent(new Event('afterprint')); }; }")
    a.get_by_role('button', name='Печат или PDF').click()
    ok('RG-50: печата само отчета', 'Общо приходи' in a.evaluate('window.printed') and 'Настройки' not in a.evaluate('window.printed'))
    a.get_by_role('button', name='За всеки имот').click()
    a.get_by_label('Имот', exact=True).select_option(label=[o for o in a.get_by_label('Имот', exact=True).locator('option').all_inner_texts() if 'Г1' in o][0])
    st = a.locator('.st').inner_text()
    ok('RG-53: извлечението е за всички имоти на собственика', 'Апартамент 5 (вход А), Гараж Г1 (вход А)' in st and 'Ток гаражи' in st and 'разписка № 9' in st, st)
    shot(a, '12-izvlechenie')
    a.evaluate("() => { navigator.share = async (x) => { window.shared = x.text; }; }")
    a.get_by_role('button', name='Сподели като текст').click()
    ok('RG-53: споделя се като текст', 'Сметка към 30.11.2026' in a.evaluate('window.shared'), a.evaluate('window.shared'))
    a.get_by_role('button', name='Печат на всички').click()
    a.wait_for_timeout(200)
    n = a.evaluate("window.printed.split('Извлечение за').length - 1")
    ok('RG-53: печатат се всички извлечения', n == a.get_by_label('Имот', exact=True).locator('option').count(), n)

    # RG-45: делът на тези, които не плащат
    a.goto(URL + '/app/expenses')
    a.wait_for_timeout(400)
    a.get_by_label('Месец', exact=True).fill('2026-12')
    a.wait_for_timeout(200)
    ok('RG-45: месецът показва какво остава за касата', a.get_by_text('Остава за касата:').count() == 1)
    a.goto(URL + '/app/settings')
    a.wait_for_timeout(400)
    form = a.locator('form', has=a.get_by_role('heading', name='Имоти, които не плащат'))
    ok('RG-45: настройката помни избора от файла', form.get_by_label('остава за касата').first.is_checked() and form.get_by_label('се поема от останалите').nth(1).is_checked())
    form.get_by_label('Важи от').fill('2027-01')
    form.get_by_label('остава за касата').nth(1).check()
    form.get_by_role('button', name='Запази').click()
    a.wait_for_timeout(300)
    s = a.evaluate(DB)
    ok('RG-45: промяната важи от месец', s['last'] == 'Имоти, които не плащат: делът на освободените от касата, на етаж без категория от касата, от януари 2027 г.', s['last'])
    shot(a, '6-nastroyki-dyal')

    # RG-48: автоматичен архив в папка (вместо истинска папка — частното хранилище на браузъра)
    FILES = """async () => {
      const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('Архив', { create: true });
      const out = {};
      for await (const [name, h] of d.entries()) out[name] = JSON.parse(await (await h.getFile()).text()).book.entries.length;
      return out;
    }"""
    PICK = "() => { window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Архив', { create: true }); }"
    a.evaluate(PICK)
    a.get_by_role('button', name='Избери папка').click()
    a.get_by_text('✓ Включен').wait_for()
    f = a.evaluate(FILES)
    ok('RG-48: файлът се записва веднага', f == {'domovapp-бл-7-пример-2027-01-05.json': a.evaluate(DB)['entries']}, f)
    shot(a, '6-arhiv-v-papka')
    a.goto(URL + '/app/payments')
    a.wait_for_timeout(500)
    pay(a, 5, '15')
    f = a.evaluate(FILES)
    ok('RG-48: всяка промяна стига до файла, и след ново отваряне', list(f.values()) == [a.evaluate(DB)['entries']], f)
    ok('RG-48: при работещ архив няма напомняне', a.get_by_text('Данните са само в този браузър').count() == 0)
    c = ctx.new_page()
    c.add_init_script("FileSystemHandle.prototype.queryPermission = async () => 'prompt'; FileSystemHandle.prototype.requestPermission = async () => 'granted';")
    c.goto(URL + '/app/payments')
    c.get_by_text('чака разрешение').wait_for()
    before = c.evaluate(FILES)
    pay(c, 5, '16')
    ok('RG-48: без разрешение не пише и го казва', c.evaluate(FILES) == before and c.get_by_text('чака разрешение').count() == 1)
    c.get_by_role('button', name='Продължи архива').click()
    c.wait_for_timeout(400)
    ok('RG-48: след разрешение наваксва', list(c.evaluate(FILES).values()) == [c.evaluate(DB)['entries']] and c.get_by_text('чака разрешение').count() == 0, c.evaluate(FILES))
    c.evaluate("async () => (await navigator.storage.getDirectory()).removeEntry('Архив', { recursive: true })")
    n = c.evaluate(DB)['pays']
    pay(c, 5, '17')
    ok('RG-48: изчезнала папка се казва, а плащането е записано', c.get_by_text('вече я няма').count() == 1 and c.evaluate(DB)['pays'] == n + 1)
    c.close()
    a.goto(URL + '/app/settings')
    a.wait_for_timeout(500)
    a.get_by_role('button', name='Спри').click()
    a.wait_for_timeout(200)
    ok('RG-48: спира се от настройките', a.get_by_role('button', name='Избери папка').count() == 1)

    # Съветник
    a.goto(URL + '/new')
    a.wait_for_timeout(300)
    a.get_by_label('Име (как я наричате)').fill('Тестов вход')
    a.get_by_label('До номер').fill('8')
    a.get_by_label('Етажи', exact=True).fill('4')
    a.get_by_label('Гаражи').fill('2')
    a.get_by_label('Както са решили собствениците').check()
    a.get_by_label('Етажи, които не плащат Ток асансьор').fill('1')
    a.get_by_label('остава за касата').first.check()
    a.get_by_label('остава за касата').nth(1).check()
    a.get_by_label('Законовият минимум').check()
    a.get_by_label('Събира се отделно').check()
    shot(a, '7-savetnik')
    a.get_by_role('button', name='Създай (10 имота)').click()
    a.wait_for_url('**/app/units')
    st = a.evaluate(DB)['settings']
    ok('съветник: делът на неплащащите е за касата', st['shares'] == {'exempt': 'cash', 'excluded': 'cash'}, st)
    ok('съветник: фондът е отделен и гаражите не го плащат', st['fund']['collect'] == 'separate' and 'garage' not in st['fund']['onlyKinds'], st)
    a.goto(URL + '/app/payments')
    a.wait_for_timeout(400)
    ok('RG-35: при отделен фонд се пита за какво е плащането', a.get_by_label('За какво').count() == 1)
    a.goto(URL + '/app')
    a.wait_for_timeout(300)
    ok('А7: фондът за 2027 е 6,60 €', '52,80' in a.inner_text('body'), a.inner_text('body')[:400])

    # Законът: фондът с долна граница и животните по категория (RG-149, RG-151)
    a.goto(URL + '/new')
    a.wait_for_timeout(300)
    a.get_by_label('Име (как я наричате)').fill('Вход по закона')
    a.get_by_label('До номер').fill('6')
    a.get_by_label('Етажи', exact=True).fill('3')
    a.get_by_label('Обща сума на месец, по идеални части').check()
    ok('RG-149: долната граница е включена и казва колко е', a.get_by_label('Никой имот да не плаща под законовия минимум').is_checked() and '6,60 €' in a.locator('label', has_text='Никой имот да не плаща').inner_text())
    a.get_by_label('Обща сума на месец (€)').fill('120')
    shot(a, '7a-po-zakona')
    a.get_by_role('button', name='Създай (6 имота)').click()
    a.wait_for_url('**/app/units')
    st = a.evaluate(DB)
    ok('RG-149: изборът е записан', st['settings']['fund'].get('floor') is True, st['settings'])
    a.goto(URL + '/app')
    a.wait_for_timeout(300)
    ok('RG-149: без идеални части всеки плаща минимума', '39,60' in a.inner_text('body'), a.inner_text('body')[:400])
    a.goto(URL + '/app/expenses')
    a.wait_for_timeout(300)
    shot(a, '7b-kategorii')
    a.goto(URL + '/app/settings')
    a.wait_for_timeout(300)
    ok('RG-149: в „Настройки“ отметката е същата', a.get_by_label('Никой имот да не плаща под законовия минимум').is_checked())

    # А11: без интернет
    a.goto(URL + '/start')
    a.evaluate("Promise.race([navigator.serviceWorker.ready.then(() => 1), new Promise((_, no) => setTimeout(() => no('service worker не се инсталира'), 15000))])")
    a.reload()
    a.wait_for_timeout(500)
    ctx.set_offline(True)
    a.goto(URL + '/app/history')
    a.wait_for_timeout(700)
    ok('А11: работи без интернет', a.get_by_role('heading', name='История').count() == 1)
    ctx.set_offline(False)
    ok('А11: няма заявки навън', not outside, outside)

    # RG-43: от друго приложение
    a.goto(URL + '/import/other')
    a.locator('input[type=file]').set_input_files([
        {'name': 'imoti.csv', 'mimeType': 'text/csv', 'buffer': 'Обект;Вход;Собственик;Обитатели;Общо дължимо\nАп. 1;А;Иван Примеров;2;12,50\nАп. 2;А;Мария Образцова;1;0\nГараж 1;А;Иван Примеров;0;3,00\nОбщо;;;3;15,50\n'.encode('cp1251')},
        {'name': 'smetki.csv', 'mimeType': 'text/csv', 'buffer': 'Дата;Категория;Сума;Доставчик\n05.12.2026;Почистване;40,00;Примерна фирма\n'.encode()}])
    a.get_by_label('Или поставете копирана таблица').fill('Имот\tНоември\tДекември\nАп. 1\t10\t10\nАп. 2\t\t7,50')
    a.get_by_role('button', name='Добави поставената таблица').click()
    kinds = [x.input_value() for x in a.locator('.t .spread select').all()]
    ok('RG-43: познава таблиците, и Windows-1251', kinds == ['units', 'expenses', 'gridPay'], kinds)
    a.locator('.t .spread select').nth(2).select_option('skip')
    a.get_by_label('Име на етажната собственост').fill('Пренесен вход')
    a.get_by_label('Пари в касата преди него (€)').fill('120')
    a.get_by_role('button', name='Провери данните').click()
    a.wait_for_timeout(200)
    shot(a, '9-drugo-prilozhenie')
    a.get_by_role('radio', name='Нова етажна собственост').check()
    bring(a, 3)
    a.wait_for_url('**/app')
    a.wait_for_timeout(300)
    s = a.evaluate(DB)
    ok('RG-43: внасянето от чужди таблици създава книга', s['settings']['name'] == 'Пренесен вход' and s['settings']['startMonth'] == '2026-12' and len(s['people']) == 3, s)

    # RG-46: само остатъците от таблица по месеци
    a.goto(URL + '/import/other')
    a.locator('input[type=file]').set_input_files([
        {'name': 'razhodi.csv', 'mimeType': 'text/csv', 'buffer': 'Разход;Ноември;Декември\nТок асансьор;4;8\n'.encode()},
        {'name': 'smetki na apartament.csv', 'mimeType': 'text/csv', 'buffer': 'Ап. №;Статус;Ноември;Декември;2026г.;Предишни Години;Платено 2026;Оставащи\n1;Обитаван;1,00;2,00;3,00;-19,56;5,00;-8,00\n2;Обитаван;1,00;2,00;3,00;19,56;;7,00\n3;Обитаван;1,00;2,00;3,00;0;3,00;0\n4;Обитаван;;;0;3,91;;2,00\n5;-;-;-;-;-;-;-\n'.encode()}])
    a.locator('.t .spread select').nth(1).select_option('gridDue')
    a.wait_for_timeout(200)
    a.get_by_label('Година, ако не е написана').nth(0).fill('2026')
    a.get_by_label('Година, ако не е написана').nth(1).fill('2026')
    a.get_by_label('Година, ако не е написана').nth(1).press('Tab')
    a.wait_for_timeout(200)
    ok('RG-46: предлага само остатъците, следващия месец и освободения', a.get_by_label('Само остатъците').is_checked() and a.get_by_label('Първи месец в Domovapp').input_value() == '2027-01' and a.get_by_label('Освободени имоти').input_value() == '4', [a.get_by_label('Първи месец в Domovapp').input_value(), a.get_by_label('Освободени имоти').input_value()])
    a.get_by_label('Име на етажната собственост').fill('От остатъци')
    a.get_by_label('Пари в касата преди него (€)').fill('50')
    a.get_by_label('Причина', exact=True).fill('Домоуправител')
    a.get_by_role('button', name='Всичко по равно на имот').click()
    a.get_by_label('Етажи, които не плащат Ток асансьор').fill('1')
    a.get_by_label('остава за касата').first.check()
    a.get_by_role('button', name='Провери данните').click()
    a.wait_for_timeout(300)
    shot(a, '10-ostatatsi')
    a.get_by_role('radio', name='Нова етажна собственост').check()
    bring(a, 4)
    a.wait_for_url('**/app')
    a.wait_for_timeout(300)
    s = a.evaluate(DB)
    ok('RG-46: влизат остатъците, без старите сметки', s['settings']['startMonth'] == '2027-01' and s['settings']['shares']['exempt'] == 'cash' and '"opening":-800' in s['raw'] and s['pays'] == 0, s)

    # RG-54…56: таблица, поправки и лог — върху нова книга от примера
    a.goto(URL + '/import/excel')
    a.locator('input[type=file]').set_input_files(EXAMPLE)
    a.get_by_role('radio', name='Нова етажна собственост').check()
    bring(a)
    a.wait_for_url('**/app')
    a.wait_for_timeout(400)
    look = a.get_by_role('group', name='Изглед')
    look.get_by_role('button', name='Таблица').click()
    ok('RG-54: таблото се вижда и като таблица', a.locator('table.wide tbody tr').count() == 14 and a.locator('.facades').count() == 0)
    shot(a, '11-tablo-tablitsa')
    a.reload()
    a.wait_for_timeout(400)
    ok('RG-54: изгледът се помни', a.locator('table.wide').count() == 1)
    look.get_by_role('button', name='Фасада').click()
    ok('RG-54: фасадата се връща', a.locator('.facades').count() == 1)
    a.locator('nav .more button').click()
    a.get_by_role('link', name='Таблица', exact=True).click()
    a.wait_for_url('**/app/table')
    a.wait_for_timeout(300)
    num = lambda t: round(float(t.replace('\xa0', '').replace(' ', '').replace('−', '-').replace('–', '0').replace(',', '.')) * 100)
    row = lambda name: [num(x) for x in a.locator('table.wide tr', has=a.get_by_role('rowheader', name=name, exact=True)).locator('td').all_inner_texts()]
    years = a.get_by_label('Година').locator('option').count()
    a.get_by_label('Година').select_option(index=years - 1)
    a.wait_for_timeout(200)
    st, inc, exp, end = row('В касата в началото'), row('Всичко приходи'), row('Всичко разходи'), row('В касата в края')
    extra = [x for n, k in (('Неплатени през същия месец', 1), ('Платени за други месеци', 1)) if a.get_by_role('rowheader', name=n, exact=True).count() for x in [row(n)]]
    ok('RG-54: приходи и разходи се връзват за всеки месец и за годината', len(st) > 1 and all(st[i] + inc[i] - exp[i] + sum(x[i] for x in extra) == end[i] for i in range(len(st))), [st, inc, exp, extra, end])
    shot(a, '12-prihodi-razhodi')
    with a.expect_download() as d:
        a.get_by_role('button', name='Изтегли за Excel').click()
    csv = Path(d.value.path()).read_bytes()
    ok('RG-54: файлът за Excel', csv.startswith(b'\xef\xbb\xbf') and 'Всичко разходи;'.encode() in csv and d.value.suggested_filename.endswith('.csv'), csv[:200])
    a.get_by_role('button', name='По имоти').click()
    a.wait_for_timeout(200)
    ok('RG-54: по имоти', a.locator('table.wide tbody tr').count() == 14)
    shot(a, '13-po-imoti')
    a.get_by_role('button', name='Всички записи').click()
    ok('RG-56: домоуправителят няма лог', a.get_by_role('button', name='Лог', exact=True).count() == 0)
    a.get_by_label('Кои записи').select_option('payments')
    a.wait_for_timeout(200)
    n = a.evaluate(DB)
    a.get_by_role('button', name='Поправи').first.click()
    a.get_by_label('Сума (€)').fill('41,50')
    a.get_by_role('button', name='Запази поправката').click()
    a.wait_for_timeout(200)
    ok('RG-55: домоуправителят трябва да каже защо', a.evaluate(DB)['entries'] == n['entries'])
    shot(a, '14-popravka')
    a.get_by_label('Защо се променя').fill('грешна сума')
    a.get_by_role('button', name='Запази поправката').click()
    a.wait_for_timeout(400)
    s = a.evaluate(DB)
    ok('RG-55: поправено плащане е сторно и нова разписка', s['pays'] == n['pays'] + 1 and s['receipts'][-1] == max(n['receipts']) + 1 and 'грешна сума' in s['last'] and '41,50' in s['last'], s['last'])
    a.goto(URL + '/app/table?v=records')
    a.wait_for_timeout(300)
    a.get_by_role('button', name='Администратор').click()
    a.get_by_role('button', name='Поправи').first.click()
    a.get_by_label('Сума (€)').fill('12,34')
    a.get_by_role('button', name='Запази поправката').click()
    a.wait_for_timeout(400)
    s = a.evaluate(DB)
    ok('RG-55: Администраторът поправя без причина и записът е белязан', '12,34' in s['last'] and '"by":"admin"' in s['raw'], s['last'])
    a.get_by_role('button', name='Лог', exact=True).click()
    a.wait_for_timeout(300)
    txt = a.locator('table.tbl').inner_text()
    ok('RG-56: логът показва режима, поправката със стара и нова стойност и страниците', all(x in txt for x in ('Вход в режим', '→ 1234', '/app/table', 'Администратор')), txt[:600])
    shot(a, '15-log')
    with a.expect_download() as d:
        a.get_by_role('button', name='Изтегли лог файл').click()
    lg = Path(d.value.path()).read_text()
    ok('RG-56: лог файлът се изтегля и е без имена и телефони', d.value.suggested_filename.endswith('.log') and '\tDATA\t' in lg and 'Примеров' not in lg and '0000 000' not in lg, lg[:300])
    a.get_by_role('button', name='Изчисти действията').click()
    a.wait_for_timeout(400)
    txt = a.locator('table.tbl').inner_text()
    ok('RG-56: Администраторът изчиства действията, промените остават', 'Логът на действията е изчистен' in txt and '→ 1234' in txt and 'Страница' not in txt, txt[:400])
    a.reload()
    a.wait_for_timeout(300)
    ok('RG-55: след презареждане режимът е „Домоуправител“', a.get_by_role('button', name='Лог', exact=True).count() == 0)

    # RG-57: произволни данни през AI
    a.goto(URL + '/import')
    a.get_by_role('link', name='С помощта на AI').click()
    a.wait_for_url('**/import/ai')
    a.get_by_role('button', name='Виж текста').first.click()
    t = a.locator('pre').first.inner_text()
    ok('RG-57: текстът за AI носи и черновата', all(x in t for x in ('### Край', 'ЧЕРНОВАТА НА DOMOVAPP', 'Общ собственик с имот', 'Не се знае')), t[-300:])
    reply = 'Готово!\n```\n### Сграда\nПоле;Стойност\nИме;През AI\nПърви месец;2027-01\nПари в касата в началото;100\n### Обекти\nВход;Имот №;Етаж;Живущи\nА;1;1;2\nА;2;1;много\n### Край\n```\nИмате ли въпроси?'
    box = a.get_by_label('Отговорът на AI като текст')
    box.fill(reply)
    a.get_by_role('button', name='Провери текста').click()
    a.get_by_text('За поправяне (1)').wait_for()
    a.get_by_text('Много е за поправяне?').click()
    a.get_by_role('button', name='Виж текста').last.click()
    ok('RG-57: бележките са готови за AI', 'Обекти, ред 3' in a.locator('pre').last.inner_text(), a.locator('pre').last.inner_text())
    a.get_by_role('button', name='Друг файл').click()
    box.fill(reply.replace('много', '3'))
    a.get_by_role('button', name='Провери текста').click()
    a.get_by_text('Контакти на съседите').click()
    a.get_by_label('Копирана таблица').fill('Апартамент\tИме\tТелефон\tИмейл\nап. 1\tПример Контактов\t0000 111\tp@example.com\n9\tНепознат\t1\t')
    a.get_by_role('button', name='Добави контактите').click()
    ok('RG-57: контактите се добавят без AI и казва кои са непознати', a.get_by_text('Добавени контакти за 1 имот. Не намерих тези имоти или са в няколко входа: 9.').count() == 1)
    shot(a, '16-ai')
    a.get_by_role('radio', name='Нова етажна собственост').check()
    bring(a, 2)
    a.wait_for_url('**/app')
    a.wait_for_timeout(300)
    s = a.evaluate(DB)
    ok('RG-57: книгата е създадена, контактът е извън историята', s['settings']['name'] == 'През AI' and [x.get('email') for x in s['people'].values()] == ['p@example.com'] and 'Контактов' not in s['raw'], s['people'])

    # Документи с файлове в браузъра и архив .zip (RG-82, RG-83, RG-85)
    pdf = {'name': 'Иванов договор.pdf', 'mimeType': 'application/pdf', 'buffer': b'%PDF-1.4 proba'}
    a.goto(URL + '/app/documents')
    a.get_by_role('button', name='+ Документ').click()
    a.get_by_label('Вид').select_option('contract')
    a.get_by_label('Заглавие').fill('Договор за асансьора')
    a.get_by_label('Важи до').fill('2027-01-20')
    a.locator('form input[type=file]').set_input_files({'name': 'x.pdf', 'mimeType': 'application/pdf', 'buffer': b'<html>'})
    a.get_by_role('button', name='Запази', exact=True).click()
    ok('RG-82: файл с чуждо съдържание не минава', a.get_by_role('alert').inner_text().startswith('„x.pdf“'), a.get_by_role('alert').inner_text())
    a.get_by_role('button', name='Махни: x.pdf').click()
    a.locator('form input[type=file]').set_input_files([pdf, {'name': 'snimka.png', 'mimeType': 'image/png', 'buffer': a.screenshot()}])
    a.get_by_role('button', name='Запази', exact=True).click()
    a.locator('article .files img').wait_for()
    s = a.evaluate(DB)
    ok('RG-82: снимката е смалена, името на файла го няма в историята', 'Иванов' not in s['raw'] and '"ext":"jpg"' in s['raw'], s['raw'][-400:])
    shot(a, '17-dokumenti')
    a.goto(URL + '/app')
    ok('таблото напомня за изтичащ договор', a.get_by_text('„Договор за асансьора“ изтича на').wait_for() is None)
    a.goto(URL + '/app/settings')
    with a.expect_download() as d:
        a.get_by_role('button', name='Изтегли архив').last.click()
    import tempfile
    import zipfile
    arch = os.path.join(tempfile.mkdtemp(), d.value.suggested_filename)
    d.value.save_as(arch)
    names = zipfile.ZipFile(arch).namelist()
    ok('RG-85: архивът е .zip с двата файла', d.value.suggested_filename.endswith('.zip') and len(names) == 3 and 'arhiv.json' in names, names)
    files = 'async () => (await indexedDB.databases()).some(d => d.name === "domovapp-files") ? await new Promise(r => { const q = indexedDB.open("domovapp-files"); q.onsuccess = () => { const g = q.result.transaction("files").objectStore("files").getAllKeys(); g.onsuccess = () => { q.result.close(); r(g.result.length); }; }; }) : 0'
    ok('файловете са отделно от книгата', a.evaluate(files) == 2, a.evaluate(files))
    a.evaluate('() => new Promise(r => { const q = indexedDB.deleteDatabase("domovapp-files"); q.onsuccess = () => r(1); })')
    a.goto(URL + '/app/documents')
    a.get_by_text('Липсват 2 файла').wait_for()
    # Казва го и таблото, а не чак когато някой отвори документа (RG-154)
    a.goto(URL + '/app')
    a.locator('.notice.warn', has_text='Проверки').get_by_text('Липсват 2 файла').wait_for()
    # Менюто се прескача от клавиатурата
    a.keyboard.press('Tab')
    ok('първият Tab е „Към съдържанието“', a.evaluate('document.activeElement.innerText') == 'Към съдържанието', a.evaluate('document.activeElement.outerHTML')[:200])
    a.keyboard.press('Enter')
    ok('и води след менюто', a.evaluate('document.activeElement.tagName') == 'MAIN', a.evaluate('document.activeElement.outerHTML')[:200])
    a.get_by_role('link', name='Върнете ги от „Документи“').click()
    a.get_by_text('Липсват 2 файла').wait_for()
    a.locator('.notice input[type=file]').set_input_files(arch)
    a.get_by_text('Върнати файлове: 2').wait_for()
    a.locator('article .files img').wait_for()
    ok('RG-85: липсващите файлове се връщат от архива', a.locator('article .files img').count() == 1 and a.get_by_text('Липсват').count() == 0)
    # Подправен архив: в приключен месец дяловете са разместени, а сборът се връзва (RG-148)
    import json

    def forged(first, second):
        charge = lambda unit, amount: {'unitId': unit, 'month': '2026-11', 'source': 'expense', 'expenseId': 'x', 'categoryId': 'c', 'amount': amount, 'weight': 1, 'totalWeight': 2, 'base': 2000}
        unit = lambda n: {'id': f'u{n}', 'entranceId': 'e', 'number': str(n), 'kind': 'apartment', 'floor': 1, 'residents': 1, 'kidsUnder6': 0, 'pets': 0, 'occupancy': 'occupied', 'participates': True, 'opening': 0}
        ops = [{'t': 'init', 'settings': {'name': 'Чужд архив', 'startMonth': '2026-11', 'openingCash': 0, 'fund': {'method': 'off', 'amount': 0}, 'minWage': {}}},
               {'t': 'put', 'c': 'buildings', 'r': {'id': 'b', 'name': 'Б'}}, {'t': 'put', 'c': 'entrances', 'r': {'id': 'e', 'buildingId': 'b', 'name': 'А'}},
               {'t': 'put', 'c': 'categories', 'r': {'id': 'c', 'name': 'Ток', 'method': 'equal'}}, *[{'t': 'put', 'c': 'units', 'r': unit(n)} for n in (1, 2)],
               {'t': 'put', 'c': 'expenses', 'r': {'id': 'x', 'month': '2026-11', 'categoryId': 'c', 'amount': 2000, 'scope': {'level': 'all'}, 'paid': {'from': 'cash'}}},
               {'t': 'close', 'month': '2026-11', 'at': '2026-12-01T10:00:00.000Z', 'charges': [charge('u1', first), charge('u2', second)]}]
        entries = [{'n': n + 1, 'at': '2026-12-01T10:00:00.000Z', 'text': 'x', 'op': op} for n, op in enumerate(ops)]
        body = json.dumps({'format': 'domovapp', 'version': 11, 'exportedAt': '2026-12-02T10:00:00.000Z', 'book': {'id': 'chuzhd', 'name': 'Чужд архив', 'entries': entries, 'people': {}}})
        a.goto(URL + '/start?all')
        a.locator('input[type=file]').first.set_input_files({'name': 'x.json', 'mimeType': 'application/json', 'buffer': body.encode()})

    forged(0, 2000)
    a.get_by_text('В архива има неща, които не се връзват').wait_for()
    ok('RG-148: разместените дялове се виждат преди отварянето', 'Ап. 1: 0,00 € вместо 10,00 €; Ап. 2: 20,00 € вместо 10,00 €' in a.locator('.notice.err li').inner_text(), a.locator('.notice.err').inner_text())
    shot(a, '18-podpraven-arhiv')
    forged(1000.5, 999.5)
    ok('RG-148: повреден архив не се приема', a.get_by_text('Архивът е повреден').first.wait_for() is None)
    a.goto(URL + '/start?all')
    a.locator('input[type=file]').first.set_input_files(arch)
    a.get_by_text('2 файла', exact=False).wait_for()
    ok('RG-148: истинският архив е без забележки', a.locator('.notice.err').count() == 0, a.locator('body').inner_text()[:500])
    a.get_by_role('button', name='Замени и отвори').click()
    a.wait_for_url('**/app')
    a.goto(URL + '/app/documents')
    a.locator('article .files img').wait_for()
    a.get_by_role('button', name='Изтрий').click()
    a.get_by_text('Още няма документи').wait_for()
    a.wait_for_timeout(300)
    ok('RG-83: с документа изчезват и файловете', a.evaluate(files) == 0, a.evaluate(files))

    # Сигнал и отговор
    a.goto(URL + '/app/issues')
    a.get_by_role('button', name='+ Сигнал').click()
    a.get_by_label('Какво не е наред').fill('Не свети на етаж 1')
    a.get_by_role('button', name='Запази', exact=True).click()
    a.get_by_role('button', name='В работа').wait_for()
    pins = lambda: [x.inner_text().split('\n')[0].strip()[:1] for x in a.locator('header nav .pin').all()]
    before = pins()
    a.goto(URL + '/start?all')
    a.locator('.books .pin').first.wait_for()
    ok('RG-162: чакащото се вижда и в списъка със сградите', a.locator('.books .pin').first.inner_text()[:1] == before[-1], (before, a.locator('.books').inner_text()))
    shot(a, '19-znachka-sgradi')
    a.goto(URL + '/app/issues')
    a.get_by_role('button', name='В работа').click()
    a.get_by_label('Отговор').fill('Поръчана е крушка')
    a.locator('article form button.primary').click()
    a.wait_for_timeout(400)
    ok('RG-162: след поемането на сигнала значката намалява', len(before) > 0 and pins() != before, (before, pins()))
    a.locator('ol').get_by_text('Поръчана е крушка').wait_for()
    a.get_by_role('button', name='Оправено').click()
    a.locator('article form button.primary').click()
    a.get_by_text('Оправени (1)').wait_for()
    ok('RG-84: сигналът минава през „В работа“ до „Оправено“', a.get_by_text('Няма отворени сигнали').count() == 1)

    # Снимка на бележката към сметка
    a.goto(URL + '/app/expenses')
    add = a.locator('form.add')
    add.get_by_label('Категория').select_option(index=1)
    add.get_by_label('Сума (€)').fill('5')
    add.locator('input[type=file]').set_input_files({'name': 'b.png', 'mimeType': 'image/png', 'buffer': a.screenshot()})
    add.get_by_role('button', name='Добави сметката').click()
    a.locator('table .files img').wait_for()
    ok('снимката на бележката е до сметката', True)

    # Предаване на управлението в Personal (RG-99): протокол и архив за новия
    a.goto(URL + '/app/settings')
    hand = a.locator('#predavane')
    hand.get_by_role('button', name='Започни').click()
    hand.get_by_label('Новият домоуправител').fill('Нов Примеров')
    hand.get_by_label('Предава (вашето име)').fill('Стар Примеров')
    hand.get_by_label('Ключове').check()
    hand.get_by_role('button', name='Запиши предаването').click()
    hand.get_by_text('Сега изтеглете архива').wait_for()
    a.evaluate("() => { window.print = () => { window.printed = document.getElementById('print').innerText; }; }")
    hand.get_by_role('button', name='Протокол за печат').first.click()
    a.wait_for_function('window.printed')
    paper = a.evaluate('window.printed')
    ok('RG-99: протоколът е с имената и парите', all(x in paper for x in ('Нов Примеров', 'Стар Примеров', 'Ключове', 'Налични пари')), paper[:300])
    ok('RG-99: имената не са в историята', 'Нов Примеров' not in a.evaluate(DB)['raw'])

    # Допитване без профили на съседите: гласовете се вписват, има протокол и решение (RG-74…76)
    a.goto(URL + '/app/news')
    a.get_by_role('button', name='+ Допитване').click()
    a.get_by_label('Въпрос').fill('Да боядисаме ли входа?')
    a.get_by_role('button', name='Прати допитването').click()
    a.get_by_text('Впиши глас, даден').click()
    vote = a.locator('article.poll form')
    vote.get_by_label('Имот').select_option(index=1)
    vote.get_by_role('button', name='Впиши').click()
    a.get_by_text('Гласували 1 от 2').wait_for()
    a.evaluate("window.print = () => { window.printed = [...document.querySelectorAll('table, h1, h2, p')].map(e => e.textContent).join('|') }")
    a.get_by_role('button', name='Протокол за печат').click()
    a.wait_for_function('window.printed')
    paper = a.evaluate('window.printed')
    ok('RG-75: протоколът е готов за печат', 'Протокол от допитване' in paper and 'не е решение на общото събрание' in paper, paper[:200])
    a.get_by_role('button', name='Запиши решение').click()
    a.get_by_role('button', name='Запази', exact=True).click()
    a.get_by_role('heading', name='№ 1. Да боядисаме').wait_for()
    ok('RG-76: решението има номер', a.get_by_text('Още няма записани решения').count() == 0)
    a.goto(URL + '/app')
    ok('таблото казва, че тече допитване', a.get_by_text('Тече 1 допитване').wait_for() is None)

    a.set_viewport_size({'width': 380, 'height': 800})
    a.goto(URL + '/app')
    a.wait_for_timeout(300)
    look.get_by_role('button', name='Таблица').click()
    for r in ('/import', '/import/ai', '/import/other', '/import/excel', '/app/units', '/new', '/app', '/app/payments', '/app/settings', '/app/expenses', '/app/report', '/app/report?unit=x', '/app/table', '/app/table?v=units', '/app/table?v=records', '/app/news', '/app/assembly', '/app/documents', '/app/issues', '/demo'):
        a.goto(URL + r)
        a.wait_for_timeout(300)
        w = a.evaluate('document.documentElement.scrollWidth')
        ok(f'телефон: {r} се събира в екрана', w <= 380, w)
    shot(a, '8-telefon')
    ok('няма грешки в страницата', not errors, errors)
    browser.close()

sys.exit(1 if failed else 0)
