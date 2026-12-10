# Karta

Baralhos de flashcards de idiomas gerados por IA. Você escolhe o idioma, o nível e o tema. A IA monta as cartas com tradução, uma frase de exemplo no nível certo, áudio e, se você quiser, uma foto escolhida para cada palavra. O app agenda as revisões por repetição espaçada.

**[Abrir o Karta →](https://karta-nine-beta.vercel.app)** · funciona no navegador, sem instalar nada · [diário de construção](docs/processo.md)

> **Status:** publicado. O Karta agora é as **cartas por conexão**, com **mandarim, japonês, inglês, francês e espanhol**. A v1 foi removida da plataforma e está preservada no [histórico](docs/v1.md) e na tag `v1-final`.

![Criando um baralho por tema](docs/screenshots/v2-tema.gif)

## Origem
O Karta começou como uma nova interface para o [Agente_Flashcards_Mandarim](https://github.com/SanchesPinto/Agente_Flashcards_Mandarim), pipeline em Python de **Gabriel Pinto** (OpenAI, Pexels, edge-tts e genanki). O escopo vem desse projeto: cartas com pinyin e frase de exemplo, áudio separado para palavra e frase, exportação para o Anki e, numa branch de junho/2026, suporte a inglês e francês com configuração por idioma.

O código original do Gabriel está preservado em [`v1-python/`](v1-python), com o histórico completo dos commits dele neste repositório. O Karta reescreveu a implementação do zero como app web, sem reaproveitar código: trocou os provedores pelo Gemini, chegou a 5 idiomas e acrescentou modo estudo com repetição espaçada, modelos reserva, custo medido por transação e uma escolha de imagem avaliada às cegas. A comparação completa está no [diário](docs/processo.md#origem-o-projeto-do-gabriel).

## Autoria
| Quem | O quê |
|---|---|
| **Rebeca** | Produto, design das telas, implementação (com IA), testes e documentação |
| **Gabriel Pinto** | Pipeline original em Python ([`v1-python/`](v1-python)), que deu origem ao projeto; coautor da [arquitetura modular](docs/arquitetura/) |
| **CauanGS** | [Modelagem de dados por facetas e pontes](docs/modelagem/), base do modelo de dados |

## Cartas por conexão
Cada palavra vira um conjunto de **facetas** (a escrita, o significado, uma frase, o áudio, uma foto), e cada carta treina **uma conexão** entre duas delas: ver a escrita e lembrar o significado, ouvir e reconhecer, completar a lacuna de uma frase, ver a foto e lembrar a palavra. São até 8 cartas por palavra, cada uma com o próprio agendamento.

```
Modo A: tema ─▶ Módulo 1 (IA escolhe as palavras) ─▶ você revisa ─┐
                                                                   ├─▶ Módulo 2 (IA gera as facetas) ─▶ Módulo 3 (código monta as cartas)
Modo B: suas palavras ─▶ porta de entrada ────────────────────────┘
```

- **A IA não decide sozinha:** no modo A, nenhuma carta é criada antes de você revisar, editar ou acrescentar palavras.
- **A IA é conferida por fontes externas e por código:** no mandarim, cada palavra é checada na lista oficial do HSK (o protótipo mostrou a IA trocando 西瓜 por caracteres parecidos que existem, mas estão errados); nos outros idiomas, a escrita, a leitura (quando existe) e o tamanho da frase são validados por código; a posição da lacuna é calculada pelo código, não pela IA.
- **O Módulo 3 não usa IA:** as cartas saem de um catálogo de 8 conexões, sem custo nem variação.
- **Repetição espaçada com FSRS** ([ts-fsrs](https://github.com/open-spaced-repetition/ts-fsrs)), o algoritmo que o Anki oferece desde 2023, com dados no IndexedDB do navegador.
- **Frase, áudio e imagem opcionais por baralho:** em Configurações a pessoa define o padrão dos baralhos novos (de 1 a 8 cartas por palavra) e, no Editar de cada baralho, liga e desliga cada um sem perder o histórico. Também em Configurações, escolhe de onde vem a voz: gravações do Gemini, voz do navegador ou as duas.
- **Cinco idiomas com regras próprias:** mandarim (pinyin com tom), japonês (hiragana + romaji), inglês, francês e espanhol (sem transcrição escrita: a pronúncia vem do áudio). A palavra vem limpa, sem artigo nem pronome antes (“pomme”, “manzana”).
- **Baralho de exemplo sem chave:** o demo “Comida” em mandarim mostra as cartas por conexão e já vem com os áudios.
- **Bancos compartilhados de palavras, áudios e imagens** (Postgres no Neon + Vercel Blob): o que foi gerado para alguém fica guardado e é reaproveitado por todos, sem nova chamada à IA. A voz era 80% do custo de um baralho antes do banco de áudios.
- **Modelos em cascata no Gemini:** a sugestão de palavras usa o 3.5 Flash (uma chamada por baralho, cabe no limite grátis) e desiste em 25 s para os Flash-Lite; facetas e análise usam só Flash-Lite. A rota já aceita outros provedores no formato da OpenAI (Groq, OpenRouter, OpenAI) com uma variável de ambiente, sem mudar os módulos ([`lib/v2/provedores.js`](lib/v2/provedores.js)).
- **Ocultar cartas:** na prévia, o ícone de olho tira uma carta do estudo sem apagar o histórico; ela continua visível, apagada, e volta com um clique.
- **Contas (Google ou e-mail) e baralhos no banco:** com login, baralhos e progresso ficam no Postgres e aparecem em qualquer aparelho; sem login, tudo continua funcionando no navegador.
- **Aba "Progresso"**: dias seguidos, cartas por dia, revisões previstas, domínio por baralho e pontos fracos, com uma **análise com IA** que lê só estatísticas agregadas e sugere o que praticar.
- **Exporta para o Anki** (`.apkg`): uma nota por palavra e um tipo de cartão por conexão, com as gravações dentro do pacote e a voz do sistema do Anki como plano B.
- **O baralho continua editável:** acrescentar palavras (digitando ou pedindo à IA), corrigir sem perder o histórico de estudo, gerar uma palavra de novo e excluir em massa.

O banco de palavras visto por dentro: "água" e "chá" foram geradas uma vez e reaproveitadas por outro baralho (`usos = 1`), sem nova chamada ao Gemini.

![Consulta SQL no banco de palavras](docs/screenshots/banco-palavras.png)

## Faceta de imagem: busca, embedding e juiz
Pegar a primeira foto de um banco de imagens funciona mal para muitas palavras, principalmente as abstratas (era a experiência da versão do Gabriel, que também usava a Pexels). Antes de construir, um protótipo mediu alternativas em 40 palavras, com as fotos rotuladas às cegas (sem saber qual método tinha escolhido cada uma):

| Como a foto é escolhida | Foto adequada |
|---|---|
| Primeira foto da busca na Pexels | 70% |
| Embedding (Gemini Embedding 2) escolhe sozinho | 78% |
| Juiz (Gemini Flash-Lite) olha as 5 fotos | 88% |
| Gemini Embedding 2 separa 3 + juiz decide | 90% |
| **EmbeddingGemma 2 separa 3 + juiz decide** | **95%** |

```
palavra ─▶ termo de busca em inglês (IA) ─▶ Pexels: 5 fotos ─▶ EmbeddingGemma 2 compara texto e foto
        ─▶ as 3 melhores vão ao juiz ─▶ uma foto, ou "nenhuma" (a palavra fica sem carta de imagem)
```

- **Cada componente avaliado pelo seu papel:** sozinho, o EmbeddingGemma 2 acerta menos que o Gemini Embedding; como filtro, a foto boa estava entre as 3 que ele separa em 37 de 37 casos, e o juiz chegou a 95%. A métrica certa era "a foto boa chega ao juiz?", não "ele acerta sozinho?".
- **Custo:** cerca de US$ 0,0017 por palavra, só na primeira vez. O EmbeddingGemma 2 é aberto e roda de graça; a escolha fica num banco compartilhado e não depende do idioma, então "maçã" em mandarim e em francês usam a mesma foto.
- **Assíncrono, com fila:** o modelo não cabe numa função da Vercel. O site põe as palavras numa fila no Postgres e acorda um worker no GitHub Actions ([`worker/imagens.py`](worker/imagens.py)); a página do baralho atualiza sozinha quando as fotos chegam.
- **Crédito sempre visível:** cada foto mostra o fotógrafo e a Pexels.

Detalhes, números e o que deu errado no caminho no [diário](docs/processo.md).

A arquitetura foi desenhada com Gabriel Pinto ([`docs/arquitetura`](docs/arquitetura/)), sobre a modelagem de dados de CauanGS ([`docs/modelagem`](docs/modelagem/)). As decisões e o que deu errado no caminho estão no [diário](docs/processo.md).

## Histórico: v1
A v1 (uma carta por palavra, com três tipos de cartão e baralhos no `localStorage`) saiu da plataforma. O código continua na tag `v1-final` e a descrição completa, com telas e decisões, está em [`docs/v1.md`](docs/v1.md).

## Por que existe
Montar um baralho bom de vocabulário dá trabalho: escolher as palavras do nível, conferir a pronúncia e achar uma frase de exemplo que não use palavras mais difíceis que a própria carta. O Karta faz essa parte em segundos e deixa a pessoa só estudar.

## O que este projeto mostra
| Habilidade | Onde ver |
|---|---|
| Engenharia de prompt | [`lib/v2/modulo1.js`](lib/v2/modulo1.js) e [`lib/v2/modulo2.js`](lib/v2/modulo2.js): instrução por idioma, schema de saída e revisão humana |
| Saída estruturada e validação | Schema JSON imposto ao modelo + validação em [`lib/v2/facetas.js`](lib/v2/facetas.js) |
| Orquestração de modelos com resiliência | [`app/api/v2/palavras/route.js`](app/api/v2/palavras/route.js) e [`app/api/v2/enriquecer/route.js`](app/api/v2/enriquecer/route.js): novas tentativas, modelos reserva, tempo limite |
| API sem backend próprio | Rotas `/api` que viram funções serverless; cada visitante usa a própria chave, então a cota do projeto não é exposta |
| Diagnóstico de problemas reais | [`scripts/diagnostico.mjs`](scripts/diagnostico.mjs), os 6 problemas do [primeiro teste](docs/processo.md#dia-2-1411-as-telas-e-o-primeiro-teste-real) e o [chiado causado por um certificado C2PA](docs/processo.md#dia-2-à-tarde-1411-áudio) |
| Do design ao produto | [Mockups](docs/design) e o [protótipo das cartas por conexão](docs/arquitetura/cartas-por-conexao.html) |
| Testes automáticos | [`scripts/testar-apkg.mjs`](scripts/testar-apkg.mjs) (formato do Anki e apoio de leitura por idioma), [`scripts/testar-v2.mjs`](scripts/testar-v2.mjs) (porta de entrada, idiomas, módulos, cartas, fila, edição, banco) e [`scripts/testar-srs.mjs`](scripts/testar-srs.mjs) (repetição espaçada) |
| Pipeline de IA em etapas, com uma pessoa no meio | [Módulo 1](lib/v2/modulo1.js) → revisão → [Módulo 2](lib/v2/modulo2.js) → [Módulo 3](lib/v2/pontes.js), cada um com uma responsabilidade |
| Validar a IA com fonte externa | [`lib/v2/dados/hsk.js`](lib/v2/dados/hsk.js), gerado da lista oficial do HSK por [`scripts/baixar-hsk.mjs`](scripts/baixar-hsk.mjs) |
| Banco de dados e custo de IA | [`lib/v2/bancoPalavras.js`](lib/v2/bancoPalavras.js) e [`bancoPalavrasPostgres.js`](lib/v2/bancoPalavrasPostgres.js): palavras já geradas vêm do Postgres em vez de uma nova chamada ao Gemini |
| Arquitetura que permite trocar o armazenamento | [`lib/v2/adaptadores.js`](lib/v2/adaptadores.js): navegador e servidor com as mesmas operações; os mesmos testes do repositório rodam nos dois |
| Segurança de dados por usuário | [`lib/v2/dadosServidor.js`](lib/v2/dadosServidor.js): usuário vindo da sessão, filtro em toda consulta, sem sobrescrever dado alheio, sem injeção de SQL (com testes) |
| Análise de dados com IA | [`lib/v2/progresso.js`](lib/v2/progresso.js) calcula as métricas; [`lib/v2/analise.js`](lib/v2/analise.js) manda ao Gemini só números agregados e recebe um diagnóstico com formato obrigatório |
| Avaliação de modelos antes de construir | [`scripts/prototipo-imagens.mjs`](scripts/prototipo-imagens.mjs), [`scripts/juiz-imagens.mjs`](scripts/juiz-imagens.mjs) e [`scripts/embeddinggemma_imagens.py`](scripts/embeddinggemma_imagens.py): rotulagem às cegas, comparação de 5 estratégias e da métrica certa para cada papel |
| Processamento assíncrono | Fila no Postgres + worker no GitHub Actions ([`worker/imagens.py`](worker/imagens.py), [`.github/workflows/imagens.yml`](.github/workflows/imagens.yml)), acordado pelo site via API do GitHub |
| Trocar de provedor sem reescrever | [`lib/v2/openai.js`](lib/v2/openai.js) dá às APIs no formato da OpenAI (Groq, OpenRouter, OpenAI) a mesma interface do Gemini; ligar um provedor é só pôr a chave, os módulos não mudam |
| Saber quanto custa | [`lib/v2/custos.js`](lib/v2/custos.js) transforma os tokens de cada chamada em US$ e R$; o painel mostra o custo por transação (baralho, palavra, áudio, imagem, análise) e a economia dos bancos compartilhados. Um baralho completo sai por cerca de R$ 0,07 (medido com o Gemini). Método e medições em [`docs/custos.md`](docs/custos.md) |
| Protótipo antes de construir | [`scripts/prototipo-modulo2.mjs`](scripts/prototipo-modulo2.mjs) mediu qualidade, custo e tempo de dois modelos antes da escolha |

## Como funciona

```
Navegador                       Servidor (função serverless)                    Gemini
─────────                       ────────────────────────────                    ──────────────────────────────
Tema/palavras ── POST ──▶  /api/v2/palavras (Módulo 1)
                            └─ a IA escolhe as palavras ──────────────────────▶ modelo
Você revisa a lista
Palavras ────── POST ──▶  /api/v2/enriquecer (Módulo 2)
                            └─ a IA gera as facetas ─────────────────────────▶ modelo
Código monta as cartas (Módulo 3) ◀── JSON ──
Salva no navegador ou na conta
Imagem ligada ── POST ──▶  /api/v2/imagens: já escolhida? devolve. Senão, fila ─▶ worker (GitHub Actions)
    │
    ▼
Estudo: o FSRS decide quando cada carta volta
```

## Decisões principais

| Decisão | Por quê |
|---|---|
| Gemini, com o modelo certo para cada etapa | Escolher as palavras do tema pede um modelo mais forte (com só Flash-Lite as sugestões fugiam do tema); as facetas, que fazem muitas chamadas, ficam no Flash-Lite, que tem limite grátis maior. Groq, OpenRouter e OpenAI foram testados como alternativa e ficaram como opção desligada |
| Worker no GitHub Actions | O EmbeddingGemma 2 não cabe numa função da Vercel e os Spaces do Hugging Face deixaram de ser grátis; o Actions roda sob demanda, sem custo |
| Modelos em variáveis de ambiente | Modelos são aposentados e ficam sobrecarregados. Trocar não exige mexer no código |
| Erro 503 e falha de rede: nova tentativa. Erro 401 e 429: para | Só repete o que esperar resolve |
| FSRS | Com até 7 cartas por palavra, o agendamento precisa ser preciso; o FSRS é o algoritmo que o Anki oferece desde 2023 e tem biblioteca mantida |
| Um perfil por idioma | [`lib/v2/idiomas.js`](lib/v2/idiomas.js) reúne nome, níveis, escrita, leitura, voz e limites de frase; prompt, telas e Anki leem do mesmo lugar |
| Leitura escrita só onde ajuda | Mandarim usa pinyin e japonês usa hiragana + romaji; nos idiomas latinos a pronúncia vem do áudio |
| Neon Postgres | Banco gratuito que não pausa por inatividade (o Supabase gratuito pausa depois de uma semana), conectado pela Vercel |
| IndexedDB | O Karta guarda facetas, cartas e gravações de áudio; o `localStorage` não comporta isso |

## Usando sem instalar
No site publicado, abra o **baralho de exemplo** direto na biblioteca. Para criar os seus baralhos, cole a sua chave gratuita do Gemini em **Configurações**: ela fica só no seu navegador. Detalhes da decisão no [diário](docs/processo.md#preparando-para-publicar-de-quem-é-a-chave).

## Como rodar

Pré-requisitos: Node.js 20 ou mais novo e uma chave do Gemini ([aistudio.google.com/apikey](https://aistudio.google.com/apikey)). Opcional: chave de Groq, OpenRouter ou OpenAI (ver `.env.example`), que entra antes do Gemini.

```bash
npm install
cp .env.example .env.local      # coloque sua chave em GEMINI_API_KEY (opcional: DATABASE_URL e as variáveis NEON_AUTH_* do Neon, para o banco e o login)
npm run diagnostico             # confere a chave e mede quais modelos estão respondendo
npm run testar:apkg             # testa a exportação para o Anki (5 idiomas)
npm run testar:v2               # testa a v2 (porta de entrada, módulos, cartas, fila, edição, banco)
npm run testar:srs              # testa a repetição espaçada (FSRS)
npm run testar:progresso        # testa as métricas da aba Progresso e a análise com IA
npm run testar:imagens          # testa a faceta de imagem (avaliação, fila, cartas)
npm run testar:openai           # testa o cliente OpenRouter/Groq/OpenAI e a ordem dos provedores
npm run dev
```

Abra http://localhost:3000.

## Estrutura

```
app/
  page.jsx                     Baralhos
  novo/page.jsx                Novo baralho
  baralho/[id]/page.jsx        Baralho e prévia das cartas
  estudar/[id]/page.jsx        Modo estudo
  configuracoes/page.jsx       Chave do Gemini, modo de áudio e facetas dos baralhos novos
  entrar/page.jsx              Login e criação de conta
  api/v2/palavras/route.js     Módulo 1 (palavras a partir de um tema)
  api/v2/enriquecer/route.js   Módulo 2 (facetas)
  api/v2/dados/route.js        Baralhos e progresso de quem tem conta
  api/v2/imagens/route.js      Imagens: devolve as já escolhidas e põe o resto na fila
  api/voz/route.js             Função serverless que gera o áudio
components/v2/                 Carta, aviso de conta
lib/
  anki.js                      Partes comuns do .apkg (SQLite, ZIP, modelo, IDs)
  idiomas.js                   Regras por idioma herdadas da v1
  wav.js                       PCM para WAV e remoção do certificado C2PA
  v2/                          Porta de entrada, módulos, idiomas, catálogo de pontes, FSRS e banco
public/demo-v2/                Baralho de exemplo (JSON + áudios)
scripts/
  diagnostico.mjs              Teste de chave e de modelos de texto
  diagnostico-voz.mjs          Teste dos modelos de voz
  testar-apkg.mjs              Teste automático da exportação
  testar-v2.mjs                Testes da v2
  testar-srs.mjs               Testes do FSRS
  copiar-sqljs.mjs             Copia o SQLite para public/ no npm install
worker/                        Worker da faceta de imagem (Python: Pexels, EmbeddingGemma 2, juiz)
.github/workflows/imagens.yml  Roda o worker sob demanda e de hora em hora
v1-python/                     Projeto original do Gabriel Pinto (Python), preservado
docs/
  processo.md                  Diário de construção
  v1.md                        Histórico da versão anterior
  design/                      Mockups originais
  screenshots/                 Prints do app
```

## Próximos passos
- Validar a escolha de imagem com uma segunda lista de palavras (95% contra 90% são 2 palavras em 40)
- Levar a carta de imagem para a exportação do Anki

## Como foi feito
Construído com IA de ponta a ponta, a partir do projeto de Gabriel Pinto (veja [Origem](#origem)): mockups gerados com uma ferramenta de design com IA; código escrito com o Claude como agente, a partir das minhas decisões de produto e dos meus testes; Gemini como motor do produto. Detalhes no [diário](docs/processo.md).
