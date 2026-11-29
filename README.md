# SBG Cloud Lab

Laboratório educacional de Amazon S3 para a oficina **Do Zero à Nuvem**. Os alunos criam buckets, enviam arquivos, escrevem políticas de acesso e publicam um site estático usando o AWS Emulator em execução local. O laboratório dispensa uma conta AWS.

![Tela de buckets do SBG Cloud Lab](tests/e2e/workshop.spec.ts-snapshots/buckets-light-1366x768-win32.png)

## O que dá para praticar

- Criar, esvaziar e excluir buckets de uso geral.
- Enviar arquivos e pastas, navegar por prefixos, baixar objetos e copiar URIs `s3://`.
- Configurar bloqueio de acesso público e escrever uma política de bucket com guia de campos, referências da AWS e formatação de JSON.
- Publicar um site estático com documento inicial e página de erro personalizada.

O console abre em inglês. Em **Settings**, você pode selecionar português do Brasil e alternar entre os temas claro, escuro e do sistema.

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
2. Abra **Properties → Static website hosting → Edit**. Selecione **Enable**, informe `index.html` em **Index document** e, se tiver enviado o arquivo de erro, informe `error.html` em **Error document**. Salve.
3. Em **Permissions → Block Public Access settings for this bucket → Edit**, desmarque **Block all public access**, clique em **Save changes** e digite `confirm`. Nesse ponto, o endpoint ainda deve retornar `403 AccessDenied`.
4. Em **Bucket policy → Edit**, escreva uma política que conceda `s3:GetObject` aos visitantes. Expanda **Guide to writing your policy** para consultar os campos e o ARN dos objetos do bucket. Use **Format JSON** ou **Shift + Alt + F** para organizar o texto antes de salvar.
5. Volte para **Properties** e abra **Bucket website endpoint**. A raiz deve abrir o `index.html`. Acesse um caminho inexistente para testar a resposta `404` e a página de erro, caso tenha configurado uma.

A opção **Copy S3 URI** copia o identificador de um objeto para uso em ferramentas que entendem `s3://`. Para visitar o site no navegador, use o endpoint de **Properties**.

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
