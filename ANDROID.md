# radddio no Android

Ouça no celular a biblioteca que está no seu PC, ou baixe álbuns e playlists para ouvir offline. O celular só ouve: adicionar e editar continua no PC.

```
celular  ⇄  Tailscale (rede privada)  ⇄  radddio no PC
```

## O que você precisa

- O radddio instalado no PC (veja o [README](README.md))
- Android 7 ou mais novo
- Uma conta no [Tailscale](https://tailscale.com)

## 1. Tailscale no PC

```bash
# Arch / CachyOS
sudo pacman -S tailscale
sudo systemctl enable --now tailscaled
sudo tailscale up
```

Em outras distros, siga [tailscale.com/download](https://tailscale.com/download).

O `tailscale up` mostra um link: abra e entre na sua conta.

## 2. Publicar o radddio

Abra o radddio e rode, uma única vez:

```bash
sudo tailscale serve --bg 4747
```

Se aparecer um link pedindo para ativar o **Serve** ou o **HTTPS**, abra, ative e rode o comando de novo.

Anote o endereço mostrado, algo como `nome-do-pc.sua-rede.ts.net`. Para ver de novo:

```bash
tailscale serve status
```

## 3. Tailscale no celular

Instale o app **Tailscale** pela Play Store, entre com a **mesma conta** do PC e deixe ligado.

## 4. Gerar o APK

No Ubuntu ou Debian, dentro da pasta do projeto:

```bash
sudo apt install default-jdk aapt apksigner zipalign dalvik-exchange android-sdk-platform-23
sh android/build.sh
```

O arquivo sai em `android/radddio.apk`. Em outras distros os pacotes têm outros nomes; se você já tem um `radddio.apk` pronto, pule este passo.

## 5. Instalar no celular

1. Envie o `radddio.apk` para o celular (cabo USB, por exemplo).
2. Abra o arquivo e permita a instalação. O Play Protect pode avisar, porque o app não vem da loja.
3. Abra o radddio e permita as notificações.
4. Digite o endereço do passo 2 e toque em **conectar**.

## Ouvir offline

1. Com o PC ligado, abra um álbum ou playlist.
2. Toque em **⭳ baixar** e deixe o app aberto até aparecer **✓ baixado**.
3. O que foi baixado fica na aba **baixados** e toca sem o PC e sem internet.

Para remover do celular, toque em **✓ baixado**. Desinstalar o app ou limpar os dados dele apaga os downloads. Rádios ao vivo precisam de internet.

## No dia a dia

Para ouvir sem baixar, o PC precisa estar ligado, sem suspender, e com o radddio aberto.

## Problemas comuns

| sintoma | o que fazer |
| --- | --- |
| `502 Bad Gateway` | o radddio não está respondendo. Feche por completo, abra de novo e teste no PC com `curl -I http://127.0.0.1:4747/` |
| o app não conecta | confira se o Tailscale está ligado no celular e no PC, na mesma conta |
| rádio não toca | endereços `http://` (sem o "s") podem ser bloqueados |
| o APK novo não instala | foi assinado com outra chave. Desinstale o antigo (os downloads serão apagados) |

## Segurança

O servidor escuta só em `127.0.0.1` (porta 4747), e o `tailscale serve` o mostra apenas aos aparelhos da sua rede Tailscale. **Não use `tailscale funnel`**, que deixaria sua biblioteca pública.

Para usar outra porta, defina `RADDDIO_PORT`. `RADDDIO_PORT=0` desliga o acesso pelo celular.

## Chave de assinatura

A primeira compilação cria `android/radddio.keystore`, que fica fora do git. Guarde uma cópia: versões novas do APK precisam da mesma chave para atualizar o app.
