# SBG Cloud Lab

Laboratório educacional de Amazon S3 para a oficina **Do Zero à Nuvem**. Os alunos criam buckets, enviam arquivos, escrevem políticas de acesso e publicam um site estático usando o AWS Emulator em execução local. O laboratório dispensa uma conta AWS.

![Tela de buckets do SBG Cloud Lab](tests/e2e/workshop.spec.ts-snapshots/buckets-dark-1366x768-win32.png)

## O que dá para praticar

- Criar, esvaziar e excluir buckets de uso geral.
- Enviar arquivos e pastas, navegar por prefixos, baixar objetos e copiar URIs `s3://`.
- Configurar bloqueio de acesso público e escrever uma política de bucket com guia de campos, referências da AWS e formatação de JSON.
- Publicar um site estático com documento inicial e página de erro personalizada.

No primeiro acesso, o console abre em inglês e usa o tema escuro da oficina do AWS Student Builder Group do CESUPA. Em **Settings**, você pode selecionar português do Brasil e alternar entre os temas claro, escuro e do sistema.

## Paleta de cores

O azul-marinho da VM é a base do console. O lilás identifica as ações principais e a marca do AWS Student Builder Group do CESUPA.

| Uso | Variável CSS | Tema escuro | Tema claro |
| --- | --- | --- | --- |
| Fundo da página | `--bg` | `#131A38` | `#EEF0FA` |
| Superfície de cartões e painéis | `--card` | `#1C274B` | `#FFFFFF` |
| Texto principal | `--tx` | `#F2F2FF` | `#131A38` |
| Texto secundário | `--mut` | `#BAC5E2` | `#53617E` |
| Bordas e divisórias | `--bd` | `#44557E` | `#BDC6DF` |
| Links e indicador de foco | `--lnk` | `#A9CAFF` | `#4845A3` |
| Fundo ao passar o ponteiro | `--hov` | `#242F58` | `#F3F3FF` |
| Fundo de seleção | `--sel` | `#303762` | `#E6E8FF` |
| Sucesso (destaque / fundo) | `--ok` / `--okb` | `#5FD16A` / `#0F2D14` | `#037F0C` / `#F2FCF3` |
| Erro (destaque / fundo) | `--er` / `--erb` | `#FF7A7A` / `#2D1111` | `#D91515` / `#FFF7F7` |

As cores de marca são compartilhadas pelos dois temas.

- **Navegação e rodapé** usam fundo `#10172E`. A linha inferior da navegação usa `#7764C6`.
- **Botão principal** usa fundo `#C7B5FF` e texto `#191432`. Ao passar o ponteiro, o fundo muda para `#DED2FF` e a borda para `#9A87DC`.
- **Faixa da comunidade** usa um gradiente de 112° que começa em `#17244D`, passa por `#223E89` aos 65% e termina em `#493774`. O símbolo do grupo usa um gradiente de `#E9B9FF` a `#FFF5FF`.

Os valores estão nas [variáveis de tema](frontend/src/styles/template.css), nos [estilos da marca](frontend/src/styles/console.css) e no [símbolo do grupo](frontend/public/builder-group.svg).

## Como rodar

Você precisa de Docker com Compose e acesso à internet para baixar as dependências na primeira compilação. No Windows, inicie o Docker Desktop. Na raiz do projeto, rode:

```sh
docker compose up -d --build
docker compose ps
```

Abra o [console local](http://127.0.0.1:8080/) e espere o status **Emulator connected**.

| Serviço | Endereço local |
| --- | --- |
| Console e API do laboratório | `http://127.0.0.1:8080` |
| Site estático de um bucket | `http://<bucket>.localhost:8081/` |
| API S3 do emulador | `https://127.0.0.1:9297` |

As três portas ficam restritas à máquina onde os contêineres rodam. **Os buckets e objetos ficam em memória e são descartados quando o emulador para.** Mantenha uma cópia dos arquivos da oficina fora do bucket.

## Exercício de hospedagem estática

1. Em **General purpose buckets**, crie um bucket. Abra **Objects → Upload** e envie o [`index.html` de exemplo](index.html) para a raiz do bucket. Para testar a página de erro personalizada, envie também o [`error.html` de exemplo](error.html).
   Para um projeto compilado, abra **Upload** na raiz do bucket e escolha a pasta `dist` inteira em **Add folder**, ou arraste-a para a área de envio. Você também pode usar **Add files** para enviar `index.html` e **Add folder** para selecionar `assets`. Antes de enviar, confira se a fila mostra `index.html` e as chaves `assets/…`, incluindo os arquivos JavaScript, CSS e WebAssembly (`.wasm`) produzidos pelo build.
2. Abra **Properties → Static website hosting → Edit**. Selecione **Enable**, informe `index.html` em **Index document** e, se tiver enviado o arquivo de erro, informe `error.html` em **Error document**. Salve.
3. Em **Permissions → Block Public Access settings for this bucket → Edit**, desmarque **Block all public access**, clique em **Save changes** e digite `confirm`. Nesse ponto, o endpoint ainda deve retornar `403 AccessDenied`.
4. Em **Bucket policy → Edit**, escreva uma política que conceda `s3:GetObject` aos visitantes. Consulte o [exemplo abaixo](#exemplo-de-bucket-policy) e o **Guide to writing your policy** para ver os campos e o ARN dos objetos do bucket. Use **Format JSON** ou **Shift + Alt + F** para organizar o texto antes de salvar.
5. Volte para **Properties** e abra **Bucket website endpoint**. A raiz deve abrir o `index.html`. Acesse um caminho inexistente para testar a resposta `404` e a página de erro, caso tenha configurado uma.

A opção **Copy S3 URI** copia o identificador de um objeto para uso em ferramentas que entendem `s3://`. Para visitar o site no navegador, use o endpoint de **Properties**.

### Exemplo de bucket policy

No laboratório, substitua `meu-bucket` pelo nome do bucket que hospeda o site. Cole a política em **Permissions → Bucket policy → Edit** e clique em **Save changes**.

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "AllowPublicRead",
      "Effect": "Allow",
      "Principal": "*",
      "Action": "s3:GetObject",
      "Resource": "arn:aws:s3:::meu-bucket/*"
    }
  ]
}
```

O `Sid` é um identificador opcional da declaração. A combinação de `Principal: "*"` com `s3:GetObject` concede leitura pública a todos os objetos desse bucket, incluindo o HTML, o CSS e o JavaScript.

## Enviar imagens pelo site do aluno

O [exemplo de site](exemplos/site-aluno/public/index.html) envia a imagem ao [backend local](exemplos/site-aluno/servidor.mjs), que chama `PutObject` no AWS Emulator. Cada envio cria um objeto em `imagens/` com nome único. O bucket pode permanecer privado. As credenciais e o certificado ficam no backend.

1. Na VM, inicie o emulador com Docker Compose e crie um bucket de uso geral no console. Anote o nome.
2. Com Node.js 24 ou superior, na raiz deste repositório, execute `npm ci` e `npm run build` uma vez. Para uma VM offline, prepare as dependências e a compilação antes da aula. Use o mesmo usuário que tem acesso aos arquivos locais do emulador. Se configurou `SBG_EMULATOR_HOME` no Compose, aponte `SBG_EMULATOR_FILES` para a subpasta `9297` desse diretório.
3. Execute `npm run site:aluno -- meu-bucket`, substituindo `meu-bucket` pelo nome do bucket criado. Abra [o formulário local](http://127.0.0.1:3000), escolha uma imagem e clique em **Enviar imagem**.
4. No [console S3](http://127.0.0.1:8080), abra o bucket, atualize a aba **Objetos** e entre em `imagens/`. O formulário mostra a URI exata do objeto gravado.

**Para integrar seu próprio site**, use o trecho abaixo no evento de envio do formulário. A variável `arquivo` é o `File` escolhido pelo usuário. A API aceita PNG, JPEG e WebP de até 10 MiB.

```js
async function enviarImagem(arquivo) {
  const resposta = await fetch("/api/imagens", {
    method: "POST",
    headers: { "Content-Type": arquivo.type },
    body: arquivo,
  });
  const dados = await resposta.json();
  if (!resposta.ok) throw new Error(dados.message);
  return dados.uri;
}
```

Compile o site do aluno e execute `npm run site:aluno -- meu-bucket "../meu-site/dist"` na raiz deste repositório. Informe a pasta de publicação que contém o `index.html`. Nesse exercício, abra o site em `http://127.0.0.1:3000` para que a página e a rota de upload compartilhem a mesma origem. O endpoint de hospedagem estática do bucket continua servindo o exercício de leitura da seção anterior.

## Preparar uma oficina offline

Em uma máquina com internet, compile e exporte as imagens:

```sh
docker compose build
docker save -o sbg-cloud-lab-images.tar aws-emulator sbg-cloud-lab:0.1.0
```

Copie o arquivo de imagens, o [`compose.yaml`](compose.yaml) e os arquivos da oficina para a VM. Na VM Linux, execute:

```sh
mkdir -p "$HOME/.aws/emulator"
docker load -i sbg-cloud-lab-images.tar
docker compose up -d --no-build
```

O Compose usa o diretório `.aws/emulator` do usuário para os arquivos locais de conexão. Os contêineres rodam com UID 1000 na VM. Garanta que esse usuário possa gravar no diretório. Para usar outro caminho, defina `SBG_EMULATOR_HOME` com o diretório pai dos arquivos da instância, sem o sufixo `9297`.

## Desenvolvimento

O frontend usa React, TypeScript, Vite e i18next. O backend usa Fastify e o AWS SDK para JavaScript e aponta para o emulador local. O site do bucket é servido por um proxy de leitura em uma origem separada do console.

Para desenvolver o console fora do Docker, use **Node.js 24 ou superior** e mantenha o emulador em execução:

```sh
docker compose up -d --build aws-emulator
npm ci
npm run build
npm test
npm start
```

Se o console do Docker já estiver rodando, pare apenas o serviço `sbg-cloud-lab` para liberar as portas do processo local.

Para rodar a suíte Playwright, use uma instância descartável do laboratório. A suíte cria, esvazia e exclui buckets de teste. Aponte `SBG_EMULATOR_ENDPOINT` e `SBG_EMULATOR_FILES` para a instância isolada e configure `SBG_CONSOLE_PORT` e `SBG_WEBSITE_PORT` ao iniciá-la. Exemplo no PowerShell para uma instância com o console na porta 18080 e o Edge instalado:

```powershell
$env:SBG_E2E_BASE_URL = 'http://127.0.0.1:18080'
$env:SBG_E2E_CHANNEL = 'msedge'
npm run test:e2e
```

As capturas geradas vão para `test-results/`. Use `SBG_VISUAL_BASELINES=1` no Edge do Windows para comparar com as [capturas de referência](tests/e2e/workshop.spec.ts-snapshots).

## Referências

Este é um projeto educacional do SBG. O comportamento observado no emulador é voltado à oficina. Para trabalhar com uma conta AWS, consulte a documentação do serviço.

- [Hospedar um site estático no Amazon S3](https://docs.aws.amazon.com/AmazonS3/latest/userguide/HostingWebsiteOnS3Setup.html)
- [Exemplos de políticas de bucket](https://docs.aws.amazon.com/AmazonS3/latest/userguide/example-bucket-policies.html)
- [Referências visuais do projeto](docs/visual-references.md)
