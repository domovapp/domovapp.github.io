#!/usr/bin/env python3
"""Пътят на съседа (RG-122…RG-132): сградата с избора кой какво вижда → код на екрана → камерата → „Да, това съм аз“ → сметката му.

    npm run build:server && python3 scripts/e2e-enter.py [chromium|webkit] [папка за снимки]

В Chromium камерата е видео с истинския код, което браузърът подава вместо обектива. WebKit няма такава и чете от снимка.
"""
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

from screens import CHECK, SIZES, catch, children, entered, watch
OWN = "window.own = (u, o = {}) => fetch(u, { ...o, headers: { 'x-domovapp-format': '99', ...o.headers } })"  # заявка като от приложението

ROOT = Path(__file__).resolve().parent.parent
ENGINE = sys.argv[1] if len(sys.argv) > 1 else 'chromium'
SHOTS = Path(sys.argv[2]) if len(sys.argv) > 2 else None
PORT = 4186
URL = f'http://localhost:{PORT}'
PASS = 'дълга парола 1'
TMP = Path(tempfile.mkdtemp())
LENS = TMP / 'obektiv.y4m'
failed = []
watch(5)


def ok(name, cond, info=''):
    print(('✓ ' if cond else '✗ ') + name, '' if cond else info, flush=True)
    if not cond:
        failed.append(name)


def shot(page, name, full=True):
    if SHOTS:
        SHOTS.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=SHOTS / f'{name}.png', full_page=full)


env = {**os.environ, 'PORT': str(PORT), 'DATA_DIR': str(TMP / 'data')}
proc = subprocess.Popen(['node', '--disable-warning=ExperimentalWarning', 'server/main.ts'], cwd=ROOT, env=env, stdout=subprocess.PIPE, text=True)
children.append(proc)
out = ''
while 'Код:' not in out:
    line = proc.stdout.readline()
    assert line, 'Сървърът не тръгна:\n' + out
    out += line
setup = re.search(r'Код: (\S+)', out)[1]
chrome = '/usr/bin/google-chrome'
ways = {'executable_path': chrome} if ENGINE == 'chromium' and os.path.exists(chrome) else {}
film = ENGINE == 'chromium' and shutil.which('ffmpeg')

try:
    with sync_playwright() as p:
        kind = getattr(p, ENGINE)
        browser = kind.launch(**ways, **({'args': ['--no-sandbox']} if ENGINE == 'chromium' else {}))
        errors = []

        def person(w=390, h=844, by=None, **k):
            page = (by or browser).new_context(viewport={'width': w, 'height': h}, locale='bg-BG', timezone_id='Europe/Sofia', **k).new_page()
            page.add_init_script(OWN)
            catch(page, errors)
            page.on('dialog', lambda d: d.accept())
            return page

        # Домоуправителят: профил и сграда с избора какво виждат съседите (RG-131)
        a = person(1200, 900)
        a.goto(URL + '/login')
        a.get_by_label('Код от сървъра').fill(setup)
        a.get_by_label('Име', exact=True).fill('Мария Примерова')
        a.get_by_label('Имейл').fill('maria@example.com')
        a.get_by_label('Нова парола').fill(PASS)
        a.get_by_role('button', name='Създай профила').click()
        entered(a)
        a.goto(URL + '/new')
        a.get_by_label('Име (как я наричате)').fill('Вход Измислен')
        ok('отначало съседите не виждат кой дължи', a.get_by_label('Не, всеки вижда само своята сметка').is_checked())
        a.get_by_label('Да, само номерата').check()
        call = a.get_by_label('Телефон, на който съседите')
        call.fill('Мария')
        call.blur()
        ok('думи не стават телефон', a.get_by_text('Телефонът се пише с цифри').count() == 1)
        call.fill('0888 000 555')
        call.blur()
        shot(a, 'a1-sazdavane')
        a.get_by_role('button', name=re.compile(r'^Създай \(')).click()
        a.wait_for_url('**/app/units')
        book = a.evaluate("async () => (await (await own('/api/books')).json())[0].id")
        st = a.evaluate("async (id) => (await (await own('/api/books/' + id)).json())", book)
        text = str(st.get('entries') or st['book']['entries'])
        ok('изборът е в сградата, а телефонът не е в историята', "'showDebts': True" in text and '000 555' not in text)
        units = {e['op']['r']['number']: e['op']['r']['id'] for e in (st.get('entries') or st['book']['entries']) if e['op']['t'] == 'put' and e['op']['c'] == 'units'}

        # Иконата отваря направо сградата (RG-122)
        a.goto(URL + '/')
        a.wait_for_url('**/app')
        a.get_by_role('link', name='Всички сгради').wait_for()
        ok('от началната страница се влиза направо в сградата', a.get_by_role('link', name='Всички сгради').count() == 1)
        a.get_by_role('link', name='Всички сгради').click()
        a.get_by_role('heading', name='Вашите етажни собствености').wait_for()
        a.wait_for_timeout(500)
        ok('списъкът не се затваря сам', 'start' in a.url and a.locator('.books li').count() == 1, a.url)
        a.get_by_role('button', name='Отвори', exact=True).click()
        a.wait_for_url('**/app')

        # Код от екрана на домоуправителя (RG-129)
        a.goto(f'{URL}/app/unit?id={units["5"]}')
        a.get_by_role('heading', name='Достъп на съседа').wait_for()
        ok('още никой не е влязъл', a.get_by_text('Никой още не е влязъл').count() == 1)
        a.set_viewport_size({'width': 390, 'height': 844})
        with a.expect_response(lambda r: r.url.endswith('/notes')) as got:
            a.get_by_role('button', name='Покажи код на съседа').click()
        code = got.value.json()['notes'][0]['code']
        qr = a.locator('dialog .qr svg')
        qr.wait_for()
        a.wait_for_timeout(300)
        ok('кодът се побира на телефона', not a.evaluate(CHECK) and qr.bounding_box()['width'] >= 300, a.evaluate(CHECK))
        shot(a, 'a2-kod-na-ekrana', False)
        picture = TMP / 'kod.png'
        qr.screenshot(path=picture)

        # Съседът: без адрес, без парола — камерата (RG-123)
        if film:
            subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-loop', '1', '-i', picture, '-t', '1', '-r', '10', '-vf', 'scale=420:420,pad=1280:720:(ow-iw)/2:(oh-ih)/2:gray,format=yuv420p', LENS], check=True)
            eye = kind.launch(**ways, args=['--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', f'--use-file-for-fake-video-capture={LENS}'])
        else:
            eye = browser
        n = person(by=eye)
        n.goto(URL + '/')
        n.get_by_role('button', name='Сканирай кода').wait_for()
        shot(n, 'n1-parvi-ekran')
        if film:
            n.get_by_role('button', name='Сканирай кода').click()
        else:
            # Без камера бутонът казва защо и остава снимката.
            n.get_by_role('button', name='Сканирай кода').click()
            n.get_by_role('alert').wait_for()
            n.locator('.scan input[type=file]').set_input_files(picture)
        n.get_by_role('button', name='Да, това съм аз').wait_for()
        ok('камерата прочете кода и пита едно нещо', n.locator('h1').inner_text() == 'Апартамент 5. Вие ли сте?', n.locator('h1').inner_text())
        ok('преди да влезе, знае, че другите ще виждат дали дължи', n.get_by_text('Те виждат само номера на имота').count() == 1)
        ok('кодът не остава в адреса', '#' not in n.url and code.replace('-', '') not in n.url)
        ok('камерата е спряна', n.locator('video').count() == 0)
        shot(n, 'n2-vie-li-ste')
        n.get_by_role('button', name='Да, това съм аз').click()
        n.locator('.sum').wait_for()
        ok('вижда сметката си без телефон, ПИН и повече въпроси', n.url.endswith('/home') and 'Всичко е платено' in n.locator('.sum').inner_text() and n.get_by_role('heading', name='Вашите лични данни').count() == 0)
        ok('сумата е едра', n.evaluate("() => parseFloat(getComputedStyle(document.querySelector('.sum .big')).fontSize)") >= 32)
        ok('обажда се с един бутон', n.get_by_role('link', name='Обади се на домоуправителя').get_attribute('href') == 'tel:0888000555')
        a.get_by_text('Съседът влезе.').wait_for()
        ok('домоуправителят вижда, че съседът е влязъл', True)
        shot(a, 'a3-vlezna', False)
        a.get_by_role('button', name='Готово').click()
        a.get_by_text('Влязъл е 1 телефон или компютър').wait_for()

        # Дълг и новина: големият ред и кратките новини
        a.set_viewport_size({'width': 1200, 'height': 900})
        a.evaluate("""async (id) => {
          const b = await (await own('/api/books/' + id)).json();
          const cat = b.entries.find(e => e.op.t === 'put' && e.op.c === 'categories').op.r.id;
          const month = new Date().toISOString().slice(0, 7);
          const ops = [{ op: { t: 'put', c: 'expenses', r: { id: 'e-proba', month, categoryId: cat, amount: 35300, scope: { level: 'all' }, paid: { from: 'cash' } } }, text: 'Разход' }, { op: { t: 'put', c: 'posts', r: { id: 'p-proba', date: month + '-01', title: 'Чистим мазето в събота' } }, text: 'Обява' }];
          const r = await own('/api/books/' + id + '/ops', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ rev: b.rev, items: ops }) });
          if (!r.ok) throw new Error(await r.text());
        }""", book)
        n.reload()
        n.locator('.sum.owes').wait_for()
        ok('дългът е първото нещо на екрана', 'Дължите 17,65' in ' '.join(n.locator('.sum').inner_text().split()), n.locator('.sum').inner_text())
        ok('новината е на същия екран', n.get_by_text('Чистим мазето в събота').count() == 1)
        n.wait_for_timeout(300)
        shot(n, 'n3-smetka')
        n.get_by_role('button', name='Входът').click()
        n.locator('.facade, .win').first.wait_for()
        ok('по избора при създаването се вижда кой дължи, само по номер', n.locator('.win.owes').count() > 5, n.locator('.win.owes').count())
        shot(n, 'n4-vhodat')
        n.goto(URL + '/')
        n.wait_for_url('**/home')
        ok('иконата води съседа при сметката му', True)

        # Второ устройство със същата бележка е в същия профил
        a.goto(URL + '/app/neighbors')
        a.evaluate('window.print = () => {}')
        a.get_by_label('Всички имоти').check()
        with a.expect_response(lambda r: r.url.endswith('/notes')) as got:
            a.get_by_role('button', name='Направи и отпечатай').click()
        notes = {i: x['code'] for x in got.value.json()['notes'] for i in x['units']}
        a.wait_for_timeout(300)
        note = notes[units['5']].replace('-', '')
        d = person()
        d.goto(f'{URL}/login#k-{note}')
        d.get_by_role('button', name='Да, това съм аз').click()
        d.locator('.sum').wait_for()
        a.reload()
        row = a.locator('tr', has_text='Ап. 5').first
        row.get_by_text('2 устройства').wait_for()
        ok('двата телефона са един съсед с бележка', a.locator('tr', has_text='2 устройства').count() == 1 and 'бележката' in row.inner_text(), row.inner_text())
        shot(a, 'a4-sasedi')

        # Управителят сканира бележката, докато е влязъл (RG-130)
        a.goto(f'{URL}/login#k-{notes[units["7"]].replace("-", "")}')
        a.get_by_role('button', name='Виж го както съседа').wait_for()
        ok('на управителя се казва за кого е бележката', 'Влезли сте като домоуправител' in a.locator('section').inner_text())
        shot(a, 'a5-belezhka-pri-upravitel')
        a.get_by_role('button', name='Виж го както съседа').click()
        a.locator('.sum').wait_for()
        ok('вижда екрана на съседа, но само гледа', a.get_by_text('Само гледане').count() == 1 and a.get_by_role('button', name='Изход').count() == 0 and a.get_by_role('button', name='Профил').count() == 0)
        shot(a, 'a6-kakto-saseda')
        a.get_by_role('button', name='Новини', exact=True).click()
        ok('няма бутони, които пишат', a.get_by_role('button', name='Съобщи за повреда').count() == 0)
        a.get_by_role('button', name='Входът').click()
        a.locator('article.rep').wait_for()
        a.get_by_role('button', name='Назад към книгата').click()
        a.wait_for_url('**/app/unit?id=*')
        a.get_by_role('heading', name='Достъп на съседа').wait_for()
        ok('връща се в книгата', True)

        # Изгубен телефон (RG-126)
        a.goto(f'{URL}/app/unit?id={units["5"]}#dostap')
        a.get_by_text('Влезли са 2 телефона').wait_for()
        a.evaluate('window.print = () => {}')
        a.get_by_text('Изгубен телефон или бележка').click()
        a.get_by_label('Спри и всички 2 устройства').check()
        with a.expect_response(lambda r: r.url.endswith('/notes')) as got:
            a.get_by_role('button', name='Нова бележка за печат').click()
        fresh = got.value.json()['notes'][0]['code'].replace('-', '')
        a.get_by_text('Спрени са 2 устройства').wait_for()
        a.wait_for_timeout(300)
        ok('спрените телефони излизат', n.evaluate("async () => (await fetch('/api/home')).status") == 401)
        d.goto(f'{URL}/login#k-{note}')
        d.get_by_role('alert').wait_for()
        ok('старата бележка вече не отваря', d.get_by_role('button', name='Да, това съм аз').count() == 0)
        d.goto(f'{URL}/login#k-{fresh}')
        d.get_by_role('button', name='Да, това съм аз').click()
        d.locator('.sum').wait_for()
        ok('с новата бележка е пак при своята сметка', 'Ап. 5' in d.locator('.sum').inner_text())

        # Изборът се сменя после от „Съседи“
        a.goto(URL + '/app/neighbors')
        a.get_by_label('Не, всеки вижда само своята сметка').check()
        a.wait_for_timeout(500)
        d.goto(URL + '/home?t=house')
        d.locator('.win').first.wait_for()
        ok('изключено: чуждите имоти са без цвят', d.locator('.win.owes').count() <= 1, d.locator('.win.owes').count())

        # Изход без ПИН предупреждава (приема се от person())
        d.goto(URL + '/home')
        asked = []
        d.on('dialog', lambda x: asked.append(x.message))
        d.get_by_role('button', name='Изход').click()
        d.get_by_role('button', name='Сканирай кода').wait_for()
        ok('изходът казва, че ще трябва бележката', any('бележката' in x for x in asked), asked)

        # iPhone: иконата носи еднократен запис и отваря същия профил (RG-127)
        i = person(user_agent='Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1')
        i.goto(f'{URL}/login#k-{notes[units["2"]].replace("-", "")}')
        i.get_by_role('button', name='Да, това съм аз').click()
        i.locator('.sum').wait_for()
        i.wait_for_timeout(300)
        link = i.evaluate("() => { const l = document.querySelector('link[rel=manifest]'); return [new URL(l.href).pathname, l.crossOrigin]; }")
        ok('на iPhone иконата е на съседа', link == ['/api/manifest', 'use-credentials'], link)
        ok('пита за иконата, под сумата', i.get_by_role('region', name='Сложете Domovapp на телефона').count() == 1)
        i.wait_for_timeout(300)
        shot(i, 'n5-iphone')
        start = i.evaluate("async () => (await (await fetch('/api/manifest')).json()).start_url")
        j = person()
        j.goto(URL + start)
        j.locator('.sum').wait_for()
        ok('иконата отваря същия профил, а адресът е чист', 'Ап. 2' in j.locator('.sum').inner_text() and '#' not in j.url, j.url)
        j.goto('about:blank')
        j.goto(URL + start)
        j.locator('.sum').wait_for()
        ok('и всеки следващ път', j.url.endswith('/home'), j.url)
        again = person()
        again.goto(URL + start)
        again.get_by_role('button', name='Сканирай кода').wait_for()
        ok('същият адрес не отваря нищо на друг телефон', again.locator('.sum').count() == 0)

        # Известията се предлагат на първия екран, а с „Изход“ спират (RG-177). Услугата на Google е заместена, сървърът е истинският.
        PUSH = '''
            const m = window.matchMedia.bind(window); window.matchMedia = q => q.includes('standalone') ? { matches: true, addEventListener() {}, removeEventListener() {} } : m(q);
            if (location.protocol !== 'about:') { const mem = localStorage, sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/proba', options: {}, toJSON: () => ({ endpoint: sub.endpoint, keys: { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' } }), unsubscribe: async () => (mem.removeItem('proba-sub'), true) };
            Object.defineProperty(Notification, 'permission', { get: () => mem.getItem('proba-perm') ?? 'default' });
            Notification.requestPermission = async () => (mem.setItem('proba-perm', 'granted'), 'granted');
            PushManager.prototype.subscribe = async () => (mem.setItem('proba-sub', '1'), sub);
            PushManager.prototype.getSubscription = async () => mem.getItem('proba-sub') ? sub : null; }
        '''
        code = lambda no: a.evaluate("async ([id, u]) => (await (await own('/api/books/' + id + '/notes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ units: [u], temp: true }) })).json()).notes[0].code", [book, units[no]]).replace('-', '')
        told = lambda: a.evaluate("async id => (await (await own('/api/books/' + id + '/residents')).json()).list.filter(r => r.push).map(r => r.unit)", book)
        bell = person()
        bell.add_init_script(PUSH)

        def come(no):
            bell.goto('about:blank')
            bell.goto(f'{URL}/login#k-{code(no)}')
            bell.get_by_role('button', name='Да, това съм аз').click()
            bell.locator('.sum').wait_for()

        ask = bell.get_by_role('heading', name='Да ви известяваме ли?')
        come('2')
        ask.wait_for()
        for name, (w, h, font) in SIZES.items():
            bell.set_viewport_size({'width': w, 'height': h})
            bell.evaluate('f => (document.documentElement.style.fontSize = f + "%")', font)
            bad = bell.evaluate(CHECK)
            ok(f'{name} {w}: първият екран пита за известия', not bad, bad)
        bell.evaluate('document.documentElement.style.fontSize = ""')
        bell.set_viewport_size({'width': 390, 'height': 844})
        if SHOTS:
            bell.evaluate("document.querySelectorAll('.sum .whole, .bal .whole').forEach(e => (e.textContent = '12\\u00a0345,67\\u00a0€'))")
            bell.screenshot(path=SHOTS / 'n6-izvestia.png', full_page=True)
        bell.get_by_role('button', name='Включи известията').click()
        bell.get_by_text('Известията са включени.').wait_for()
        ok('телефонът е записан при този съсед', told() == [units['2']], told())
        bell.reload()
        bell.locator('.sum').wait_for()
        bell.wait_for_timeout(500)
        ok('после не пита пак', ask.count() == 0)
        bell.get_by_role('button', name='Изход').click()
        bell.wait_for_url('**/login**')
        ok('след „Изход“ известията на този съсед спират', told() == [], told())
        come('4')
        ask.wait_for()
        ok('следващият на същия телефон решава сам', told() == [], told())
        bell.get_by_role('button', name='Не сега').click()
        bell.reload()
        bell.locator('.sum').wait_for()
        bell.wait_for_timeout(500)
        ok('„Не сега“ не пита при всяко отваряне', ask.count() == 0)
        bell.context.close()

        # Размерите
        last = notes[units['3']].replace('-', '')
        for name, (w, h, font) in SIZES.items():
            s = person(w, h)
            for path in ('/login', f'/login#k-{last}'):
                s.goto('about:blank')
                s.goto(URL + path)
                s.wait_for_load_state('networkidle')
                if '#' in path:
                    s.get_by_role('button', name='Да, това съм аз').wait_for()
                if font != 100:
                    s.add_style_tag(content=f':root {{ font-size: {font}% }}')
                # Голяма сума: цяла на един ред и под думата (RG-176).
                big = s.evaluate("() => { const l = [...document.querySelectorAll('.sum .whole, .bal .whole')]; l.forEach(e => (e.textContent = '12\\u00a0345,67\\u00a0€')); return l.length; }")
                path == '/home' and ok(f'{name} {w}: има сума за проверка', big > 0, big)
                bad = s.evaluate(CHECK)
                ok(f'{name} {w}: {path.split("#")[0]}{" с бележка" if "#" in path else ""}', not bad, bad)
            s.context.close()
            a.set_viewport_size({'width': w, 'height': h})
            for path in (f'/home?as={book}&u={units["5"]}', f'/app/unit?id={units["5"]}', '/app/neighbors', '/new'):
                a.goto(URL + path)
                a.wait_for_load_state('networkidle')
                if font != 100:
                    a.add_style_tag(content=f':root {{ font-size: {font}% }}')
                bad = a.evaluate(CHECK)
                ok(f'{name} {w}: {path.split("?")[0]}', not bad, bad)
        ok('няма грешки в страницата', not errors, errors[:3])
        if film:
            eye.close()
        browser.close()
finally:
    proc.terminate()
    shutil.rmtree(TMP, ignore_errors=True)
print(f'\nГрешни: {len(failed)}')
sys.exit(1 if failed else 0)
