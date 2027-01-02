"""Инсталаторът на истинска машина: слага, влиза, срива, спира, обновява се сам, маха. Пуска се в GitHub с права на администратор.
Папка next до out: измислени следващи издания, едно добро и едно счупено (scripts/pack-next.mjs).

Windows: python scripts/e2e-install.py out/Domovapp-Server-Setup.exe
Linux:   sudo python3 scripts/e2e-install.py out/Domovapp-Server-Linux-x64.deb
Mac:     sudo python3 scripts/e2e-install.py out/Domovapp-Server-Mac.pkg
"""
import hashlib, http.cookiejar, http.server, json, os, pathlib, platform, re, shutil, socket, subprocess, sys, tempfile, threading, time, urllib.error, urllib.request

SETUP = os.path.abspath(sys.argv[1])
NAME = os.path.basename(SETUP)
ROOT = pathlib.Path(__file__).resolve().parent.parent
VERSION = json.loads((ROOT / 'package.json').read_text(encoding='utf-8'))['version']
MAIL, PASS = 'proba@example.com', 'дълга парола 1'
bad = 0
sys.stdout.reconfigure(encoding='utf-8')


def ok(what, good, info=''):
    global bad
    print(('✓ ' if good else '✗ ') + what, '' if good else info, flush=True)
    if good and 'сек. без сървър' in what:
        print(f'::notice::{platform.system()} {platform.machine()}: {what}', flush=True)
    if not good:
        bad += 1
        print('::error::' + (what + ' | ' + str(info)).replace('\n', '%0A')[:3500], flush=True)


def sh(*a, timeout=600, **k):
    r = subprocess.run(a, capture_output=True, timeout=timeout, **k)
    return r.returncode, (r.stdout + r.stderr).decode('utf-8', 'replace')


def text(path):
    try:
        return pathlib.Path(path).read_text(encoding='utf-8')
    except OSError as e:
        return f'({e})'


class Windows:
    APP, ROOT = r'C:\Program Files\Domovapp', r'C:\ProgramData\Domovapp'
    SETTINGS, DATA, CODE = rf'{ROOT}\nastroyki.txt', rf'{ROOT}\danni', rf'{ROOT}\vhod\kod.txt'
    CMD = ['cmd', '/c', rf'{APP}\domovapp.cmd']
    EXTRA = r'C:\Domovapp-arhiv'

    def install(self, *more, file=SETUP):
        return sh(file, '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', *more)

    def uninstall(self):
        c = sh(rf'{self.APP}\unins000.exe', '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART')
        # Довършва от копие: последно маха себе си, и то би изтрило веднага сложеното след него.
        wait(lambda: not self.there() and not os.path.exists(rf'{self.APP}\unins000.exe'), 60)
        time.sleep(3)
        return c

    there = lambda self: os.path.exists(rf'{self.APP}\node.exe') or sh('sc.exe', 'query', 'Domovapp')[0] == 0
    log = lambda self: text(rf'{self.ROOT}\instalirane.log')[-1800:] + text(rf'{self.DATA}\server.log')[-1200:]

    def service(self):
        q = sh('sc.exe', 'qc', 'Domovapp')[1]
        return 'AUTO_START' in q and r'NT SERVICE\Domovapp' in q, q

    def private(self):
        q = sh('icacls', self.DATA)[1]
        return 'NT SERVICE' in q and not re.search(r'Users|Everyone', q), q

    def address(self):
        out = os.path.join(tempfile.gettempdir(), 'adres.txt')
        sh(rf'{self.APP}\Domovapp.exe', 'adres', out)
        return text(out)

    def crash(self):
        sh('powershell', '-NoProfile', '-Command', "Get-Process node -ErrorAction SilentlyContinue | Where-Object Path -like 'C:\\Program Files\\Domovapp*' | Stop-Process -Force")

    calm = lambda self: 'Спря с код 0' in text(rf'{self.DATA}\server.log')
    UPD = rf'{ROOT}\obnovyavane'
    parts = lambda self: sh('schtasks', '/query', '/tn', 'Domovapp obnovyavane')[0] == 0

    def hold(self):
        """Отворена „Проба от телефон“: node.exe от папката на програмата в прозореца на човека, докато обновяването е в сесията на системата."""
        p = subprocess.Popen([rf'{self.APP}\node.exe', '-e', 'setInterval(() => {}, 1000)'], creationflags=subprocess.CREATE_NEW_CONSOLE)
        print('Сесия на пробата:', sh('powershell', '-NoProfile', '-Command', f'(Get-Process -Id {p.pid}).SessionId')[1].strip())
        return p

    def cut(self):
        """Спрян ток: умира всичко, което обновява. Включването после пуска втората задача; тук я пускаме ние."""
        sh('powershell', '-NoProfile', '-Command', "Get-Process node -ErrorAction SilentlyContinue | Where-Object Path -like 'C:\\ProgramData\\Domovapp*' | ForEach-Object { taskkill /F /T /PID $_.Id }")
        boot = sh('schtasks', '/query', '/tn', 'Domovapp obnovyavane 2', '/xml')[1]
        time.sleep(2)
        sh('schtasks', '/run', '/tn', 'Domovapp obnovyavane 2')
        return 'BootTrigger' in boot


class Linux:
    APP = '/usr/lib/domovapp'
    SETTINGS, DATA, CODE = '/etc/domovapp/nastroyki.txt', '/var/lib/domovapp', '/run/domovapp/kod.txt'
    CMD = ['domovapp']
    EXTRA = '/mnt/domovapp-arhiv'

    def install(self, *more, file=SETUP):
        return sh('apt-get', 'install', '-y', '--reinstall', '--allow-downgrades', file)

    def uninstall(self):
        return sh('apt-get', 'purge', '-y', 'domovapp-server')

    there = lambda self: os.path.exists(f'{self.APP}/node') or alive()
    log = lambda self: text('/var/cache/domovapp/instalirane.log')[-1800:] + sh('journalctl', '-u', 'domovapp', '-n', '30', '--no-pager')[1]

    def service(self):
        q = sh('systemctl', 'show', 'domovapp', '-p', 'UnitFileState,User,ActiveState')[1]
        return all(x in q for x in ('UnitFileState=enabled', 'User=domovapp', 'ActiveState=active')), q

    def private(self):
        q = sh('sudo', '-u', 'nobody', 'ls', self.DATA)
        return q[0] != 0, q[1]

    address = lambda self: sh('sudo', '-u', 'nobody', 'domovapp', 'adres')[1].strip()
    crash = lambda self: sh('pkill', '-9', '-u', 'domovapp', '-f', 'server/main.ts')
    UPD = '/var/cache/domovapp/obnovyavane'
    parts = lambda self: sh('systemctl', 'is-active', 'domovapp-obnovi.path')[0] == 0

    def cut(self):
        return sh('systemctl', 'kill', '-s', 'KILL', 'domovapp-obnovi.service')[0] == 0

    calm = lambda self: 'ExecMainStatus=0' in sh('systemctl', 'show', 'domovapp', '-p', 'ExecMainStatus')[1]


class Mac:
    APP, ROOT = '/usr/local/lib/domovapp', '/Library/Application Support/Domovapp'
    SETTINGS, DATA, CODE = f'{ROOT}/nastroyki.txt', f'{ROOT}/danni', f'{ROOT}/vhod/kod.txt'
    CMD = ['/usr/local/bin/domovapp']
    EXTRA = '/Users/Shared/domovapp-arhiv'

    def install(self, *more, file=SETUP):
        return sh('installer', '-pkg', file, '-target', '/', '-verboseR')

    def uninstall(self):
        return sh(*self.CMD, 'mahni')

    there = lambda self: os.path.exists(self.APP) or os.path.exists('/Applications/Domovapp') or alive()
    log = lambda self: text(f'{self.ROOT}/instalirane.log')[-1800:] + text(f'{self.DATA}/server.log')[-1200:] + sh('tail', '-n', '40', '/var/log/install.log')[1]

    def service(self):
        q = sh('launchctl', 'print', 'system/io.github.domovapp.server')[1]
        return 'state = running' in q and 'username = _domovapp' in q, q[:2500]

    def private(self):
        q = sh('sudo', '-u', 'nobody', 'ls', self.DATA)
        return q[0] != 0, q[1]

    # Папката на пробата е затворена за nobody и обвивката би добавила предупреждение към адреса.
    address = lambda self: sh('sudo', '-u', 'nobody', *self.CMD, 'adres', cwd='/')[1].strip()
    crash = lambda self: sh('pkill', '-9', '-u', '_domovapp', '-f', 'server/main.ts')
    calm = lambda self: True
    UPD = f'{ROOT}/obnovyavane'
    parts = lambda self: sh('launchctl', 'print', 'system/io.github.domovapp.update')[0] == 0
    cut = lambda self: sh('pkill', '-9', '-f', 'host.ts obnovi sega')[0] == 0


def crashed(kind, e, tb):
    """Грешка в самата проба също се вижда в GitHub без лога."""
    import traceback
    ok('пробата стига докрай', False, ''.join(traceback.format_exception(kind, e, tb))[-3000:])


sys.excepthook = crashed
os_ = {'Windows': Windows, 'Linux': Linux, 'Darwin': Mac}[platform.system()]()
cmd = lambda *a, **k: sh(*os_.CMD, *a, **k)


def setting(key):
    m = re.search(rf'^{key}=(.*)$', text(os_.SETTINGS), re.M)
    return m[1].strip() if m else ''


def call(path, body=None, base=None):
    r = urllib.request.Request((base or f'http://127.0.0.1:{setting("PORT")}') + path, json.dumps(body).encode() if body is not None else None, {'content-type': 'application/json', 'user-agent': 'proba'})
    try:
        return json.load(urllib.request.urlopen(r, timeout=15))
    except urllib.error.HTTPError as e:
        try:
            return {'status': e.code, **json.loads(e.read() or b'{}')}
        except ValueError:
            # Временният адрес още не е готов: Cloudflare отговаря със своя страница.
            return {'status': e.code}
    except (OSError, ValueError) as e:
        return {'down': str(e)}


def wait(fn, seconds=60):
    for _ in range(seconds):
        if fn():
            return True
        time.sleep(1)
    return False


login = lambda: call('/api/login', {'email': MAIL, 'password': PASS}).get('user', {}).get('name') == 'Проба'
alive = lambda: bool(setting('PORT')) and call('/api/health').get('ok') is True

# ── Първо слагане, когато 8080 е зает ──
busy = socket.socket()
busy.bind(('0.0.0.0', 8080))
busy.listen()
code, out = os_.install()
busy.close()
ok('инсталаторът свършва без грешка', code == 0, out[-1500:] + os_.log())
ok('сървърът работи', wait(alive), out[-1500:] + os_.log())
ok('зает порт се заобикаля', setting('PORT') not in ('', '8080'), setting('PORT'))
ok('отначало слуша само на този компютър', setting('HOST') == '127.0.0.1', setting('HOST'))
ok('тръгва сам с компютъра и не е с правата на администратор', *os_.service())
ok('данните не се виждат от другите хора на компютъра', *os_.private())

# ── Първо влизане от иконата ──
hit = re.fullmatch(r'http://localhost:(\d+)/login#kod=([A-Z0-9-]{14})', os_.address())
ok('иконата отваря първото влизане с попълнен код', bool(hit), os_.address())
r = call('/api/setup', {'code': hit[2] if hit else '', 'name': 'Проба', 'email': MAIL, 'password': PASS})
ok('първият профил се прави с този код', 'error' not in r and 'down' not in r, r)
ok('влиза се с него', login())
ok('файлът с кода изчезва', wait(lambda: not os.path.exists(os_.CODE), 90))
ok('после иконата отваря началото', os_.address() == f'http://localhost:{setting("PORT")}/', os_.address())
ok('нощният архив е направен', any(x.startswith('domovapp-') for x in os.listdir(os.path.join(os_.DATA, 'backups'))))

# ── Срив, спиране, пускане ──
os_.crash()
ok('след срив тръгва сам', wait(alive, 40) and login(), os_.log())
t = time.time()
c, o = cmd('spri')
ok('спира спокойно, след като запише всичко', c == 0 and not alive() and os_.calm() and time.time() - t < 12, o + os_.log())
c, o = cmd('pusni')
ok('тръгва пак и данните са там', c == 0 and wait(alive) and login(), o + os_.log())

# ── Команди и временен адрес ──
c, o = cmd('parola', MAIL)
ok('нова парола от командния ред', c == 0 and '/login#' in o, o)
ok('и след нея сървърът пише в базата', login(), os_.log())
p = subprocess.Popen([*os_.CMD, 'proba'], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
seen = ''
for line in p.stdout:
    seen += line.decode('utf-8', 'replace')
    if 'За край натиснете Enter' in seen or 'не обяви адреса' in seen:
        break
url = re.search(r'https://[a-z0-9-]+\.trycloudflare\.com', seen)
if url:
    ok('временният адрес се отваря от интернет', wait(lambda: call('/api/health', base=url[0]).get('ok') is True, 90), f"{call('/api/health', base=url[0])} {seen}")
    ok('и сървърът го знае', setting('PUBLIC_URL') == url[0], setting('PUBLIC_URL'))
else:
    print('::warning::Cloudflare не даде или не обяви адрес, тази проба е пропусната: ' + seen[-500:].replace('\n', ' '))
try:
    p.stdin.write(b'\n')
    p.stdin.close()
except OSError:
    pass
p.wait(90)
ok('след края адресът е махнат и всичко работи', setting('PUBLIC_URL') == '' and wait(alive) and login(), setting('PUBLIC_URL') + os_.log())

# ── „Файл за проверка“ ──
here = tempfile.mkdtemp()
c, o = cmd('proverka', cwd=here)
path = re.search(r'Готов е: (.+)', o)
got = text(path[1].strip()) if path else ''
ok('файлът за проверка е готов', c == 0 and 'Проверка: ok' in got and '"ok":true' in got and 'Първоначална настройка' in got, (o + got)[-3000:])
leak = [x for x in (MAIL, 'example.com', hit[2] if hit else '?', url[0].split('/')[2] if url else '?', socket.gethostname()) if x in got]
ok('в него няма имейл, код и адрес', got and not leak, leak)
ok('и сървърът работи след него', alive() and login(), os_.log())
print(got[:2500])

# ── Обновяване върху старото ──
port = setting('PORT')
os.makedirs(os_.EXTRA, exist_ok=True)
if platform.system() != 'Windows':
    os.chmod(os_.EXTRA, 0o777)
with open(os_.SETTINGS, 'a', encoding='utf-8') as f:
    f.write(f'BACKUP_KEEP=7\nBACKUP_DIR={os_.EXTRA}\n')
for x in os.listdir(os.path.join(os_.DATA, 'backups')):
    os.remove(os.path.join(os_.DATA, 'backups', x))
held = os_.hold() if platform.system() == 'Windows' else None
c, o = os_.install('/TASKS=mrezha')
ok('обновяването свършва без грешка', c == 0, o[-1500:])
if held:
    ok('инсталаторът сам затваря отворена „Проба от телефон“', held.wait(20) is not None, os_.log())
ok('данните и настройките са запазени', wait(alive) and login() and setting('PORT') == port and setting('BACKUP_KEEP') == '7', text(os_.SETTINGS) + os_.log())
ok('архивът отива и на второто място', wait(lambda: any(x.endswith('.db') for x in os.listdir(os_.EXTRA)), 20), os_.log())
if platform.system() != 'Windows':
    c, o = cmd('mrezha', 'da')
    ok('мрежата се отваря с команда', c == 0, o)
ok('отваря се и за домашната мрежа', setting('HOST') == '0.0.0.0' and wait(alive), setting('HOST'))
if platform.system() == 'Windows':
    fw = sh('netsh', 'advfirewall', 'firewall', 'show', 'rule', 'name=Domovapp Server')
    ok('и защитната стена на Windows го знае', fw[0] == 0 and port in fw[1], fw[1])
r = subprocess.run([*os_.CMD, 'nastroyki'], input=b'\n', capture_output=True, timeout=120, env={**os.environ, 'EDITOR': 'true'})
if platform.system() == 'Windows':
    sh('taskkill', '/f', '/im', 'notepad.exe')
ok('настройките се отварят и сървърът се рестартира', r.returncode == 0 and alive(), (r.stdout + r.stderr).decode('utf-8', 'replace'))

# ── Обновява се сам (RG-112…RG-114) ──
NEXT = ROOT / 'next'
made = {}  # версия → (какво пише в release.json, какво се дава)


def publish(version, body, wrong=False):
    made[version] = ({'version': version, 'at': '2026-12-01T00:00:00Z', 'files': {NAME: {'sha256': ('0' * 64) if wrong else hashlib.sha256(body).hexdigest(), 'size': len(body)}}, 'notes': [{'version': version, 'date': '', 'items': ['**Проба**']}]}, body)
    globals()['latest'] = version


class Releases(http.server.BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def do_GET(self):
        m = re.fullmatch(r'/(?:latest/download|download/v([\d.]+))/(.+)', self.path)
        info = made.get(m[1] or latest) if m else None
        body = None if not info else json.dumps(info[0]).encode() if m[2] == 'release.json' else info[1] if m[2] == NAME else None
        self.send_response(200 if body else 404)
        self.send_header('Content-Length', str(len(body or b'')))
        self.end_headers()
        self.wfile.write(body or b'')

    log_message = lambda *a: None


hub = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Releases)
threading.Thread(target=hub.serve_forever, daemon=True).start()
jar = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))


def ask(path, body=None):
    """Като техника в браузъра: с един и същ вход през цялото време."""
    r = urllib.request.Request(f'http://127.0.0.1:{setting("PORT")}{path}', json.dumps(body).encode() if body is not None else None, {'content-type': 'application/json'})
    try:
        return json.load(jar.open(r, timeout=30))
    except urllib.error.HTTPError as e:
        try:
            return {'status': e.code, **json.loads(e.read() or b'{}')}
        except ValueError:
            # Временният адрес още не е готов: Cloudflare отговаря със своя страница.
            return {'status': e.code}
    except (OSError, ValueError) as e:
        return {'down': str(e)}


version = lambda: call('/api/health').get('version')


def state():
    try:
        return json.loads(text(os.path.join(os_.UPD, 'state.json')))
    except ValueError:
        return {}


ulog = lambda: json.dumps(state(), ensure_ascii=False) + '\n' + text(os.path.join(os_.UPD, 'obnovyavane.log'))[-2500:] + os_.log()
gaps = []


def watch(stop):
    """Колко секунди сървърът не отговаря."""
    last = time.time()
    while not stop.is_set():
        if alive():
            gaps.append(time.time() - last)
            last = time.time()
        time.sleep(0.3)


def update(to, seconds=900, start=lambda: ask('/api/update', {}), during=lambda: None):
    """Натиска „Обнови“ и чака края."""
    gaps.clear()
    stop = threading.Event()
    threading.Thread(target=watch, args=(stop,), daemon=True).start()
    began = time.strftime('%Y-%m-%dT%H:%M:%S', time.gmtime())
    got = start()
    during()
    end = lambda: state().get('to') == to and state().get('at', '') >= began and state().get('step') in ('done', 'failed') and not os.path.exists(os.path.join(os_.UPD, 'nedovarsheno'))
    fine = wait(end, seconds)
    time.sleep(1)
    stop.set()
    return fine, got, max(gaps or [999])


def offered(v):
    time.sleep(16)  # „Провери“ пита най-много веднъж на 15 секунди
    return ask('/api/update/check', {}).get('next', {}) or {}


c, o = os_.install(*(['/TASKS=mrezha'] if platform.system() == 'Windows' else []))
publish(VERSION, pathlib.Path(SETUP).read_bytes())
with open(os_.SETTINGS, 'a', encoding='utf-8') as f:
    f.write(f'UPDATE_URL=http://127.0.0.1:{hub.server_port}\n')
cmd('spri')
cmd('pusni')
wait(alive)
ask('/api/login', {'email': MAIL, 'password': PASS})
v = ask('/api/update')
ok('частта, която обновява, е на мястото си', os_.parts() and v.get('way') == 'installed' and v.get('version') == VERSION, str(v) + ulog())
keep = lambda: ask('/api/session').get('user', {}).get('name') == 'Проба' and setting('HOST') == '0.0.0.0' and setting('BACKUP_KEEP') == '7' and setting('PORT') == port

publish('98.0.1', os.urandom(3_000_000), wrong=True)
ok('новата версия се вижда', offered('98.0.1').get('version') == '98.0.1', ask('/api/update'))
fine, got, gap = update('98.0.1')
ok('подменен файл не се слага и сървърът не спира', fine and state()['step'] == 'failed' and version() == VERSION and gap < 5, f'{gap:.0f} сек. {got} {ulog()}')

publish('98.0.2', b'MZ' + os.urandom(3_000_000))
offered('98.0.2')
fine, got, gap = update('98.0.2')
ok(f'повреден инсталатор: работи предишната ({gap:.0f} сек. без сървър)', fine and state()['step'] == 'failed' and not state().get('down') and version() == VERSION and keep(), f'{got} {ulog()}')

publish('98.0.3', (NEXT / 'bad' / NAME).read_bytes())
offered('98.0.3')
fine, got, gap = update('98.0.3')
ok(f'версия, която разваля базата и не тръгва: върната е предишната с данните ({gap:.0f} сек. без сървър)', fine and state()['step'] == 'failed' and not state().get('down') and version() == VERSION and keep() and login(), f'{got} {ulog()}')
v = ask('/api/update')
ok('и на екрана пише защо', 'не тръгна' in str((v.get('state') or {}).get('error')) and v.get('busy') is False, v)
ok('частта, която обновява, още е там', os_.parts(), ulog())

if platform.system() == 'Windows':
    # Отказва и старият инсталатор: остава копието на програмата, от което се обновява.
    publish(VERSION, b'MZ' + os.urandom(3_000_000))
    publish('98.0.3', (NEXT / 'bad' / NAME).read_bytes())
    offered('98.0.3')
    fine, got, gap = update('98.0.3')
    ok(f'и без стар инсталатор предишната се връща, от копието ({gap:.0f} сек. без сървър)', fine and state()['step'] == 'failed' and not state().get('down') and version() == VERSION and keep() and login() and 'върнати от копието' in text(os.path.join(os_.UPD, 'obnovyavane.log')), f'{got} {ulog()}')
    left = [x for x in os.listdir(os_.APP) if x.startswith('staro-')]
    ok('и не остават излишни файлове', not left and os_.parts(), left)
    publish(VERSION, pathlib.Path(SETUP).read_bytes())

publish('98.1.0', (NEXT / 'good' / NAME).read_bytes())
offered('98.1.0')


def cut():
    ok('стига до инсталиране', wait(lambda: state().get('step') == 'install' and state().get('tries') == 1 and state().get('archive'), 300), ulog())
    time.sleep(2.5)
    ok('токът спира по средата', os_.cut(), ulog())


asked = []
term = lambda: asked.append(subprocess.Popen([*os_.CMD, 'obnovi'], stdout=subprocess.PIPE, stderr=subprocess.STDOUT))
fine, got, gap = update('98.1.0', start=term, during=cut)
ok(f'след прекъсване обновяването довършва само ({gap:.0f} сек. без сървър)', fine and state()['step'] == 'done' and version() == '98.1.0', ulog())
ok('човекът е още вътре, мрежата и настройките са същите', keep() and login(), text(os_.SETTINGS) + str(ask('/api/session')))
out = asked[0].communicate(timeout=60)[0].decode('utf-8', 'replace')
ok('командата „obnovi“ казва какво става', asked[0].returncode == 0 and ('Готово: версия 98.1.0' in out or 'продължава само' in out), out)
if platform.system() == 'Linux':
    c, o = sh('dpkg', '--audit')
    ok('и системата за пакети не остава прекъсната', c == 0 and not o.strip(), o)
v = ask('/api/update')
ok('на екрана пише „Готово“ и няма друга нова', (v.get('state') or {}).get('step') == 'done' and v.get('next') is None, v)
before = [x for x in os.listdir(os.path.join(os_.DATA, 'backups')) if x.startswith('predi-')]
ok('копията отпреди обновяването са запазени', 1 <= len(before) <= 5, before)
left = sorted(os.listdir(os_.UPD))
ok('не остават излишни инсталатори', sum(NAME in x for x in left) == 1 and any(x.startswith('98.1.0') for x in left), left)

# Още едно, без произшествия: колко време сградата остава без сървър.
publish('98.2.0', (NEXT / 'good2' / NAME).read_bytes())
offered('98.2.0')
held = os_.hold() if platform.system() == 'Windows' else None
fine, got, gap = update('98.2.0')
ok(f'обикновено обновяване{", докато „Проба от телефон“ е отворена" if held else ""} ({gap:.0f} сек. без сървър)', fine and state()['step'] == 'done' and version() == '98.2.0' and keep(), f'{got} {ulog()}')
if held:
    ok('пробата е затворена', held.poll() is not None)
c, o = cmd('obnovi', timeout=200)
wait(lambda: not os.path.exists(os.path.join(os_.UPD, 'nedovarsheno')), 60)
ok('последната версия не се слага пак', c == 0 and version() == '98.2.0' and (platform.system() == 'Windows' or 'Имате последната' in o), o + ulog())

# ── Махане ──
c, o = os_.uninstall()
ok('маха се чисто', c == 0 and not os_.there(), o[-1500:])
ok('и частта, която обновява', not os_.parts())
ok('но данните остават', os.path.exists(os.path.join(os_.DATA, 'domovapp.db')), o)
c, o = os_.install()
ok('сложена наново, програмата ги намира', c == 0 and wait(alive) and login(), o[-1500:] + os_.log())

# ── От изданието, което хората вече имат, до сегашното ──
FROM = '0.13.1'
os_.uninstall()
for x in {os_.DATA, os.path.dirname(os_.SETTINGS), os.path.dirname(os_.UPD)}:
    shutil.rmtree(x, ignore_errors=True)
old = os.path.join(tempfile.mkdtemp(), NAME)
urllib.request.urlretrieve(f'https://github.com/domovapp/domovapp.github.io/releases/download/v{FROM}/{NAME}', old)
c, o = os_.install('/TASKS=mrezha', file=old)
if platform.system() != 'Windows':
    cmd('mrezha', 'da')
ok(f'издание {FROM} е сложено', wait(alive) and version() == FROM, o[-1500:] + os_.log())
code = text(os_.CODE).strip()
r = call('/api/setup', {'code': code, 'name': 'Проба', 'email': MAIL, 'password': PASS})
port = setting('PORT')
c, o = os_.install()
ok(f'от {FROM} до {VERSION}: данните, мрежата и портът остават', c == 0 and wait(alive) and version() == VERSION and login() and setting('PORT') == port and setting('HOST') == '0.0.0.0', o[-1500:] + os_.log() + text(os_.SETTINGS))
ok('и оттук нататък се обновява сам', os_.parts(), os_.log())
print('Грешни:', bad)
sys.exit(1 if bad else 0)
