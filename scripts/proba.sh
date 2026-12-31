#!/bin/sh
# Проба на Domovapp Server на чиста Linux машина. Пуска програмата и временен https адрес от Cloudflare,
# за да се пробва и от телефон. Регистрация и домейн не трябват.
#
#   curl -fsSLO https://raw.githubusercontent.com/domovapp/domovapp.github.io/main/scripts/proba.sh
#   sh proba.sh          пуска или обновява; накрая пише адреса и кода
#   sh proba.sh spri     спира, данните остават
#   sh proba.sh izchisti спира и трие всичко от пробата
#
# Само за проба с измислени данни: адресът е временен и се сменя, когато тунелът тръгне наново.
set -eu
DIR="${DOMOVAPP_DIR:-$HOME/domovapp-proba}"

if ! command -v docker >/dev/null 2>&1; then
	echo 'Docker го няма. Инсталирам го с официалния скрипт от get.docker.com…'
	curl -fsSL https://get.docker.com -o /tmp/get-docker.sh
	if [ "$(id -u)" = 0 ]; then sh /tmp/get-docker.sh; else sudo sh /tmp/get-docker.sh; fi
fi
# Без права върху Docker командите минават през sudo.
D=docker
docker info >/dev/null 2>&1 || D='sudo docker'
$D info >/dev/null 2>&1 || { echo 'Docker е инсталиран, но не работи. Пуснете го и опитайте пак.'; exit 1; }

mkdir -p "$DIR"
cd "$DIR"
case "${1:-}" in
	spri) $D compose stop; echo 'Спряно. Данните са запазени.'; exit 0 ;;
	izchisti) $D compose down -v; rm -f compose.yaml .env; echo 'Пробата е изтрита.'; exit 0 ;;
esac

cat > compose.yaml <<'YAML'
name: domovapp-proba
services:
  domovapp:
    image: ghcr.io/domovapp/domovapp-server:latest
    restart: unless-stopped
    ports:
      - '8080:8080'
    volumes:
      - danni:/data
    environment:
      TZ: Europe/Sofia
      PUBLIC_URL: ${PUBLIC_URL:-}
  tunel:
    image: cloudflare/cloudflared:latest
    restart: unless-stopped
    command: tunnel --no-autoupdate --url http://domovapp:8080
volumes:
  danni:
YAML
[ -f .env ] || echo 'PUBLIC_URL=' > .env

$D compose pull
$D compose up -d

echo 'Чакам адреса от Cloudflare…'
url=''
i=0
while [ -z "$url" ] && [ $i -lt 40 ]; do
	sleep 2
	i=$((i + 1))
	# Последният адрес: при ново пускане на тунела в лога има и стари.
	url=$($D compose logs --no-color tunel 2>/dev/null | grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' | grep -v '//api\.' | tail -1 || true)
done
[ -n "$url" ] || { echo "Няма адрес от Cloudflare. Вижте: cd $DIR && $D compose logs tunel"; exit 1; }

if [ "PUBLIC_URL=$url" != "$(cat .env)" ]; then
	echo "PUBLIC_URL=$url" > .env
	$D compose up -d domovapp
fi

i=0
until curl -fs http://localhost:8080/api/health >/dev/null 2>&1; do
	i=$((i + 1))
	[ $i -lt 30 ] || { echo "Програмата не отговаря. Вижте: cd $DIR && $D compose logs domovapp"; exit 1; }
	sleep 2
done
# Cloudflare понякога обявява новия адрес чак след минути. Който го отвори по-рано, помни, че го няма.
$D compose exec -T domovapp node --disable-warning=ExperimentalWarning server/named-cli.ts "$url" || true
code=$($D compose logs --no-color domovapp 2>/dev/null | grep -o 'Код: [A-Z0-9-]*' | tail -1 || true)
fresh=$(curl -fs http://localhost:8080/api/session 2>/dev/null | grep -c '"setup":true' || true)

echo
echo "Адрес:  $url"
if [ "$fresh" = 1 ]; then echo "$code (за първото влизане)"; else echo 'Първият профил вече е направен: влезте с имейла и паролата си.'; fi
echo "Папка:  $DIR"
