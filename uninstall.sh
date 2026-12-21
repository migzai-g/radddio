#!/usr/bin/env bash
# Remove o launcher, o comando e o ícone. Sua biblioteca (~/.local/share/radddio) NÃO é apagada.
set -euo pipefail

rm -f "$HOME/.local/bin/radddio"
rm -f "$HOME/.local/share/applications/radddio.desktop"
rm -f "$HOME/.local/share/icons/hicolor/512x512/apps/radddio.png"
command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$HOME/.local/share/applications" || true

echo "radddio removido do launcher."
echo "suas músicas continuam em ~/.local/share/radddio (apague a pasta se quiser limpar tudo)."
