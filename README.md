# Anotaí

Notas, cadernos, etiquetas e tarefas, com sincronização na nuvem entre **web**, **Android (APK)** e **Windows**. Tudo hospedado e compilado no GitHub, sem Netlify.

- **Texto das notas:** Firebase (login + Firestore, plano gratuito, sem cartão).
- **Imagens, anexos e áudios:** a pasta "Anotaí" do seu Google Drive (usa o espaço do seu plano Google).
- **Offline:** funciona sem internet e sincroniza quando voltar.
- **Windows:** instalador `.exe` que cria o atalho na área de trabalho e abre o Anotaí em janela própria, sem barra de endereço.
- **Android:** aplicativo nativo, sem barra de endereço, com a barra de status na cor do app.

## O que o app faz

| Área | Recursos |
| --- | --- |
| Notas | cadernos coloridos, etiquetas, fixar, lixeira, busca sem acento, backup `.json` |
| Editor | negrito, itálico, títulos, listas, tarefas, **cor do texto e marca-texto**, alinhamento, **tabelas**, **blocos de código**, citações, links |
| Organização | **modelos** (reunião, compras, diário, semana, estudo, receita, projeto), **lembretes**, **histórico de versões** |
| Anexos | arquivos, imagens, **escanear documento com a câmera**, **gravar áudio** (tudo no seu Drive) |
| Exportar | **PDF**, **Markdown**, texto simples e copiar |
| Segurança | **PIN e biometria**, bloqueio automático, regras do Firebase só para o seu e-mail |

## Como colocar no ar

### 1. Repositório e site
1. Crie um repositório chamado **Anotai** no GitHub e envie todo o conteúdo desta pasta.
2. Em **Settings › Pages**, em *Source*, escolha **GitHub Actions**.
3. A cada envio para a branch `main`, o site é publicado em `https://SEU-USUARIO.github.io/Anotai/`.

### 2. Sincronização (Firebase)
1. Em <https://console.firebase.google.com>, crie um projeto (pode desligar o Google Analytics).
2. **Authentication › Método de login:** ative **Google** e **E-mail/senha**.
3. **Authentication › Configurações › Domínios autorizados:** adicione `SEU-USUARIO.github.io`.
4. **Firestore Database:** crie o banco e, em *Regras*, cole o conteúdo de `firestore.rules`. Troque o e-mail dentro dele pelo seu.
5. **Configurações do projeto › Seus apps › Web (`</>`):** registre o app e copie a configuração para `www/firebase-config.js`.

### 3. Anexos no Google Drive
1. No Google Cloud Console, no mesmo projeto do Firebase, ative a **Google Drive API**.
2. Em **Google Auth Platform › Acesso a dados**, inclua o escopo `.../auth/drive.file`.
3. Em **Público-alvo**, deixe **Em produção**. O app só enxerga os arquivos que ele mesmo cria.

### 4. Gerar o APK e o instalador do Windows
1. **Chave do APK (uma vez só):** em **Settings › Secrets and variables › Actions › New repository secret**, crie `ANDROID_KEYSTORE_BASE64` e cole o conteúdo do arquivo de chave. Sem ela o APK ainda compila, mas cada versão fica com uma assinatura diferente e não atualiza por cima da anterior.
2. Crie uma versão: **Releases › Draft a new release**, etiqueta `v1.0.0`, **Publish release**.
3. A aba **Actions** compila tudo. Em poucos minutos, a release recebe `Anotai.apk` e `Anotai-Setup.exe`.

### 5. Instalar
- **Windows:** execute `Anotai-Setup.exe`. Como o instalador não tem assinatura paga, o SmartScreen pode avisar: clique em *Mais informações › Executar assim mesmo*.
- **Android:** baixe o `Anotai.apk` no celular e permita instalar de fontes desconhecidas. Quando sair uma versão nova, o app avisa.

## Segurança
- **Nuvem:** cada pessoa só lê o próprio espaço (`users/{uid}`), e as regras em `firestore.rules` ainda exigem o seu e-mail Google verificado.
- **PIN e biometria:** em **Conta › Segurança**. O PIN nunca é guardado, só um hash com sal. A biometria usa o Windows Hello ou o sensor do aparelho. Depois de 5 erros, o app faz esperar.
- **Chave do APK:** fica só nos segredos do GitHub, nunca no repositório.
- O bloqueio protege a tela do aplicativo. Ele não criptografa os dados guardados no aparelho nem na nuvem.

## Limitações conhecidas
- O Google não permite o login "Entrar com Google" dentro do aplicativo Android. No APK, a conta precisa ser de e-mail e senha, o que não combina com a trava por e-mail das regras. Por isso o login nativo do Google no Android é a próxima etapa.
- Os lembretes avisam enquanto o Anotaí está aberto. Avisos com o app fechado dependem do Android nativo.
- O histórico de versões fica só no aparelho onde você editou.

## Estrutura
```
www/                    o app (HTML, CSS e JavaScript, sem etapa de build)
  app.js                telas, editor e regras das notas
  features.js           cores, tabelas, lembretes, exportar, modelos, histórico, câmera e áudio
  sync.js, drive.js     Firebase e Google Drive
  lock.js               bloqueio por PIN e biometria
  db.js                 armazenamento local (IndexedDB)
windows/Anotai.iss      script do instalador do Windows
capacitor.config.json   configuração do app Android
.github/workflows/      publicação do site e compilação do APK e do instalador
```

## Atalhos
`Ctrl+Alt+N` nova nota · `Ctrl+Alt+F` buscar · `Ctrl+S` salvar agora


## Melhorias (Caderno Verde + NotaViva)

- Entrada sempre bloqueada com PIN/biometria (não dá para desativar, só trocar);
  o mesmo PIN vale em todos os aparelhos — na nuvem fica só a prova segura
  (`users/{uid}/meta/security`). Google só dentro do app, para sincronizar;
  "Esqueci o PIN" prova a identidade na conta Google do dono.
- Cartão da conta com foto, nome, e-mail, estado e botão **☁ Sincronizar**.
- 50 temas harmoniosos, lateral agrupada com **🧰 Mais ferramentas**, conta e
  Bloquear fixos no pé, barra do editor enxuta com **Inserir ▾ / Mais ▾ / ⋯ Nota**.
- Favoritas, Arquivadas, Prazos, Notas com tarefas, Nota de Hoje herdando tarefas,
  busca com `"frase"`, `-termo` e `#etiqueta`, ordenar e arrastar para reordenar,
  paleta de comandos (Ctrl+K), Kanban, estatísticas, importar backup/.txt/.md,
  modelos próprios, localizar e substituir, compartilhar, ouvir/ditar, Modo Foco
  e ligações `[[Título]]`.

## Melhorias desta rodada (cache `anotai-v9`)

- **Nota protegida** em **⋯ Nota › Proteger nota**: pede PIN/biometria para abrir,
  fica mascarada na lista e fora da busca e da ponte entre cadernos. É trava extra
  de tela, não criptografia — o backup continua sendo arquivo comum, sem senha.
- **Backup automático no Google Drive** quando o Drive está conectado (no máximo
  uma vez por dia, mantendo as 5 cópias mais recentes) e botão manual em
  **Conta › Backup**. Importar backup mostra o resumo antes e não duplica `.txt/.md`.
- **Prévia de anexo dentro do app**: PDF, imagem, vídeo, áudio e texto abrem sem
  baixar; imagem da nota amplia ao tocar.
- Correções: Ctrl+K filtrado abria a ação errada; duplicar perdia caderno/campos/
  anexos; lembrete com o app bloqueado mostrava título e texto; menus ficavam
  abertos depois do toque; paleta de cores podia cortar embaixo.
- Barra do editor em uma linha no celular, busca na lista do celular, tamanho da
  letra em **Conta › Preferências**, esvaziar lixeira, limpar notas vazias,
  desfazer/refazer e Título 3 no menu **Mais**, paleta de emojis de verdade,
  diálogos próprios no lugar das janelinhas do navegador, cores de aviso/erro/
  código seguindo o tema, lista desenhando 200 notas por vez e atalhos/
  compartilhar para o app instalado.
- Sincronização mais honesta: status mostra envio pendente, **Sincronizar agora**
  manda só o que mudou, edição ao mesmo tempo em dois aparelhos vira cópia
  `#conflito` e o PIN da conta não é sobrescrito por cópia velha.
