#!/bin/sh
# Vesper'i uygulama menüsüne ekler (yönetici yetkisi gerekmez).
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
APPS="${XDG_DATA_HOME:-$HOME/.local/share}"
mkdir -p "$APPS/vesper-app" "$APPS/applications"
cp "$HERE/vesper" "$APPS/vesper-app/vesper.yeni"
mv -f "$APPS/vesper-app/vesper.yeni" "$APPS/vesper-app/vesper"
cp "$HERE/vesper.png" "$APPS/vesper-app/vesper.png"
cat > "$APPS/applications/vesper-app.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Vesper
Comment=Bilgisayarındaki tüm AI'lar tek yerde
Exec="$APPS/vesper-app/vesper"
Icon=$APPS/vesper-app/vesper.png
Terminal=false
Categories=Utility;
EOF
echo "Kuruldu. Uygulama menüsünden Vesper'i açabilirsin."
