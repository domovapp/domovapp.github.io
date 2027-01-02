#!/usr/bin/env python3
"""Излиза нова версия: какво виждат управителят и отворените телефони, докато сървърът се сменя.

    python3 scripts/e2e-update.py [chromium|webkit] [папка за снимки]

Прави си копия на програмата с измислени по-нови версии и ги пуска една след друга върху същите данни. Ролята на частта,
която инсталира, е тук; истинската се пробва на истински машини от scripts/e2e-install.py.
"""
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright

from screens import CHECK, catch, entered, face, profile

ROOT = Path(__file__).resolve().parent.parent
ENGINE = sys.argv[1] if len(sys.argv) > 1 else 'chromium'
SHOTS = Path(sys.argv[2]) if len(sys.argv) > 2 else None
URL, PASS = 'http://localhost:4191', 'измислена парола 7'
WORK = Path(os.environ.get('UPDATE_WORK') or tempfile.mkdtemp())
NOW = json.loads((ROOT / 'package.json').read_text())['version']
failed = []


def ok(name, cond, info=''):
    print(('✓ ' if cond else '✗ ') + name, '' if cond else info, flush=True)
    if not cond:
        failed.append(name)


def edition(version, old=None, new=None, site=False):
    """Копие на програмата с тази версия. old и new: какво се сменя във формата на книгата."""
    to = WORK / version
    if not (to / 'build').exists():
        shutil.copytree(ROOT, to, ignore=shutil.ignore_patterns('node_modules', '.git', 'build', '.svelte-kit', '__pycache__'), dirs_exist_ok=True)
        (to / 'node_modules').unlink(missing_ok=True)
        (to / 'node_modules').symlink_to(ROOT / 'node_modules')
        pack = to / 'package.json'
        pack.write_text(pack.read_text().replace(f'"version": "{NOW}"', f'"version": "{version}"', 1))
        html = to / 'src/app.html'
        html.write_text(html.read_text().replace('<head>', f'<head><meta name="izdanie" content="{version}" />', 1))
        if old:
            ops = to / 'src/lib/core/ops.ts'
            assert old in ops.read_text()
            ops.write_text(ops.read_text().replace(old, new, 1))
        # Така сървърът се познава като инсталиран.
        (to / 'NODE-LICENSE.txt').write_text('проба')
        for what in (['build'] if site else []) + ['build:server']:
            r = subprocess.run(['npm', 'run', what], cwd=to, capture_output=True, text=True)
            assert r.returncode == 0, r.stdout + r.stderr
            if what == 'build':
                shutil.copytree(to / 'build', to / 'site')
    return to


fmt = re.search(r'export const FORMAT_VERSION = (\d+);', (ROOT / 'src/lib/core/ops.ts').read_text())
step = (fmt[0], fmt[0].replace(fmt[1], str(int(fmt[1]) + 1)))
A, B, C, D = edition(NOW, site=True), edition('98.1.0', site=True), edition('99.0.0', *step), edition('99.0.1', *step)

release = {'version': NOW}


class GitHub(BaseHTTPRequestHandler):
    def do_GET(self):
        v = release['version']
        names = ['Domovapp-Server-Linux-x64.deb', 'Domovapp-Server-Linux-arm64.deb', 'Domovapp-Server-Mac.pkg', 'Domovapp-Server-Setup.exe']
        body = json.dumps({'version': v, 'at': '2026-12-01T00:00:00Z', 'files': {n: {'sha256': 'a' * 64, 'size': 9} for n in names}, 'notes': [{'version': v, 'date': '1.1.2027', 'items': ['**Нещо ново:** работи `по-добре`.', '<b>не е html</b>']}, {'version': NOW, 'date': '', 'items': ['старо']}]}).encode()
        self.send_response(200)
        self.end_headers()
        self.wfile.write(body)

    log_message = lambda *a: None


class Pages(SimpleHTTPRequestHandler):
    """Общото приложение, както го дава GitHub Pages. where се сменя с новото издание."""
    where = A / 'site'

    def end_headers(self):
        # Точно това праща GitHub Pages: браузърът има право да дава старите страници още 10 минути.
        self.send_header('Cache-Control', 'max-age=600')
        super().end_headers()

    def translate_path(self, path):
        full = str(Pages.where) + super().translate_path(path)[len(os.getcwd()):]
        return full if os.path.isfile(full) or not os.path.isfile(full.rstrip('/') + '.html') else full.rstrip('/') + '.html'

    log_message = lambda *a: None


pages = ThreadingHTTPServer(('127.0.0.1', 0), Pages)
Thread(target=pages.serve_forever, daemon=True).start()
hub = ThreadingHTTPServer(('127.0.0.1', 0), GitHub)
Thread(target=hub.serve_forever, daemon=True).start()
data, upd = tempfile.mkdtemp(), Path(tempfile.mkdtemp())
env = {**os.environ, 'PORT': '4191', 'DATA_DIR': data, 'UPDATE_DIR': str(upd), 'UPDATE_URL': f'http://127.0.0.1:{hub.server_port}'}
server = None


def serve(where, until='работи на'):
    global server
    server = subprocess.Popen(['node', '--disable-warning=ExperimentalWarning', 'server/main.ts'], cwd=where, env=env, stdout=subprocess.PIPE, text=True)
    out = ''
    while until not in out:
        line = server.stdout.readline()
        assert line, 'Сървърът не тръгна:\n' + out
        out += line
    return out


def halt():
    server.terminate()
    server.wait(15)


def state(step, frm, to, **k):
    part = upd / 'part'
    part.write_text(json.dumps({'step': step, 'from': frm, 'to': to, 'at': datetime.now(timezone.utc).isoformat().replace('+00:00', 'Z'), **k}))
    part.rename(upd / 'state.json')


code = re.search(r'Код: (\S+)', serve(A, 'Код:'))[1]
try:
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']) if ENGINE == 'chromium' and os.path.exists('/usr/bin/google-chrome') else getattr(p, ENGINE).launch()
        errors = []

        def person(w=1280, h=900, **k):
            g = browser.new_context(viewport={'width': w, 'height': h}, locale='bg-BG', timezone_id='Europe/Sofia', **k).new_page()
            g.set_default_timeout(20000)
            catch(g, errors)
            g.on('dialog', lambda d: d.accept())
            return g

        # Мобилният режим на Playwright го няма само във Firefox.
        phone = lambda **k: person(390, 844, has_touch=True, is_mobile=True, **k)

        def shot(g, name):
            bad = g.evaluate(CHECK)
            ok(f'„{name}“ се побира на екрана', not bad, bad)
            if SHOTS:
                SHOTS.mkdir(parents=True, exist_ok=True)
                g.screenshot(path=SHOTS / f'u-{name}.png', full_page=True)

        def api(g, method, path, body=None):
            return g.evaluate("""async ([m, u, b]) => {
                const r = await fetch('/api/' + u, { method: m, headers: { 'x-domovapp-format': '99', ...(b ? { 'content-type': 'application/json' } : {}) }, ...(b ? { body: JSON.stringify(b) } : {}) });
                return [r.status, await r.json().catch(() => null)];
            }""", [method, path, body])

        def login(g, mail):
            g.goto(URL + '/login')
            g.get_by_role('button', name='Домоуправител').click()
            g.get_by_label('Имейл').fill(mail)
            g.get_by_label('Парола', exact=True).fill(PASS)
            g.get_by_role('button', name='Влез', exact=True).click()
            entered(g)

        def edition_of(g):
            """Коя версия на приложението е отворена: пише я самата страница."""
            m = g.locator('meta[name=izdanie]')
            return m.first.get_attribute('content') if m.count() else NOW

        until = lambda g, v: g.locator(f'meta[name=izdanie][content="{v}"]').first.wait_for(state='attached')

        def saved(g):
            """Приложението е запазено на устройството, както когато е инсталирано."""
            g.evaluate("navigator.serviceWorker.ready.then(() => new Promise((r) => { const t = () => navigator.serviceWorker.controller ? r() : setTimeout(t, 100); t(); }))")

        def banner(g):
            return g.locator('.update')

        def open_book(g):
            g.goto(URL + '/start?all')
            g.locator('.books li').get_by_role('button', name='Отвори').click()
            g.wait_for_url('**/app')
            g.wait_for_load_state('networkidle')

        def back(g):
            """Човекът се връща в приложението: отключва телефона."""
            g.evaluate("document.dispatchEvent(new Event('visibilitychange'))")

        # ── Сграда, техник и управител ──
        tech = person()
        tech.goto(URL + '/login')
        tech.get_by_label('Код от сървъра').fill(code)
        tech.get_by_label('Име', exact=True).fill('Техник Измислен')
        tech.get_by_label('Имейл').fill('tech@example.com')
        tech.get_by_label('Нова парола').fill(PASS)
        tech.get_by_role('button', name='Създай профила').click()
        entered(tech)
        tech.goto(URL + '/new')
        tech.get_by_label('Име (как я наричате)').fill('Липа 5')
        tech.get_by_label('До номер').fill('6')
        tech.get_by_role('button', name=re.compile('Създай')).last.click()
        tech.wait_for_url(re.compile('/app'))
        book = api(tech, 'GET', 'books')[1][0]['id']
        link = api(tech, 'POST', f'books/{book}/members', {'email': 'upr@example.com', 'name': 'Управител Измислен', 'role': 'manager'})[1]['link']
        man = phone()
        man.goto(URL + link)
        man.get_by_label('парола').fill(PASS)
        man.locator('form button.primary').click()
        entered(man)

        # Три отворени приложения: таблет, на който се пише сметка; телефон, който само гледа; и телефон без запазено приложение.
        idle = phone()
        login(idle, 'upr@example.com')
        open_book(idle)
        plain = phone(service_workers='block')
        login(plain, 'upr@example.com')
        open_book(plain)
        open_book(man)
        man.goto(URL + '/app/expenses')
        man.wait_for_load_state('networkidle')
        for g in (man, idle, tech):
            saved(g)
        amount = man.get_by_label('Сума (€)')
        man.get_by_label('Категория').select_option(index=1)
        amount.fill('123,45')
        add = lambda: man.get_by_role('button', name='Добави сметката').click()

        # ── Излиза нова версия ──
        ok('без нова версия няма съобщение', tech.get_by_text('Излезе Domovapp').count() == 0)
        release['version'] = '98.1.0'
        # Никой не натиска „Провери“: стига да се отвори Domovapp (RG-167). Сървърът пита най-много веднъж на 15 секунди.
        time.sleep(15)
        tech.goto(URL + '/start')
        tech.get_by_text('Излезе Domovapp 98.1.0').wait_for()
        ok('RG-167: отварянето само намира новата версия, без „Провери“', tech.get_by_role('link', name='Виж и обнови').count() == 1 and tech.get_by_role('button', name=re.compile('Провери')).count() == 0)
        ok('и нищо не се обновява, преди човекът да реши', not (upd / 'obnovi').exists())
        shot(tech, '1-saobshtenie')
        tech.get_by_role('link', name='Виж и обнови').click()
        tech.get_by_role('heading', name='Има нова версия: 98.1.0').wait_for()
        tech.get_by_text('Проверява се сама при всяко отваряне.').wait_for()
        ok('какво е новото е текст, а не код', tech.get_by_text('<b>не е html</b>').count() == 1 and tech.locator('li strong', has_text='Нещо ново:').count() == 1 and tech.get_by_text('старо').count() == 0)
        shot(tech, '1-nova-versia')
        ok('RG-162: значката до „Версия“ идва веднага', 'излезе 98.1.0' in profile(tech).inner_text(), profile(tech).inner_text())
        tech.goto(URL + '/start')
        tech.locator('.me .dot').wait_for()
        ok('на кръгчето пише колко неща чакат', tech.locator('.me .dot').inner_text() == '3', tech.locator('.me').inner_text())
        tech.get_by_role('button', name='По-късно').click()
        ok('„По-късно“ маха съобщението, а значката остава', tech.get_by_text('Излезе Domovapp').count() == 0 and 'излезе 98.1.0' in profile(tech).inner_text())
        ok('пише защо чака „На телефона“', 'телефоните още не стигат до този сървър' in profile(tech).inner_text())
        profile(tech, 'На телефона').click()
        tech.get_by_role('heading', name='Domovapp на телефона').wait_for()
        tech.goto(URL + '/start')
        tech.locator('.me .dot').wait_for()
        ok('RG-162: прочетеното за телефона не стои повече', 'телефоните още' not in profile(tech).inner_text() and tech.locator('.me .dot').inner_text() == '2', tech.locator('.me').inner_text())
        shot(tech, '1-znachki')
        tech.goto(URL + '/version')
        tech.get_by_role('heading', name='Има нова версия: 98.1.0').wait_for()
        idle.goto(URL + '/start')
        idle.get_by_text('Излезе Domovapp 98.1.0').wait_for()
        idle.wait_for_timeout(500)
        ok('на телефона се показва по едно съобщение, първо за версията', idle.get_by_text('Включете втора защита').count() == 0)
        shot(idle, '2-upravitel-telefon')
        idle.get_by_role('link', name='Какво е новото').click()
        idle.get_by_text('Обновява Администраторът: Техник Измислен.').wait_for()
        ok('управителят я вижда, но няма бутон', idle.get_by_role('button', name=re.compile('Обнови')).count() == 0)
        later = lambda: idle.get_by_role('button', name='По-късно').click()
        idle.goto(URL + '/start')
        idle.get_by_text('Включете втора защита').wait_for()
        later()
        idle.reload()
        entered(idle)
        idle.wait_for_timeout(800)
        ok('„По-късно“ се помни: от поканата за втора защита остава само значката (RG-162)', idle.get_by_text('Включете втора защита').count() == 0)
        ok('прочетената версия не се повтаря на който не може да обнови', idle.get_by_text('Излезе Domovapp').count() == 0 and 'излезе' not in profile(idle).inner_text() and 'още не е включена' in profile(idle).inner_text(), profile(idle).inner_text())
        open_book(idle)

        # Само инсталаторът на Windows затваря „Проба от телефон“, затова тук отговорът е подменен (RG-179). В WebKit подмяната не стига
        # до заявките, които минават през service worker.
        if ENGINE == 'chromium':
            warn = tech.get_by_text('Отворена е „Проба от телефон“')
            quiet = warn.count() == 0
            tech.route('**/api/update*', lambda r: (lambda x: r.fulfill(response=x, json={**x.json(), 'trial': True}))(r.fetch()))
            tech.route('**/api/update/open', lambda r: (lambda x: r.fulfill(response=x, json={**x.json(), 'trial': True}))(r.fetch()))
            tech.reload()
            warn.wait_for()
            ok('преди „Обнови“ пише, че отворената проба ще спре, и само тогава', quiet)
            shot(tech, '2-proba-otvorena')
            tech.unroute('**/api/update*')
            tech.unroute('**/api/update/open')
            tech.reload()
            tech.get_by_role('heading', name='Има нова версия: 98.1.0').wait_for()
        tech.get_by_role('button', name='Обнови до 98.1.0').click()
        tech.get_by_role('heading', name=re.compile('Започвам')).wait_for()
        ok('сървърът остави бележка', (upd / 'obnovi').exists())
        state('load', NOW, '98.1.0', percent=40)
        (upd / 'obnovi').unlink()
        tech.get_by_text('Свалям новата версия: 40%').wait_for()
        shot(tech, '3-svalia')
        ok('докато сваля, другите работят', api(man, 'GET', f'books/{book}')[0] == 200)
        state('install', NOW, '98.1.0')
        halt()
        tech.get_by_text('Domovapp спря, за да се смени').wait_for()
        shot(tech, '4-spira')

        # ── Сървърът е спрян, а хората не знаят ──
        add()
        man.get_by_role('alert').or_(man.locator('.notice.err')).first.wait_for()
        ok('запис при спрян сървър се отказва и числото остава', amount.input_value() == '123,45', amount.input_value())
        idle.reload()
        idle.wait_for_load_state('load')
        idle.get_by_role('heading', name='Domovapp не отговаря в момента').wait_for()
        ok('отворен при спрян сървър, телефонът казва какво става, а не иска парола', idle.get_by_label('Парола', exact=True).count() == 0)
        shot(idle, '5-telefon-bez-sarvar')

        serve(B)
        state('done', NOW, '98.1.0')
        tech.get_by_text('Готово: версия 98.1.0.').wait_for(timeout=40000)
        ok('страницата на техника сама мина на новата версия', edition_of(tech) == '98.1.0', edition_of(tech))
        ok('и той е още вътре', face(tech).count() == 1)
        shot(tech, '6-gotovo')

        # ── Телефонът с недописаната сметка ──
        add()
        banner(man).wait_for()
        man.wait_for_timeout(800)
        ops = [e for e in api(man, 'GET', f'books/{book}')[1]['entries'] if e['op'].get('c') == 'expenses']
        ok('сметката се записа от старото приложение, точно веднъж', len(ops) == 1 and ops[0]['op']['r']['amount'] == 12345, ops)
        ok('и веднага каза, че има нова версия', banner(man).count() == 1 and edition_of(man) == NOW)
        shot(man, '7-telefon-sabshtenie')
        banner(man).get_by_role('button').click()
        until(man, '98.1.0')
        entered(man)
        ok('с едно натискане телефонът е на новата версия', banner(man).count() == 0)

        # ── Телефонът, който беше в джоба ──
        entered(idle)
        ok('щом сървърът тръгна, телефонът сам се отвори там, където беше', idle.url.endswith('/app'), idle.url)
        idle.goto(URL + '/start')
        back(idle)
        banner(idle).or_(idle.locator('meta[name=izdanie][content="98.1.0"]')).first.wait_for(state='attached')
        ctx = idle.context
        idle.close()
        idle = ctx.new_page()
        catch(idle, errors)
        for _ in range(3):
            idle.goto(URL + '/start')
            entered(idle)
            if edition_of(idle) == '98.1.0':
                break
            idle.wait_for_timeout(1500)
            idle.close()
            idle = ctx.new_page()
            catch(idle, errors)
        ok('затворен и отворен пак, телефонът е на новата версия и без бутон', edition_of(idle) == '98.1.0', edition_of(idle))

        # ── Без запазено приложение: старите файлове вече ги няма на сървъра ──
        for name in ('Плащания', 'Имоти'):
            plain.get_by_role('link', name=name, exact=True).click()
            plain.wait_for_url(re.compile('/app/(payments|units)'))
            plain.get_by_role('heading').first.wait_for()
        ok('телефон без запазено приложение минава сам, без бяла страница', plain.locator('body').inner_text().strip() != '')

        # ── Версия, която променя формата на книгата ──
        open_book(idle)
        saved(idle)
        saved(man)
        man.goto(URL + '/app/expenses')
        man.wait_for_load_state('networkidle')
        man.get_by_label('Категория').select_option(index=1)
        amount.fill('5')
        release['version'] = '99.0.0'
        halt()
        serve(C)
        add()
        man.get_by_text('е от по-стара версия').wait_for()
        man.wait_for_timeout(1000)
        ok('старо приложение не записва в новия формат и не губи написаното', edition_of(man) == '98.1.0' and amount.input_value() == '5')
        banner(man).get_by_role('button').click()
        until(man, '99.0.0')
        loads = []
        idle.on('framenavigated', lambda f: loads.append(f.url))
        idle.reload()
        until(idle, '99.0.0')
        idle.wait_for_timeout(3000)
        ok('което само чете, минава на новата версия само и без да се върти', len(loads) <= 5, loads)
        open_book(idle)
        ok('и книгата се отваря', idle.get_by_role('link', name='Сметки').count() == 1)

        # ── Браузър, който не пуска новата версия да поеме ──
        stuck = phone()
        login(stuck, 'upr@example.com')
        saved(stuck)
        halt()
        serve(D)
        stuck.reload()
        banner(stuck).wait_for()
        stuck.evaluate('ServiceWorker.prototype.postMessage = () => {}')
        banner(stuck).get_by_role('button').click()
        until(stuck, '99.0.1')
        entered(stuck)
        ok('„Обнови“ стига докрай и когато браузърът бави смяната', stuck.evaluate('navigator.serviceWorker.getRegistration().then((r) => !!r)'))
        halt()
        serve(C)

        # ── Personal: данните са на самия телефон ──
        app = f'http://localhost:{pages.server_port}'
        own = phone()
        own.goto(app + '/start')
        own.get_by_role('button', name=re.compile('Създай сграда')).click()
        own.get_by_role('link', name='Нова етажна собственост').click()
        own.get_by_label('Име (как я наричате)').fill('Моят вход')
        own.get_by_label('До номер').fill('4')
        own.get_by_role('button', name=re.compile('Създай')).last.click()
        own.wait_for_url(re.compile('/app'))
        saved(own)
        ok('Personal още няма какво да обновява', banner(own).count() == 0 and edition_of(own) == NOW)
        Pages.where = B / 'site'
        own.wait_for_timeout(11000)
        back(own)
        banner(own).wait_for()
        ok('връщане в приложението от джоба показва новата версия веднага', edition_of(own) == NOW)
        banner(own).get_by_role('button').click()
        until(own, '98.1.0')
        own.get_by_text('Моят вход').first.wait_for()
        ok('след обновяването книгата на телефона е цяла', own.get_by_role('link', name='Имоти').count() == 1)
        saved(own)
        # Спрян сайт, а не „без мрежа“ на Playwright: в WebKit то чупи самата проба.
        pages.shutdown()
        pages.server_close()
        own.goto(app + '/start')
        own.get_by_text('Моят вход').first.wait_for()
        ok('и новата версия се отваря без интернет', edition_of(own) == '98.1.0')
        own.context.close()

        # ── Неуспех: върната е предишната ──
        release['version'] = '99.1.0'
        tech.goto(URL + '/version')
        tech.wait_for_timeout(1500)
        tech.goto(URL + '/version')
        ok('и техникът е на 99.0.0', edition_of(tech) == '99.0.0', edition_of(tech))
        time.sleep(15)
        tech.reload()
        tech.get_by_role('button', name='Обнови до 99.1.0').click()
        tech.get_by_role('heading', name=re.compile('Започвам')).wait_for()
        state('back', '99.0.0', '99.1.0')
        (upd / 'obnovi').unlink()
        tech.get_by_text('Връщам предишната').wait_for()
        state('failed', '99.0.0', '99.1.0', error='Версия 99.1.0 не тръгна на този компютър.')
        tech.get_by_text('Обновяването не стана.').wait_for()
        ok('неуспехът казва какво работи и предлага пак', tech.get_by_text('Работи версия 99.0.0, данните са непокътнати.').count() == 1 and tech.get_by_role('button', name='Опитай пак').count() == 1)
        shot(tech, '8-neuspeh')
        tech.set_viewport_size({'width': 390, 'height': 844})
        shot(tech, '8-neuspeh-telefon')
        tech.get_by_label('Обновявай сам през нощта').check()
        tech.reload()
        ok('нощното обновяване се помни', tech.get_by_label('Обновявай сам през нощта').is_checked())
        ok('няма грешки в страниците', not errors, errors[:5])
        browser.close()
finally:
    server.kill()
print('Грешни:', len(failed), failed)
sys.exit(1 if failed else 0)
