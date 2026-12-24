"""Инсталаторът на истинска машина: слага, влиза, срива, спира, обновява, маха. Пуска се в GitHub с права на администратор.

Windows: python scripts/e2e-install.py out/Domovapp-Server-Setup.exe
Linux:   sudo python3 scripts/e2e-install.py out/Domovapp-Server-Linux-x64.deb
Mac:     sudo python3 scripts/e2e-install.py out/Domovapp-Server-Mac.pkg
"""
import http.cookiejar, json, os, pathlib, platform, re, shutil, socket, subprocess, sys, tempfile, time, urllib.error, urllib.request

SETUP = os.path.abspath(sys.argv[1])
MAIL, PASS = 'proba@example.com', 'дълга парола 1'
bad = 0
sys.stdout.reconfigure(encoding='utf-8')


def ok(what, good, info=''):
    global bad
    print(('✓ ' if good else '✗ ') + what, '' if good else info, flush=True)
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

    def install(self, *more):
        return sh(SETUP, '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', *more)

    def uninstall(self):
        c = sh(rf'{self.APP}\unins000.exe', '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART')
        wait(lambda: not self.there(), 60)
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


class Linux:
    APP = '/usr/lib/domovapp'
    SETTINGS, DATA, CODE = '/etc/domovapp/nastroyki.txt', '/var/lib/domovapp', '/run/domovapp/kod.txt'
    CMD = ['domovapp']
    EXTRA = '/mnt/domovapp-arhiv'

    def install(self, *more):
        return sh('apt-get', 'install', '-y', '--reinstall', SETUP)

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
    calm = lambda self: 'ExecMainStatus=0' in sh('systemctl', 'show', 'domovapp', '-p', 'ExecMainStatus')[1]


class Mac:
    APP, ROOT = '/usr/local/lib/domovapp', '/Library/Application Support/Domovapp'
    SETTINGS, DATA, CODE = f'{ROOT}/nastroyki.txt', f'{ROOT}/danni', f'{ROOT}/vhod/kod.txt'
    CMD = ['/usr/local/bin/domovapp']
    EXTRA = '/Users/Shared/domovapp-arhiv'

    def install(self, *more):
        return sh('installer', '-pkg', SETUP, '-target', '/', '-verboseR')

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
        return {'status': e.code, **json.loads(e.read() or b'{}')}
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
    if 'натиснете Enter' in seen or 'Натиснете Enter' in seen:
        break
url = re.search(r'https://[a-z0-9-]+\.trycloudflare\.com', seen)
if url:
    ok('временният адрес се отваря от интернет', wait(lambda: call('/api/health', base=url[0]).get('ok') is True, 60), seen)
    ok('и сървърът го знае', setting('PUBLIC_URL') == url[0], setting('PUBLIC_URL'))
else:
    print('::warning::Cloudflare не даде адрес, тази проба е пропусната: ' + seen[-500:].replace('\n', ' '))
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
c, o = os_.install('/TASKS=mrezha')
ok('обновяването свършва без грешка', c == 0, o[-1500:])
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

# ── Махане ──
c, o = os_.uninstall()
ok('маха се чисто', c == 0 and not os_.there(), o[-1500:])
ok('но данните остават', os.path.exists(os.path.join(os_.DATA, 'domovapp.db')), o)
c, o = os_.install()
ok('сложена наново, програмата ги намира', c == 0 and wait(alive) and login(), o[-1500:] + os_.log())
print('Грешни:', bad)
sys.exit(1 if bad else 0)
