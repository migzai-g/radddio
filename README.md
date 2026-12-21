# radddio

App desktop minimalista (Linux) para guardar suas rádios e mixes, com capa. Visual de biblioteca estilo Spotify, mas em preto fosco, blocos colados por linhas de 1px e um único acento amarelo, no espírito do [Monkeytype](https://monkeytype.com) e de um desktop tiling.

Você **arrasta** músicas (ou pastas) para dentro, o radddio guarda uma cópia, e dá para renomear, reordenar e colocar imagem em cada item.

## Instalação

Requisito: o Electron do sistema (recomendado) ou Node.js + npm.

```bash
# Arch / CachyOS
sudo pacman -S electron

# Debian / Ubuntu (usa o npm)
sudo apt install nodejs npm
```

Depois:

```bash
git clone https://github.com/SEU-USUARIO/radddio.git
cd radddio
bash install.sh
```

O `install.sh` cria o comando `radddio` em `~/.local/bin` e uma entrada `radddio.desktop` em `~/.local/share/applications`.

Pronto: abra o launcher (**super+R**), digite `radddio` e dê enter.

**Não mova nem apague a pasta do projeto** depois de instalar, pois o launcher aponta para ela. Se mover, rode `bash install.sh` de novo.

### Problemas comuns

| sintoma | solução |
| --- | --- |
| `Electron failed to install correctly` | o npm novo bloqueia o download do binário. Use o Electron do sistema (`sudo pacman -S electron`) e rode `bash install.sh` de novo |
| janela abre em branco | o launcher já usa `--no-sandbox --disable-dev-shm-usage`. Se criou o comando à mão, inclua essas flags |
| não aparece no rofi | `update-desktop-database ~/.local/share/applications` e `rm -f ~/.cache/rofi*`; confira se o rofi está em `drun` |

O comando que o launcher executa é:

```bash
electron /caminho/para/radddio --no-sandbox --disable-dev-shm-usage --ozone-platform-hint=auto
```

## Como usar

| ação | como |
| --- | --- |
| adicionar músicas | arraste arquivos ou pastas para a janela, ou clique em **+ músicas** |
| colocar capa | solte uma imagem em cima de um item, ou passe o mouse e clique em **capa** |
| renomear | duplo clique no nome |
| reordenar | arraste os itens |
| tocar | clique na capa |
| remover | passe o mouse no item e clique em **remover** |
| rádio ao vivo | **+ stream** e cole a URL (ex: `https://stream-relay-geo.ntslive.net/stream`) |

Atalhos:

| tecla | ação |
| --- | --- |
| `espaço` | play / pause |
| `←` `→` | anterior / próxima |
| `↑` `↓` | volume |
| `enter` | tocar o item focado |

Formatos de áudio: mp3, flac, wav, ogg, opus, m4a, aac, webm, wma. Quando uma música termina, a próxima toca automaticamente. As teclas de mídia do teclado e o `playerctl` funcionam.

## Onde ficam os dados

Tudo em `~/.local/share/radddio/`:

```
~/.local/share/radddio/
├── library.json   # lista, nomes e ordem
├── tracks/        # cópias das músicas
└── covers/        # imagens de capa
```

Para fazer backup ou levar para outro PC, copie essa pasta.

## Desinstalar

```bash
bash uninstall.sh
```

Isso remove o launcher e o comando, mas mantém sua biblioteca.

## Gerar um AppImage (opcional)

```bash
npm install
npm run dist
```

O arquivo sai em `dist/`.

## Publicar no GitHub

```bash
git init
git add .
git commit -m "radddio"
git branch -M main
git remote add origin https://github.com/SEU-USUARIO/radddio.git
git push -u origin main
```

## Estrutura

```
radddio/
├── main.js        # processo principal (janela, biblioteca em disco)
├── preload.js     # ponte entre a interface e o sistema de arquivos
├── index.html
├── style.css
├── script.js      # interface, player, arrastar e soltar
├── build/         # ícone
├── install.sh
├── uninstall.sh
└── package.json
```

## Licença

MIT
