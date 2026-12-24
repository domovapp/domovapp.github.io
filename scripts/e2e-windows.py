"""Инсталаторът на истински Windows: слага, влиза, спира, обновява, маха. Пуска се в GitHub с права на администратор.

python scripts/e2e-windows.py windows/out/Domovapp-Server-Setup.exe
"""
import http.cookiejar, json, os, re, shutil, socket, subprocess, sys, time, urllib.error, urllib.request

SETUP = os.path.abspath(sys.argv[1])
APP = r'C:\Program Files\Domovapp'
ROOT = r'C:\ProgramData\Domovapp'
NODE = [rf'{APP}\node.exe', '--disable-warning=ExperimentalWarning']
MAIL, PASS = 'proba@example.com', 'дълга парола 1'
bad = 0
sys.stdout.reconfigure(encoding='utf-8')


def ok(what, good, info=''):
    global bad
    print(('✓ ' if good else '✗ ') + what, '' if good else info, flush=True)
    if not good:
        bad += 1
        print('::error::' + (what + ' | ' + str(info)).replace('\n', '%0A')[:3000], flush=True)


def sh(*a, timeout=300, **k):
    r = subprocess.run(a, capture_output=True, timeout=timeout, **k)
    return r.returncode, (r.stdout + r.stderr).decode('utf-8', 'replace')


def text(path):
    try:
        return open(path, encoding='utf-8').read()
    except OSError as e:
        return f'({e})'


def install(*more):
    return sh(SETUP, '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', rf'/LOG={os.environ["TEMP"]}\setup.log', *more, timeout=600)[0]


def setting(key):
    m = re.search(rf'^{key}=(.*)$', text(rf'{ROOT}\nastroyki.txt'), re.M)
    return m[1].strip() if m else ''


def call(path, body=None, base=None, jar=None):
    o = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar if jar is not None else http.cookiejar.CookieJar()))
    r = urllib.request.Request((base or f'http://127.0.0.1:{setting("PORT")}') + path, json.dumps(body).encode() if body is not None else None, {'content-type': 'application/json', 'user-agent': 'proba'})
    try:
        return json.load(o.open(r, timeout=15))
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
alive = lambda: call('/api/health').get('ok') is True
state = lambda: 'RUNNING' in sh('sc.exe', 'query', 'Domovapp')[1]

# ── Първо слагане, когато 8080 е зает ──
busy = socket.socket()
busy.bind(('0.0.0.0', 8080))
busy.listen()
code = install()
busy.close()
ok('инсталаторът свършва без грешка', code == 0, code)
ok('услугата работи', state() and wait(alive), text(rf'{ROOT}\instalirane.log')[-1800:] + text(rf'{ROOT}\danni\server.log')[-900:])
ok('зает порт се заобикаля', setting('PORT') not in ('', '8080'), setting('PORT'))
ok('без отметката слуша само на този компютър', setting('HOST') == '127.0.0.1', setting('HOST'))
qc = sh('sc.exe', 'qc', 'Domovapp')[1]
ok('тръгва сама с компютъра и не е с правата на администратор', 'AUTO_START' in qc and r'NT SERVICE\Domovapp' in qc, qc)
acl = sh('icacls', rf'{ROOT}\danni')[1]
ok('данните не се виждат от другите хора на компютъра', 'NT SERVICE' in acl and not re.search(r'Users|Everyone', acl), acl)

# ── Първо влизане от иконата ──
out = rf'{os.environ["TEMP"]}\adres.txt'
sh(rf'{APP}\Domovapp.exe', 'adres', out)
hit = re.fullmatch(r'http://localhost:(\d+)/login#kod=([A-Z0-9-]{14})', text(out))
ok('иконата отваря първото влизане с попълнен код', bool(hit), text(out))
r = call('/api/setup', {'code': hit[2] if hit else '', 'name': 'Проба', 'email': MAIL, 'password': PASS})
ok('първият профил се прави с този код', 'error' not in r and 'down' not in r, r)
ok('влиза се с него', login())
ok('файлът с кода изчезва', wait(lambda: not os.path.exists(rf'{ROOT}\vhod\kod.txt'), 90))
sh(rf'{APP}\Domovapp.exe', 'adres', out)
ok('после иконата отваря началото', text(out).endswith(f':{setting("PORT")}/'), text(out))
ok('нощният архив е направен', any(x.startswith('domovapp-') for x in os.listdir(rf'{ROOT}\danni\backups')))
page = urllib.request.urlopen(f'http://127.0.0.1:{setting("PORT")}/login').read().decode()
ok('страницата е на български', 'Domovapp' in page and 'lang="bg"' in page, page[:300])

# ── Срив, спиране, пускане ──
kill = "Get-Process node -ErrorAction SilentlyContinue | Where-Object Path -like 'C:\\Program Files\\Domovapp*' | Stop-Process -Force"
sh('powershell', '-NoProfile', '-Command', kill)
ok('след срив тръгва сама', wait(alive, 30) and login(), text(rf'{ROOT}\danni\server.log')[-900:])
t = time.time()
sh('net', 'stop', 'Domovapp')
ok('спира спокойно, след като запише всичко', 'Спря с код 0' in text(rf'{ROOT}\danni\server.log') and time.time() - t < 12, text(rf'{ROOT}\danni\server.log')[-900:])
sh('net', 'start', 'Domovapp')
ok('тръгва пак и данните са там', wait(alive) and login())

# ── Команди и временен адрес ──
c, o = sh('cmd', '/c', rf'{APP}\domovapp.cmd', 'parola', MAIL)
ok('нова парола от командния ред', c == 0 and '/login#' in o, o)
p = subprocess.Popen([*NODE, rf'{APP}\server\windows.ts', 'proba'], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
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
p.stdin.write(b'\n')
p.stdin.close()
p.wait(60)
ok('след края адресът е махнат и всичко работи', setting('PUBLIC_URL') == '' and wait(alive) and login(), setting('PUBLIC_URL'))

# ── Обновяване върху старото ──
port = setting('PORT')
with open(rf'{ROOT}\nastroyki.txt', 'a', encoding='utf-8') as f:
    f.write('BACKUP_KEEP=7\nBACKUP_DIR=C:\\Domovapp-arhiv\n')
for x in os.listdir(rf'{ROOT}\danni\backups'):
    os.remove(rf'{ROOT}\danni\backups\{x}')
open(rf'{APP}\server\star.ts', 'w').close()
ok('обновяването свършва без грешка', install('/TASKS=mrezha') == 0)
ok('данните и настройките са запазени', wait(alive) and login() and setting('PORT') == port and setting('BACKUP_KEEP') == '7', text(rf'{ROOT}\nastroyki.txt'))
ok('архивът отива и на второто място', wait(lambda: os.path.isdir(r'C:\Domovapp-arhiv') and any(x.endswith('.db') for x in os.listdir(r'C:\Domovapp-arhiv')), 20), text(rf'{ROOT}\danni\server.log')[-900:])
ok('старите файлове ги няма', not os.path.exists(rf'{APP}\server\star.ts'))
fw = sh('netsh', 'advfirewall', 'firewall', 'show', 'rule', 'name=Domovapp Server')
ok('с отметката се отваря за домашната мрежа', setting('HOST') == '0.0.0.0' and fw[0] == 0 and port in fw[1], fw[1])

# ── „Настройки на сървъра“ ──
r = subprocess.run([*NODE, rf'{APP}\server\windows.ts', 'otvori'], input=b'\n', capture_output=True, timeout=120)
sh('taskkill', '/f', '/im', 'notepad.exe')
ok('настройките се отварят и сървърът се рестартира', r.returncode == 0 and alive(), (r.stdout + r.stderr).decode('utf-8', 'replace'))

# ── Махане ──
c = sh(rf'{APP}\unins000.exe', '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART')[0]
wait(lambda: not os.path.exists(rf'{APP}\node.exe'), 60)
ok('маха се чисто', c == 0 and sh('sc.exe', 'query', 'Domovapp')[0] != 0 and not os.path.exists(rf'{APP}\node.exe'), os.listdir(APP) if os.path.exists(APP) else '')
ok('и правилото в защитната стена го няма', sh('netsh', 'advfirewall', 'firewall', 'show', 'rule', 'name=Domovapp Server')[0] != 0)
ok('но данните остават', os.path.exists(rf'{ROOT}\danni\domovapp.db'))
ok('сложена наново, програмата ги намира', install() == 0 and wait(alive) and login())
shutil.copy(rf'{ROOT}\instalirane.log', os.path.dirname(SETUP))
print('Грешни:', bad)
sys.exit(1 if bad else 0)
