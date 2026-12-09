# Fotos de Neto

Portfólio de fotografia: grade em colunas, foto ampliada com os metadados da câmera (EXIF), álbuns e página "Sobre".
Você organiza tudo num **painel que roda no seu computador** e publica o resultado **de graça no Firebase Hosting** (Google Cloud).

```
Seu PC                                        Internet
┌──────────────────────────────┐   Publicar   ┌──────────────────────────┐
│ npm start                     │ ───────────▶ │ Firebase Hosting (grátis)│
│  /admin  painel (enviar,      │              │ https://SEU-ID.web.app   │
│          organizar, editar)   │              │ só arquivos estáticos:   │
│  /       prévia do site       │              │ HTML, CSS, JS e fotos    │
└──────────────────────────────┘              └──────────────────────────┘
```

O site publicado é só arquivo estático: não tem servidor, banco de dados nem senha para alguém invadir.

## Rodar no seu computador

Precisa do [Node.js](https://nodejs.org) 20 ou mais novo.

```powershell
npm install
```

```powershell
npm start
```

Abra **http://localhost:3000/admin** (painel) e **http://localhost:3000** (prévia do site).

## Usar o painel

- **Enviar fotos:** arraste os arquivos para a página ou clique na área tracejada. Elas vão para o álbum que estiver aberto na barra lateral.
- **Álbuns:** crie na barra lateral. Passe o mouse num álbum para subir, descer, renomear ou excluir (excluir o álbum não apaga as fotos).
- **Mover para um álbum:** arraste a foto até o álbum na barra lateral, ou escolha o álbum no editor.
- **Ordem:** arraste as fotos na grade. A ordem do painel é a ordem do site. "Ordenar por data" organiza a lista aberta da mais recente para a mais antiga.
- **Editar:** clique numa foto para dar título e descrição. Salva sozinho.
- **Ocultar:** a foto some do site e nem é enviada na publicação, mas continua no painel.
- **Configurações:** nome do site, subtítulo, texto do "Sobre", e-mail, Instagram, Spotify e o ID do projeto Firebase.
- **Spotify:** no Spotify, abra o álbum, playlist ou música, vá em ··· → Compartilhar e copie o link (ou o código de "Incorporar") e cole em Configurações. O player aparece no fim das páginas do site. Deixe o campo vazio para tirar.

Formatos aceitos: JPEG, PNG, WebP, TIFF e AVIF, até 80 MB por arquivo. **HEIC do iPhone não é suportado.** Exporte como JPEG, ou no iPhone use Ajustes → Câmera → Formatos → "Mais Compatível".

## Metadados e privacidade

Na hora do envio, o painel lê o EXIF (câmera, lente, distância focal, abertura, velocidade, ISO, compensação, modo, medição, balanço de branco, flash, data, resolução e software) e gera duas versões WebP: miniatura (800 px) e ampliada (2048 px).

- As imagens publicadas são re-codificadas **sem nenhum EXIF dentro**. O que aparece no site vem só do que o painel guardou.
- A **localização GPS** fica privada por padrão. Só aparece no site se você marcar "Mostrar a localização" naquela foto.
- O original fica guardado em `content/originals/`, que nunca é publicado.

## Publicar de graça no Firebase Hosting (Google Cloud)

Só na primeira vez:

1. Entre em [console.firebase.google.com](https://console.firebase.google.com) com sua conta Google e clique em **Criar projeto** (pode desligar o Google Analytics). O plano inicial é o **Spark**, gratuito e **sem cartão de crédito**.
2. Copie o **ID do projeto** (em ⚙ Configurações do projeto). Ele é algo como `fotos-de-neto-a1b2c`.
3. No painel, abra **Configurações** e cole o ID.
4. Num terminal, na pasta do projeto, faça login no Firebase (abre o navegador):

   ```powershell
   npm run login
   ```

Depois disso, para publicar é só clicar em **Publicar** no painel. Também dá para publicar pelo terminal:

```powershell
npm run deploy
```

O site fica em `https://SEU-ID.web.app` (e também em `https://SEU-ID.firebaseapp.com`).

### Quanto custa

Nada, dentro da cota gratuita do plano Spark do Firebase Hosting:

- **10 GB** de armazenamento
- cerca de **10 GB de transferência por mês**

Como o plano Spark não tem cartão cadastrado, **não existe cobrança surpresa**: se um dia passar do limite, o site para de servir até o mês seguinte (ou até você decidir mudar de plano). As fotos são otimizadas para isso. Uma visita à página inicial com 30 fotos transfere uns 3 MB, o que dá alguns milhares de visitas por mês. Confira os limites atuais em [firebase.google.com/pricing](https://firebase.google.com/pricing).

Quer um domínio próprio (ex.: `fotosdeneto.com.br`)? O Firebase Hosting conecta de graça, com HTTPS. Você só paga o registro do domínio.

## Estrutura

```
server.js           painel local (Express), só em 127.0.0.1
lib/store.js        banco em JSON e geração do site/data.json
lib/photos.js       leitura do EXIF (exifr) e redimensionamento (sharp)
lib/deploy.js       publicação via firebase-tools
admin/              interface do painel
site/               O SITE PUBLICADO (é esta pasta que vai para o Firebase)
  index.html, style.css, app.js, exif.js
  data.json         gerado automaticamente: só dados públicos
  photos/thumb/     miniaturas
  photos/large/     versões ampliadas
content/            PRIVADO, nunca publicado
  db.json           tudo, inclusive GPS e nomes originais
  originals/        arquivos originais enviados
firebase.json       configuração do Firebase Hosting (cache das fotos etc.)
```

## Backup

Guarde uma cópia das pastas `content/` e `site/photos/`. Com elas você recupera tudo.
`content/` está no `.gitignore` de propósito: ela tem o GPS das fotos. Se usar GitHub, não deixe essa pasta num repositório público.
