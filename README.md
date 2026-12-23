# radddio

App desktop minimalista (Linux) para guardar suas rádios e mixes, com capa. Visual de biblioteca estilo Spotify, mas em preto fosco, blocos colados por linhas de 1px e um único acento amarelo, no espírito do [Monkeytype](https://monkeytype.com) e de um desktop tiling.

Você **arrasta** músicas (ou pastas) para dentro, o radddio guarda uma cópia, e dá para renomear, reordenar e colocar imagem em cada item.

Uma **pasta vira um álbum**: as faixas entram na ordem certa (pelas tags, não pelo nome do arquivo), com capa, artista e ano. Também há playlists, fila de reprodução, favoritos, busca, abas e ordenação.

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
git clone https://github.com/migzai-g/radddio.git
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

## Atualizar

O launcher aponta para a pasta do projeto, então atualizar é só trocar os arquivos nela e reabrir o app. Não precisa rodar o `install.sh` de novo.

Se você usa git:

```bash
cd /caminho/para/radddio
git pull
```

Se recebeu os arquivos num zip, extraia por cima da pasta:

```bash
cd /caminho/para/radddio
unzip -o ~/Downloads/radddio-v1.1.zip
```

Depois feche o radddio por completo (`pkill -f radddio`) e abra de novo. O app só aceita uma janela: se a versão antiga continuar aberta, abrir outra vez apenas traz essa janela para a frente.

Sua biblioteca fica em `~/.local/share/radddio/` e não é mexida pela atualização. Rode `bash install.sh` de novo apenas se tiver movido a pasta do projeto.

Para saber o caminho da pasta, olhe a linha `exec` do launcher:

```bash
cat ~/.local/bin/radddio
```

## Interface (v1.2)

- Barra lateral: início, filtros da biblioteca, playlists e botões de adicionar.
- Início: faixa atual, voltar a ouvir, adicionados há pouco e favoritos.
- Painel "A seguir" à direita (`q` abre e fecha; começa aberto em janelas a partir de 1200px).
- Player flutuante na parte de baixo.

## Nicotine+ (v1.3)

Com o radddio aberto, o que o [Nicotine+](https://nicotine-plus.org) terminar de baixar entra sozinho na biblioteca: uma pasta vira álbum. A pasta vigiada é `~/Músicas`. Para usar outra, defina a variável `RADDDIO_WATCH` (no fish: `set -Ux RADDDIO_WATCH /caminho`) e entre de novo na sessão.

- A importação acontece depois de uns 2 minutos sem mudanças na pasta.
- O que já estava lá na primeira abertura não é importado (use **+ pasta**).
- O radddio guarda uma cópia; o original continua na pasta do Nicotine+.
- Se faixas chegarem depois de o álbum ter sido importado, use **+ faixas**.

Baixe apenas o que você tem o direito de baixar.

## No celular (v1.6)

Com o radddio aberto no PC, o Android mostra a mesma interface do desktop. O celular só ouve: adicionar e editar continua no PC.

1. Instale o [Tailscale](https://tailscale.com/download) no PC e no celular e entre com a mesma conta.
2. No PC, rode uma vez:

   ```bash
   sudo tailscale serve --bg 4747
   ```

3. Instale o `radddio.apk` no celular e digite o endereço `….ts.net` que o comando mostrou.

O PC precisa estar ligado, sem suspender, e com o radddio aberto. O servidor escuta só em `127.0.0.1` (porta 4747), então apenas seus aparelhos do Tailscale chegam nele. Não use `tailscale funnel`, que deixaria a biblioteca pública. Para outra porta, defina `RADDDIO_PORT`; `RADDDIO_PORT=0` desliga.

### Offline

Abra um álbum ou playlist e toque em **⭳ baixar**. O que foi baixado toca com o PC desligado e aparece na aba **baixados**. Deixe o app aberto até o download terminar. Tocar em **✓ baixado** remove do celular. Desinstalar o app ou limpar os dados dele apaga os downloads.

### Gerar o APK

```bash
sh android/build.sh   # os pacotes necessários estão no começo do script
```

A chave fica em `android/radddio.keystore` (fora do git). Guarde esse arquivo: sem ele, uma versão nova só instala depois de desinstalar a antiga.

## Como usar

| ação | como |
| --- | --- |
| adicionar um álbum | arraste uma **pasta** para a janela, ou **+ pasta** |
| adicionar músicas | arraste arquivos, ou **+ músicas** |
| acrescentar faixas a um álbum | abra o álbum e arraste arquivos, ou **+ faixas** |
| colocar capa | solte uma imagem em cima de um item (ou da capa grande do álbum), ou **capa** |
| abrir álbum/playlist | clique na capa |
| tocar | clique na capa de uma faixa, ou no **▶** de um álbum/playlist |
| renomear | duplo clique no nome (✎ para faixas de álbum) |
| reordenar | arraste os itens, ou as faixas dentro de um álbum/playlist |
| fila | **fila** em qualquer faixa ou álbum toca a seguir; `q` abre o painel |
| playlist | **+ playlist**, ou **+pl** em qualquer faixa/álbum; **salvar** no painel da fila guarda a fila como playlist |
| remover | **remover** no item (as cópias do radddio são apagadas, os originais não) |
| rádio ao vivo | **+ stream** e cole a URL (ex: `https://stream-relay-geo.ntslive.net/stream`) |

### Álbuns

- Nome, artista, ano e ordem das faixas vêm das tags (ID3, FLAC, Ogg/Opus e M4A). Sem tags, usa o nome da pasta e o número no começo do nome do arquivo (`01 - nome.mp3`).
- A capa vem de `cover.jpg`, `folder.jpg`, `front.png` etc. na pasta; se não houver, da capa embutida nos arquivos.
- Pastas `CD1/CD2` com a mesma tag de álbum viram um álbum só.
- Arquivos soltos que compartilham a mesma tag de álbum também são agrupados.

### Abas, busca e ordem

Abas: todos, álbuns, playlists, faixas, streams e **recentes** (o que você ouviu por último). O botão **ordem** alterna entre manual, a-z, novos e mais tocados. A busca (`/`) acha também pelo nome de faixas e artistas dentro dos álbuns.

Atalhos:

| tecla | ação |
| --- | --- |
| `espaço` | play / pause |
| `←` `→` | anterior / próxima (anterior volta ao início se passou de 3 s) |
| `shift` + `←` `→` | voltar / avançar 10 s |
| `0`-`9` | pular para 0%-90% da faixa |
| `↑` `↓` | volume |
| `m` | mudo |
| `s` / `r` | aleatório / repetir (off, all, one) |
| `f` | favoritar o que está tocando |
| `q` | abrir/fechar a fila |
| `g` | ir ao álbum que está tocando |
| `/` | buscar |
| `esc` / `backspace` | fechar fila / voltar à biblioteca |
| `enter` | tocar ou abrir o item focado |

Formatos de áudio: mp3, flac, wav, ogg, opus, m4a, aac, webm, wma. Quando uma faixa termina, a próxima toca automaticamente. O radddio lembra onde você parou (e a fila). As teclas de mídia do teclado e o `playerctl` funcionam, inclusive com título, artista, álbum e capa.

## Onde ficam os dados

Tudo em `~/.local/share/radddio/`:

```
~/.local/share/radddio/
├── library.json   # itens, álbuns, playlists, nomes e ordem
├── library.json.bak  # cópia da biblioteca da versão anterior (criada uma vez)
├── tracks/        # cópias das músicas
└── covers/        # imagens de capa
```

Para fazer backup ou levar para outro PC, copie essa pasta. Bibliotecas criadas na v1.0 abrem normalmente.

## Testes

```bash
npm test
```

Usa só o Node (`node --test`), sem instalar nada.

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

## Estrutura

```
radddio/
├── main.js        # processo principal (janela, diálogos, IPC)
├── lib.js         # biblioteca em disco: importação de álbuns, capas, library.json
├── tags.js        # leitor de tags de áudio (sem dependências)
├── preload.js     # ponte entre a interface e o sistema de arquivos
├── index.html
├── style.css
├── script.js      # interface, player, fila, playlists, arrastar e soltar
├── test/          # testes (npm test)
├── build/         # ícone
├── install.sh
├── uninstall.sh
└── package.json
```

## Histórico de versões

- **1.2.0**: interface nova com barra lateral, tela de início, painel "A seguir" e player flutuante.

**1.1.0**
- álbuns: uma pasta vira um álbum, com faixas na ordem das tags, capa da pasta ou embutida, artista e ano
- vista de álbum e de playlist, com durações, renomear, apagar e reordenar faixas, e **+ faixas**
- playlists, fila de reprodução (painel com `q`) e fila salva como playlist
- abas (álbuns, playlists, faixas, streams, recentes), ordenação (manual, a-z, novos, mais tocados) e busca dentro dos álbuns
- atalhos novos: `shift`+setas (±10 s), `0`-`9`, `m`, `g`, `q`, `backspace`; "anterior" volta ao início da faixa
- teclas de mídia com artista, álbum, capa e posição
- leitor de tags próprio (ID3, FLAC, Ogg/Opus, M4A), sem dependências
- testes automatizados (`npm test`)

**1.0.0**
- biblioteca de faixas e streams com capa, favoritos, busca, aleatório, repetir, velocidade e timer para dormir

## Licença

MIT
