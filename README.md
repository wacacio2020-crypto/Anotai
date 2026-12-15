# Anotaí

Notas, cadernos, etiquetas e tarefas, com sincronização na nuvem entre **web**, **Android (APK)** e **Windows**. Tudo hospedado e compilado no GitHub, sem Netlify.

- **Texto das notas:** Firebase (login + Firestore, plano gratuito, sem cartão).
- **Imagens e anexos:** a pasta "Anotaí" do seu Google Drive (usa o espaço do seu plano Google).
- **Offline:** funciona sem internet e sincroniza quando voltar.
- **Windows:** instalador `.exe` que cria o atalho na área de trabalho e abre o Anotaí em janela própria, sem barra de endereço.
- **Android:** aplicativo nativo, sem barra de endereço, com a barra de status na cor do app.

## Como colocar no ar

### 1. Repositório e site
1. Crie um repositório chamado **Anotai** no GitHub e envie todo o conteúdo desta pasta.
2. Em **Settings › Pages**, em *Source*, escolha **GitHub Actions**.
3. A cada envio para a branch `main`, o site é publicado em `https://SEU-USUARIO.github.io/Anotai/`.

### 2. Sincronização (Firebase)
1. Em <https://console.firebase.google.com>, crie um projeto (pode desligar o Google Analytics).
2. **Authentication › Método de login:** ative **Google** e **E-mail/senha**.
3. **Authentication › Configurações › Domínios autorizados:** adicione `SEU-USUARIO.github.io`.
4. **Firestore Database:** crie o banco e, em *Regras*, cole o conteúdo de `firestore.rules`.
5. **Configurações do projeto › Seus apps › Web (`</>`):** registre o app e copie a configuração para `www/firebase-config.js`.
6. Envie a alteração para o GitHub.

### 3. Anexos no Google Drive
1. No Google Cloud Console, no mesmo projeto do Firebase, ative a **Google Drive API**.
2. Em **Google Auth Platform › Acesso a dados**, inclua o escopo `.../auth/drive.file`.
3. Se o app ficar em modo *Teste*, adicione seu e-mail em **Usuários de teste**. O app só enxerga os arquivos que ele mesmo cria.

### 4. Gerar o APK e o instalador do Windows
1. No GitHub, crie uma versão: `git tag v1.0.0 && git push --tags`.
2. A aba **Actions** compila tudo. Em poucos minutos, **Releases** terá `Anotai.apk` e `Anotai-Setup.exe`.
3. Alternativa: **Actions › Gerar APK e instalador do Windows › Run workflow**; os arquivos saem em *Artifacts*.

### 5. Instalar
- **Windows:** execute `Anotai-Setup.exe`. Como o instalador não tem assinatura paga, o SmartScreen pode avisar: clique em *Mais informações › Executar assim mesmo*. O instalador procura o Edge ou o Chrome; se não achar nenhum, abre no navegador padrão.
- **Android:** baixe o `Anotai.apk` no celular e permita instalar de fontes desconhecidas. O APK usa uma chave fixa (`signing/debug.keystore`), então as próximas versões instalam por cima sem perder as notas.

## Limitação conhecida
O Google não permite o login "Entrar com Google" dentro do aplicativo Android. No APK, entre com **e-mail e senha** (as notas sincronizam normalmente). Os anexos no Drive pelo APK exigem o login nativo do Google, que é a próxima etapa do projeto. Na web e no Windows, tudo funciona.

## Bloqueio por PIN e biometria (próxima etapa)
O arquivo `www/lock.js` já é chamado antes de mostrar as notas. Para ativar o bloqueio, basta implementar `Lock.init()` nele, igual nas três versões: PIN guardado no aparelho e biometria pelo Windows Hello (web e Windows) ou pelo sensor do Android.

## Estrutura
```
www/                    o app (HTML, CSS e JavaScript, sem etapa de build)
  app.js                telas, editor e regras das notas
  sync.js, drive.js     Firebase e Google Drive
  db.js                 armazenamento local (IndexedDB)
  lock.js               gancho do bloqueio por PIN e biometria
windows/Anotai.iss      script do instalador do Windows
capacitor.config.json   configuração do app Android
.github/workflows/      publicação do site e compilação do APK e do instalador
```

## Atalhos
`Ctrl+Alt+N` nova nota · `Ctrl+Alt+F` buscar · `Ctrl+S` salvar agora
