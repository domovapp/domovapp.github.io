#!/bin/sh
# Прави .pkg за Apple и Intel: packages/mac/build.sh папка-с-файловете изходен.pkg. Само на Mac.
set -eu
cd "$(dirname "$0")/../.."
STAGE=$1 OUT=$2
VERSION=$(node -p "require('$(cd "$STAGE" && pwd)/package.json').version")
D=$(mktemp -d)
R="$D/root" L=/usr/local/lib/domovapp A=/Applications/Domovapp
mkdir -p "$R/usr/local/lib" "$R/usr/local/bin" "$R/Library/LaunchDaemons" "$R$A" "$D/scripts" "$D/res" "$D/icon.iconset"
cp -R "$STAGE" "$R$L"
sed "s|@LIB@|$L|g" packages/domovapp.sh > "$R/usr/local/bin/domovapp"
cp packages/mac/io.github.domovapp.*.plist "$R/Library/LaunchDaemons/"

for s in 16 32 128 256; do
	sips -z $s $s static/brand/icon-512.png --out "$D/icon.iconset/icon_${s}x${s}.png" >/dev/null
	sips -z $((s * 2)) $((s * 2)) static/brand/icon-512.png --out "$D/icon.iconset/icon_${s}x${s}@2x.png" >/dev/null
done
cp static/brand/icon-512.png "$D/icon.iconset/icon_512x512.png"
iconutil -c icns "$D/icon.iconset" -o "$D/icon.icns"

APP="$R$A/Domovapp.app"
osacompile -o "$APP" packages/mac/Domovapp.applescript
rm -f "$APP/Contents/Resources/Assets.car"
cp "$D/icon.icns" "$APP/Contents/Resources/applet.icns"
P="$APP/Contents/Info.plist"
plutil -remove CFBundleIconName "$P" 2>/dev/null || true
plutil -replace CFBundleIconFile -string applet "$P"
plutil -replace CFBundleIdentifier -string io.github.domovapp.open "$P"
plutil -replace CFBundleShortVersionString -string "$VERSION" "$P"
codesign --force --deep --sign - "$APP"

for x in "Проба от телефон:proba" "Настройки на сървъра:nastroyki" "Файл за проверка:proverka" "Махни Domovapp:mahni"; do
	printf '#!/bin/sh\nclear\necho "Mac ще поиска паролата ви."\nsudo /usr/local/bin/domovapp %s\n' "${x#*:}" > "$R$A/${x%%:*}.command"
done
find "$R" -type d -exec chmod 755 {} +
chmod 755 "$R/usr/local/bin/domovapp" "$R$L/node" "$R$A"/*.command
chmod 644 "$R/Library/LaunchDaemons/"*.plist

cp packages/mac/preinstall packages/mac/postinstall "$D/scripts/"
chmod 755 "$D/scripts/"*
# Без това Installer може да сложи програмата там, където намери по-старо копие.
pkgbuild --analyze --root "$R" "$D/parts.plist" >/dev/null
plutil -replace 0.BundleIsRelocatable -bool NO "$D/parts.plist"
# При връщане на предишната версия и иконата е по-старата.
plutil -replace 0.BundleIsVersionChecked -bool NO "$D/parts.plist"
pkgbuild --root "$R" --component-plist "$D/parts.plist" --scripts "$D/scripts" --identifier io.github.domovapp.server --version "$VERSION" --ownership recommended "$D/server.pkg" >/dev/null
sed "s/@VERSION@/$VERSION/g" packages/mac/distribution.xml > "$D/distribution.xml"
cp packages/mac/welcome.html "$D/res/"
mkdir -p "$(dirname "$OUT")"
productbuild --distribution "$D/distribution.xml" --resources "$D/res" --package-path "$D" "$OUT" >/dev/null
rm -rf "$D"
