#!/usr/bin/env bash
# Instala o radddio para o usuário atual e cria a entrada no launcher (rofi/super+R).
# Rode com: bash install.sh
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BIN_DIR="$HOME/.local/bin"
APPS_DIR="$HOME/.local/share/applications"
ICON_DIR="$HOME/.local/share/icons/hicolor/512x512/apps"

# 1) escolhe o Electron: o do sistema (recomendado) ou o do npm
if command -v electron >/dev/null 2>&1; then
  ELECTRON="$(command -v electron)"
  echo "→ usando o electron do sistema: $ELECTRON"
else
  if ! command -v npm >/dev/null 2>&1; then
    echo "Nem electron nem npm encontrados."
    echo "  Arch/CachyOS: sudo pacman -S electron"
    echo "  Debian/Ubuntu: sudo apt install nodejs npm"
    exit 1
  fi
  echo "→ instalando electron via npm..."
  (cd "$DIR" && npm install --no-audit --no-fund)
  ELECTRON="$DIR/node_modules/.bin/electron"
  if [ ! -x "$ELECTRON" ] || ! "$ELECTRON" --version >/dev/null 2>&1; then
    echo
    echo "O npm não baixou o binário do Electron (npm novos bloqueiam o postinstall)."
    echo "Instale o do sistema e rode este script de novo:"
    echo "  sudo pacman -S electron"
    exit 1
  fi
fi

mkdir -p "$BIN_DIR" "$APPS_DIR" "$ICON_DIR"

echo "→ copiando ícone..."
cp "$DIR/build/icon.png" "$ICON_DIR/radddio.png"

echo "→ criando comando 'radddio'..."
cat > "$BIN_DIR/radddio" <<EOF
#!/usr/bin/env bash
exec "$ELECTRON" "$DIR" --no-sandbox --disable-dev-shm-usage --ozone-platform-hint=auto "\$@"
EOF
chmod +x "$BIN_DIR/radddio"

echo "→ criando entrada no launcher..."
cat > "$APPS_DIR/radddio.desktop" <<EOF
[Desktop Entry]
Type=Application
Version=1.0
Name=radddio
GenericName=Radio player
Comment=Suas rádios e mixes, minimalista
Exec=$BIN_DIR/radddio
Icon=radddio
Terminal=false
Categories=AudioVideo;Audio;Player;
Keywords=radio;nts;musica;music;mix;player;
StartupWMClass=radddio
EOF

command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$APPS_DIR" || true
command -v gtk-update-icon-cache >/dev/null 2>&1 && gtk-update-icon-cache -q -t "$HOME/.local/share/icons/hicolor" || true

echo
echo "pronto. abra o launcher (super+R), digite 'radddio' e dê enter."
echo "ou rode no terminal: radddio"
case ":$PATH:" in
  *":$BIN_DIR:"*) ;;
  *) echo "obs: $BIN_DIR não está no seu PATH (o launcher funciona mesmo assim)." ;;
esac
