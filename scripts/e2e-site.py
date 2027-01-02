#!/usr/bin/env python3
"""Сайтът: прозорците на снимката, изборът на система, стъпките, връзките и пътят на човек, който вече има книга.

    npm run build
    node node_modules/vite/bin/vite.js preview --port 4173 --strictPort   # в друг терминал
    python3 scripts/e2e-site.py [chromium|webkit]
"""
import json
import os
import re
import shutil
import sys
import tempfile
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright

from screens import bring, catch, github, watch

ENGINE = sys.argv[1] if len(sys.argv) > 1 else 'chromium'
ROOT = Path(__file__).resolve().parent.parent
URL = 'http://localhost:4173'
VERSION = json.loads((ROOT / 'package.json').read_text())['version']
failed = []


def ok(name, cond, info=''):
    print(('✓ ' if cond else '✗ ') + name, '' if cond else info, flush=True)
    if not cond:
        github(name, info)
        failed.append(name)


class Pages(SimpleHTTPRequestHandler):
    """Копие на сайта, което може да се смени, докато браузърът го помни. /start е start.html, както в GitHub Pages."""

    def translate_path(self, path):
        p = super().translate_path(path.split('?')[0].split('#')[0])
        return p + '.html' if not p.endswith('/') and os.path.exists(p + '.html') else p

    def log_message(self, *_):
        pass


watch(6)
with sync_playwright() as p:
    chrome = '/usr/bin/google-chrome'
    kind = getattr(p, ENGINE)
    browser = kind.launch(**({'executable_path': chrome, 'args': ['--no-sandbox']} if ENGINE == 'chromium' and os.path.exists(chrome) else {}))
    errors, missing = [], []

    def tab(**kw):
        ctx = browser.new_context(**{'viewport': {'width': 1280, 'height': 800}, 'locale': 'bg-BG', **kw})
        a = ctx.new_page()
        catch(a, errors)
        a.on('response', lambda r: r.status >= 400 and missing.append(f'{r.status} {r.url}'))
        return ctx, a

    # Без JavaScript: това виждат търсачките
    ctx, a = tab(java_script_enabled=False)
    for path, words in (('/', 'Домовата книга на входа'), ('/features', 'Дели точно, до цент'), ('/demo', 'Запишете плащане'), ('/download', 'На какво ще работи?'), ('/download', 'Server с инсталатор'), ('/download', 'Приключете месеца')):
        a.goto(URL + path)
        ok(f'{path} има съдържание и без JavaScript', words in a.inner_text('main'))
        head = a.evaluate("() => ({title: document.title, n: document.querySelectorAll('title').length, d: [...document.querySelectorAll('meta[name=description]')].map(m => m.content), c: document.querySelector('link[rel=canonical]')?.href, h1: document.querySelectorAll('h1').length})")
        ok(f'{path} има едно заглавие, описание и свой адрес', head['n'] == 1 and len(head['d']) == 1 and 60 < len(head['d'][0]) < 200 and head['c'] == 'https://domovapp.github.io' + path and head['h1'] == 1, head)
    for path, part in (('/install', 'install'), ('/setup', 'setup')):
        page = ctx.request.get(URL + path).text()
        a.goto(URL + path)
        a.wait_for_url(f'**/download#{part}')
        ok(f'{path} и без JavaScript води до „Изтегляне“', 'rel="canonical" href="https://domovapp.github.io/download"' in page)
    ctx.close()

    ctx, a = tab()
    a.goto(URL + '/')
    ok('менюто е от четири имена, а „Демо“ е накрая и е бутон', a.locator('header nav a').all_inner_texts() == ['Начало', 'Какво може', 'Изтегляне', 'Демо'] and a.evaluate("() => { const [d, x] = ['a.demo', 'a:not(.demo):not([aria-current])'].map(q => getComputedStyle(document.querySelector('header nav ' + q)).backgroundColor); return d !== x && d !== 'rgba(0, 0, 0, 0)'; }"), a.locator('header nav a').all_inner_texts())
    box = a.locator('.account')
    ok('първо се вижда имотът, който дължи', 'Ап. 5' in box.inner_text() and 'Дължи 17,65\xa0€' in box.inner_text(), box.inner_text())
    a.get_by_role('button', name='Ап. 7: 2,35 € напред').click()
    ok('друг прозорец показва своята сметка', 'Ап. 7' in box.inner_text() and '2,35\xa0€ напред' in box.inner_text(), box.inner_text())
    a.get_by_role('button', name='Ап. 3: Платено').click()
    ok('платеното е „Платено“', 'Платено' in box.inner_text())
    sums = [int(x.replace(',', '')) for x in re.findall(r'(\d+,\d\d)(?:\s|\\xa0)€', a.locator('.account li').all_inner_texts().__str__())]
    ok('сборът на четирите сметки е 17,65\xa0€', sum(sums) == 1765, sums)

    ok('нито един прозорец не е скрит под картата', a.evaluate("() => [...document.querySelectorAll('.pane')].every(e => { const r = e.getBoundingClientRect(); const t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return e.contains(t); })"))

    # Екраните на програмата, по един за всяка система
    looks = a.locator('section', has=a.locator('.stage'))
    seen = set()
    for name, frame, n in (('Windows', '.window.Windows', 1), ('Mac', '.window.Mac', 1), ('Linux', '.window.Linux', 1), ('NAS', '.window.NAS', 1), ('Телефон, таблет', '.phones', 3)):
        looks.get_by_role('button', name=name, exact=True).click()
        pics = looks.locator(f'{frame} img:not([alt=""])')
        pics.first.scroll_into_view_if_needed()
        a.wait_for_function("() => [...document.querySelectorAll('.stage img')].every(i => i.complete && i.naturalWidth > 0)")
        seen |= {pics.nth(k).get_attribute('src') for k in range(pics.count())}
        ok(f'{name} има свой екран', pics.count() == n and all(pics.nth(k).get_attribute('alt') for k in range(n)), pics.count())
    ok('екраните са различни', len(seen) == 7, seen)

    ok('човек без книга не вижда лентата „На това устройство“', a.get_by_text('На това устройство: „').count() == 0)
    ok('сайтът не прави база на устройството', ENGINE != 'chromium' or a.evaluate("indexedDB.databases().then(d => d.length)") == 0, a.evaluate("indexedDB.databases().then(d => d.map(x => x.name))"))

    # Изтегляне
    pick = a.locator('.hero').get_by_role('group', name='Система')
    names = lambda: [x.rstrip('.') for x in a.locator('.way > p.soft > strong').all_inner_texts()]
    whos = lambda: a.locator('.way .who').all_inner_texts()
    pick.get_by_role('button', name='NAS').click()
    ok('началото: бутонът казва избраната система', a.get_by_role('link', name='Вземи за NAS').count() == 1)
    ok('началото: под избора е само каквото е за нея', names() == ['Server с Docker'], names())
    a.get_by_role('link', name='Вземи за NAS').click()
    ok('началото: бутонът води до първата стъпка', a.url.endswith('#vzemi'), a.url)
    ok('началото: стъпките водят до инсталиране и настройване', [x.get_attribute('href').split('/')[-1] for x in a.locator('.steps a').all()] == ['download#install', 'download#setup'])
    a.get_by_role('link', name='Всички файлове и версии').click()
    a.wait_for_url('**/download#files')
    pick = a.locator('.hero').get_by_role('group', name='Система')
    a.wait_for_function("() => !document.querySelector('.hero').getAnimations({ subtree: true }).length")
    seen = a.evaluate('''() => { const b = [...document.querySelectorAll('.hero .systems button')].find((x) => x.getAttribute('aria-pressed') === 'false');
        let e = b, bg = 'rgba(0, 0, 0, 0)'; while (e && bg === 'rgba(0, 0, 0, 0)') { bg = getComputedStyle(e).backgroundColor; e = e.parentElement; }
        return [getComputedStyle(b).color, bg]; }''')
    ok('имената на системите се четат върху фона', seen[0] != seen[1], seen)
    ok('версията е от package.json', f'версия е {VERSION} от' in a.inner_text('.hero'), a.inner_text('.hero'))
    want = {'Windows': ['Personal в браузъра', 'Server за Windows'], 'Mac': ['Personal в браузъра', 'Server за Mac'], 'Linux': ['Personal в браузъра', 'Server за Linux'], 'NAS': ['Server с Docker'], 'Телефон, таблет': ['Personal на телефона', 'Моята сметка, за съседи']}
    for name, rows in want.items():
        pick.get_by_role('button', name=name).click()
        got = names()
        ok(f'{name}: само каквото е за него', got == rows, got)
        first = {'NAS': ['Целият вход онлайн'], 'Телефон, таблет': ['Един телефон', 'Съсед съм']}.get(name, ['Един компютър', 'Целият вход онлайн'])
        ok(f'{name}: първо пише какво получава човек', whos() == first, whos())
        ok(f'{name}: под името пише с едно изречение кой го ползва', a.locator('.way .name').count() == len(rows) and all(a.locator('.way .name').all_inner_texts()))
        ok(f'{name}: Docker е на един ред под файла, без да се натрапва', a.locator('.way .foot', has_text='compose.yaml').count() == (1 if name in ('Windows', 'Mac', 'Linux') else 0))
    pick.get_by_role('button', name='Windows').click()
    ok('това, което още го няма, няма бутон', a.locator('.way .foot', has_text='още се подготвя').locator('a').count() == 0 and a.locator('.way .foot', has_text='още се подготвя').count() == 1)
    ok('разликата между трите варианта е на „Изтегляне“', [x.split()[0] for x in a.locator('.vars article h3').all_inner_texts()] == ['Personal', 'Server', 'Cloud'] and 'Предстои' in a.inner_text('.vars .cloud'), a.locator('.vars article h3').all_inner_texts())
    old = a.locator('.log details')
    ok('по-старите версии са свити, а се отварят', old.count() == 2 and not old.first.locator('ul, p').first.is_visible() and old.first.locator('summary').click() is None and old.first.locator('ul, p').first.is_visible(), old.count())
    for name in ('Празен шаблон', 'Попълнен пример', 'Обява за таблото'):
        href = a.locator('article', has_text=name).locator('a').get_attribute('href')
        size = a.evaluate('async u => { const r = await fetch(u); return r.ok ? (await r.arrayBuffer()).byteLength : 0; }', href)
        ok(f'„{name}“ се сваля', size > 20_000, (href, size))

    # С VITE_RELEASE сайтът е като публикувания: файловете са с версията в името (RG-178).
    rel = os.environ.get('VITE_RELEASE', '')
    for name, file in (('Linux', 'Domovapp-Server-Linux-x64.deb'), ('Mac', 'Domovapp-Server-Mac.pkg'), ('Windows', 'Domovapp-Server-Setup.exe')):
        stem, ext = os.path.splitext(file)
        file = f'download/v{rel}/{stem}_{rel}{ext}' if rel else f'latest/download/{file}'
        pick.get_by_role('button', name=name).click()
        ok(f'{name}: стъпките надолу са за същата система', a.locator('#install').get_by_role('group', name='Система').get_by_role('button', name=name).get_attribute('aria-pressed') == 'true')
        exe = a.locator('.way', has_text=f'Server за {name}')
        ok(f'{name}: инсталаторът е от последното издание в GitHub', exe.get_by_role('link', name='Изтегли .').get_attribute('href').endswith(f'/releases/{file}'))

    # Инсталиране
    exe.locator('.act').get_by_role('link', name='Как се инсталира').click()
    a.wait_for_url('**/download#windows')
    inst, steps = a.locator('#install'), a.locator('#install .step')
    inst.get_by_role('heading', name='Server с инсталатор').wait_for()
    lit = lambda name: a.wait_for_function("n => document.querySelector('.parts [aria-current]')?.innerText.includes(n)", arg=name) and True
    top = lambda s: a.evaluate("s => Math.round(document.querySelector(s).getBoundingClientRect().top)", s)
    ok('„Как се инсталира“ слиза до стъпките, а лентата показва къде сте', lit('Инсталиране') and abs(top('#install') - 60) < 6, top('#install'))
    for name, word in (('Linux', 'sudo apt install'), ('Mac', 'Open Anyway'), ('Windows', 'Run anyway')):
        inst.get_by_role('group', name='Система').get_by_role('button', name=name).click()
        text = inst.locator('.main').inner_text()
        ok(f'{name}: четири стъпки без Docker', steps.count() == 4 and word in text and 'Docker' not in text, text[:300])
        if name != 'Linux':
            ok(f'{name}: файлът се сваля и от първата стъпка', '/Domovapp-Server-' in steps.first.locator('a.file').get_attribute('href'))
    ok('смяната надолу не пипа избора горе', pick.get_by_role('button', name='Windows').get_attribute('aria-pressed') == 'true')
    inst.get_by_role('button', name='Server с Docker').click()
    inst.get_by_role('group', name='Система').get_by_role('button', name='Windows').click()
    ok('на Windows са пет стъпки с Docker Desktop', steps.count() == 5 and 'Docker Desktop' in steps.first.inner_text() and steps.nth(1).locator('a.file').count() == 1)
    inst.get_by_role('button', name='Linux', exact=True).click()
    ok('на Linux файлът се сваля с команда', 'curl -LO' in steps.nth(1).inner_text())
    inst.get_by_role('button', name='Personal').click()
    ok('Personal е в три стъпки', steps.count() == 3 and 'domovapp.github.io/start' in steps.first.inner_text())
    ok('настройването е за същия вариант', a.locator('#setup .modes').get_by_role('button', name='Personal').get_attribute('aria-pressed') == 'true')
    if ENGINE == 'chromium':
        ctx.grant_permissions(['clipboard-read', 'clipboard-write'])
        inst.get_by_role('button', name='Копирай').first.click()
        a.get_by_role('button', name='Копирано').wait_for()
        ok('командата се копира', a.evaluate('navigator.clipboard.readText()') == 'domovapp.github.io/start')
    a.goto(URL + '/install#phone')
    a.wait_for_url('**/download#phone')
    inst.get_by_role('heading', name='На телефона', exact=True).wait_for()
    ok('старият адрес /install#phone отваря стъпките за телефон', steps.count() == 3 and lit('Инсталиране'))
    ok('на компютър има код за телефона', a.get_by_role('img', name='Код с адреса').count() == 1)

    # Настройване
    a.goto(URL + '/setup')
    a.wait_for_url('**/download#setup')
    sets = a.locator('#setup .step')
    ok('старият адрес /setup води до настройването', lit('Настройване') and abs(top('#setup') - 60) < 6, top('#setup'))
    ok('Server има 13 стъпки', sets.count() == 13 and '13 стъпки' in a.inner_text('#setup aside'))
    a.locator('#setup .modes').get_by_role('button', name='Personal').click()
    ok('Personal има 8 стъпки, подредени от 1', a.locator('#setup .step .no').all_inner_texts() == list('12345678') and '8 стъпки' in a.inner_text('#setup aside'))
    ok('отворена е само първата', [x.evaluate('e => e.open') for x in sets.all()] == [True] + [False] * 7)
    a.locator('#close summary').click()
    ok('стъпката се отваря с натискане', a.locator('#close').get_by_text('Месецът се заключва').is_visible())
    a.goto(URL + '/setup#personal')
    a.wait_for_url('**/download#setup-personal')
    a.wait_for_function("() => document.querySelectorAll('#setup .step').length === 8")
    a.goto('about:blank')
    a.goto(URL + '/setup#close')
    a.wait_for_url('**/download#close')
    a.locator('#close').get_by_text('Месецът се заключва').wait_for()
    ok('старите връзки към стъпка я отварят', 60 <= top('#close') < 400, top('#close'))
    bar = a.locator('nav.parts')
    for name, part in (('Инсталиране', 'install'), ('Настройване', 'setup'), ('Изтегляне', 'vzemi')):
        bar.get_by_role('link', name=name).click()
        ok(f'лентата горе води до „{name}“', lit(name) and a.evaluate('location.hash') == '#' + part and bar.bounding_box()['y'] < 90, bar.bounding_box())

    # Какво може
    a.goto(URL + '/')
    a.get_by_role('link', name='Всичко, което може Domovapp').click()
    a.wait_for_url('**/features')
    ok('„Какво може“ има пет части', a.locator('.part').count() == 5 and a.locator('.part li').count() > 30, a.locator('.part li').count())
    ok('пише кое е само в Server', a.locator('#money li', has_text='Сметки от пощата').locator('.srv').count() == 1 and a.locator('#money li', has_text='Касата').first.locator('.srv').count() == 0)
    a.get_by_role('link', name='За съседа').click()
    ok('бутоните горе водят до частите', a.evaluate('location.hash') == '#folk' and a.locator('#folk h2').is_visible())
    a.goto(URL + '/')
    a.get_by_role('link', name='Внеси данни').click()
    a.get_by_role('heading', name='Откъде идват данните ви?').wait_for()
    ok('„Имате таблица?“ води до внасянето', a.url.endswith('/import'), a.url)

    # С думата „Дължи“ сумата е без минус, и в програмата, и на сайта (RG-165)
    a.goto(URL + '/app?demo')
    a.locator('.facade .win.owes').first.click()
    ok('демото: „Дължи“ е без минус и се казва веднъж', re.fullmatch(r'Дължи \d[\d\s]*,\d\d €', ' '.join(a.locator('.bal').inner_text().split())) is not None and a.locator('.acc .badge').count() == 0, a.locator('.acc').inner_text()[:200])
    a.locator('.facade .win.paid').first.click()
    ok('демото: платеното е „Платено напред“ или нула', re.match(r'(Платено напред\s)?\d', a.locator('.bal').inner_text()) is not None, a.locator('.bal').inner_text())

    # Всички вътрешни връзки и картинки
    links = set()
    for path in ('/', '/features', '/demo', '/download'):
        a.goto(URL + path)
        links |= set(a.eval_on_selector_all('a[href]', f"l => l.map(x => x.href.split('#')[0]).filter(h => h.startsWith('{URL}'))"))
        for img in a.locator('main img').all():
            img.scroll_into_view_if_needed()
        a.wait_for_load_state('networkidle')
        bad = a.eval_on_selector_all('img', 'l => l.filter(i => i.complete && !i.naturalWidth).map(i => i.src)')
        ok(f'{path}: всички снимки се виждат и имат описание', not bad and a.eval_on_selector_all('img', "l => l.every(i => i.hasAttribute('alt'))"), bad)
    bad = [u for u in links if ctx.request.get(u).status != 200]
    ok(f'всичките {len(links)} вътрешни връзки работят', not bad, bad)

    # Човек, който вече води книга тук
    a.goto(URL + '/start')
    a.get_by_role('button', name='Създай сграда').wait_for()
    a.goto(URL + '/import/excel')
    a.locator('input[type=file]').set_input_files(ROOT / 'static/shablon/domovapp-primer-popalnen.xlsx')
    bring(a)
    a.wait_for_url('**/app')
    a.goto(URL + '/')
    a.get_by_text('На това устройство: „').click()
    a.wait_for_url('**/app')
    a.locator('.facade').first.wait_for()
    ok('от сайта се стига до книгата с едно натискане', True)
    ctx.close()

    # Старата икона на началния екран отваря „/“: човекът отива в приложението, а не на сайта
    ctx, a = tab()
    a.add_init_script("const m = window.matchMedia.bind(window); window.matchMedia = q => q.includes('standalone') ? { matches: true, addEventListener() {}, removeEventListener() {} } : m(q);")
    a.goto(URL + '/')
    a.wait_for_url('**/start')
    ok('от иконата на началния екран се отваря приложението', True)
    man = json.loads((ROOT / 'build/manifest.webmanifest').read_text())
    ok('иконата остава същата след обновяване', man['id'] == '/' and man['start_url'] == './start', man)
    ctx.close()

    # Нова версия: сайтът се вижда нов веднага, а приложението казва, че има обновяване
    copy = Path(tempfile.mkdtemp()) / 'build'
    shutil.copytree(ROOT / 'build', copy)
    server = ThreadingHTTPServer(('localhost', 0), partial(Pages, directory=str(copy)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    here = f'http://localhost:{server.server_port}'
    ctx, a = tab()
    a.goto(here + '/')
    a.evaluate("navigator.serviceWorker.ready.then(() => new Promise(done => navigator.serviceWorker.controller ? done(1) : navigator.serviceWorker.addEventListener('controllerchange', () => done(1))))")
    for page, was, now in (('index.html', '<title>Domovapp: безплатна', '<title>НОВО: безплатна'), ('_app/version.json', None, '{"version":"nova"}')):
        text = (copy / page).read_text()
        assert was is None or was in text
        (copy / page).write_text(text.replace(was, now) if was else now)
    seen = ctx.request.get(here + '/').text()
    ok('сайтът се взима пресен, а не от запазеното', 'НОВО:' in seen and a.evaluate("async () => (await (await caches.open((await caches.keys())[0])).match('/')).text()").count('НОВО:') == 0 and a.goto(here + '/').text().count('НОВО:') == 1)
    a.goto(here + '/start')
    a.get_by_text('Има нова версия на Domovapp.').wait_for(timeout=8000)
    ok('приложението казва веднага, че има нова версия', True)
    # Отворено е приложението: новата версия чака. Отворен е само сайтът: поема веднага.
    names = 'async () => (await caches.keys()).sort()'
    worker = copy / 'service-worker.js'
    old = a.evaluate(names)
    stamp = old[0].removeprefix('domovapp-')
    text = worker.read_text() + '\n// нова\n'
    assert stamp in text, 'версията не е в service-worker.js'
    worker.write_text(text.replace(stamp, 'nova'))
    a.evaluate('async () => { const r = await navigator.serviceWorker.getRegistration(); await r.update(); await new Promise(d => setInterval(() => r.waiting && d(1), 50)); }')
    a.wait_for_timeout(500)
    ok('докато приложението е отворено, новата версия чака', a.evaluate('async () => !!(await navigator.serviceWorker.getRegistration()).waiting') and old[0] in a.evaluate(names), a.evaluate(names))
    a.goto(here + '/')
    worker.write_text(text.replace(stamp, 'nova2'))
    a.evaluate('async () => { const r = await navigator.serviceWorker.getRegistration(); await r.update(); }')
    a.wait_for_function("async () => (await caches.keys()).join() === 'domovapp-nova2'", timeout=10000)
    ok('когато е отворен само сайтът, новата версия поема сама', True)
    a.evaluate('window.__same = 1')
    a.locator('a[href$="/start"]').first.click()
    a.wait_for_url('**/start')
    ok('от сайта в приложението се минава с ново зареждане', a.evaluate('window.__same === undefined'))
    a.evaluate('window.__same = 1')
    a.get_by_role('button', name='Създай сграда').click()
    a.locator('a[href$="/new"]').first.click()
    a.wait_for_url('**/new')
    ok('вътре в приложението няма ново зареждане', a.evaluate('window.__same === 1'))
    # Сайтът наистина спира да отговаря. set_offline в WebKit отказва и запазените страници (microsoft/playwright#42775).
    server.shutdown()
    server.server_close()
    ok('без интернет сайтът се отваря от запазеното', 'Domovapp: безплатна' in a.goto(here + '/').text())
    ctx.close()

    # Инсталиране на телефона. Самият въпрос на Chrome не се вижда тук, затова събитието е подменено.
    IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1'
    ANDROID = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36'
    phone = {'viewport': {'width': 390, 'height': 800}, 'service_workers': 'block'}
    ctx, a = tab(**phone, user_agent=IPHONE)
    a.goto(URL + '/start')
    card = a.get_by_role('region', name='Сложете Domovapp на телефона')
    card.wait_for()
    ok('iPhone: три стъпки на началния екран на приложението', card.locator('li').count() == 3 and 'Към началния екран' in card.inner_text())
    ok('iPhone: нищо не излиза встрани', a.evaluate('document.documentElement.scrollWidth') <= 390)
    card.get_by_role('button', name='По-късно').click()
    a.reload()
    a.get_by_role('button', name='Създай сграда').wait_for()
    ok('„По-късно“ се помни', card.count() == 0)
    a.goto(URL + '/install')
    a.get_by_role('heading', name='На телефона', exact=True).wait_for()
    ok('страницата за инсталиране познава телефона', card.count() == 1 and card.get_by_role('button', name='По-късно').count() == 0)
    ctx.close()
    ctx, a = tab(**phone, user_agent=ANDROID)
    a.goto(URL + '/start')
    card = a.get_by_role('region', name='Сложете Domovapp на телефона')
    card.wait_for()
    a.evaluate("() => { const e = new Event('beforeinstallprompt', { cancelable: true }); e.prompt = async () => { window.asked = 1; dispatchEvent(new Event('appinstalled')); return { outcome: 'accepted' }; }; dispatchEvent(e); }")
    card.get_by_role('button', name='Инсталирай').click()
    a.get_by_text('Иконата на Domovapp е при другите приложения').wait_for()
    ok('Android: инсталира се с един бутон', a.evaluate('window.asked') == 1)
    ctx.close()
    ctx, a = tab(**phone, user_agent=ANDROID.replace('; K)', '; K; wv)') + ' Viber/25')
    a.goto(URL + '/start')
    a.get_by_text('Отваряне в браузъра').wait_for()
    ok('вътре във Viber казва да се отвори в браузъра', True)
    ctx.close()

    ok('няма липсващи файлове', not missing, missing[:3])
    ok('няма грешки в страницата', not errors, errors[:3])
    browser.close()

print(f'\nГрешни: {len(failed)}')
sys.exit(1 if failed else 0)
