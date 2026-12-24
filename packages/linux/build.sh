#!/bin/sh
# Прави .deb от събраните файлове: packages/linux/build.sh папка-с-файловете изходен.deb
set -eu
cd "$(dirname "$0")/../.."
STAGE=$1 OUT=$2
VERSION=$(node -p "require('$(cd "$STAGE" && pwd)/package.json').version")
ARCH=$(dpkg --print-architecture)
D=$(mktemp -d)
mkdir -p "$D/DEBIAN" "$D/usr/lib" "$D/usr/bin" "$D/usr/lib/systemd/system" "$D/usr/share/applications" "$D/usr/share/icons/hicolor/512x512/apps" "$D/usr/share/doc/domovapp-server"
cp -r "$STAGE" "$D/usr/lib/domovapp"
sed 's|@LIB@|/usr/lib/domovapp|g' packages/domovapp.sh > "$D/usr/bin/domovapp"
cp packages/linux/*.service packages/linux/*.path "$D/usr/lib/systemd/system/"
cp packages/linux/*.desktop "$D/usr/share/applications/"
cp static/brand/icon-512.png "$D/usr/share/icons/hicolor/512x512/apps/domovapp.png"
cp LICENSE "$D/usr/share/doc/domovapp-server/copyright"
cp packages/linux/postinst packages/linux/prerm packages/linux/postrm "$D/DEBIAN/"
cat > "$D/DEBIAN/control" <<C
Package: domovapp-server
Version: $VERSION
Architecture: $ARCH
Maintainer: Domovapp <domovapp@users.noreply.github.com>
Installed-Size: $(du -sk "$D/usr" | cut -f1)
Depends: libc6 (>= 2.28), libstdc++6, passwd
Recommends: ca-certificates
Section: misc
Priority: optional
Homepage: https://domovapp.github.io
Description: Домовата книга на входа, на ваш сървър
 Каса, лични сметки, допитвания и общи събрания за етажна собственост.
 Съседите влизат от телефона си, а данните остават на този компютър.
C
find "$D" -type d -exec chmod 755 {} +
find "$D" -type f -exec chmod 644 {} +
chmod 755 "$D/usr/bin/domovapp" "$D/usr/lib/domovapp/node" "$D/DEBIAN/postinst" "$D/DEBIAN/prerm" "$D/DEBIAN/postrm"
mkdir -p "$(dirname "$OUT")"
dpkg-deb --root-owner-group -Zxz --build "$D" "$OUT"
rm -rf "$D"
