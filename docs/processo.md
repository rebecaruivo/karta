# Diário de construção

Como o Karta saiu de quatro telas estáticas para um app com IA funcionando. Cada problema que apareceu no caminho está registrado, com a causa e a solução.

## Como trabalhei com IA
- **Claude (agente de código)** escreveu o código a partir das minhas decisões de produto, explicando cada arquivo.
- **Eu** defini o escopo, escolhi entre as alternativas, rodei e testei cada etapa e julguei a qualidade das cartas geradas.
- **Gemini** é o motor do produto: gera as cartas.
- **Uma ferramenta de design com IA** gerou os mockups das telas antes do código.

---

## Origem: o projeto do Gabriel
O ponto de partida foi o [Agente_Flashcards_Mandarim](https://github.com/SanchesPinto/Agente_Flashcards_Mandarim), de **Gabriel Pinto** (fev–mar/2026): um pipeline em Python que recebe uma lista de palavras e gera um baralho do Anki.

| Projeto do Gabriel | O que o Karta herdou | O que o Karta fez diferente |
|---|---|---|
| GPT-4o-mini com saída estruturada (Pydantic) | Os 7 campos da carta: palavra, pinyin, tradução, classe, frase, pinyin da frase, tradução da frase | Gemini com schema JSON; regras de pronúncia por idioma; validação depois do modelo |
| Imagens do Pexels | O espaço para imagem na tela "Gerando" | Imagem ficou para depois |
| Voz com edge-tts (vozes neurais da Microsoft, acessadas por biblioteca da comunidade) | Áudio separado para a palavra e para a frase | Gemini TTS pela API oficial, modelos reserva e voz do navegador como último recurso |
| `.apkg` com genanki e 5 tipos de carta (leitura, audição, imagem, tradução reversa, contexto) | A exportação para o Anki e **a ideia de vários tipos de cartão por palavra** | Escrito do zero em JavaScript (sql.js + JSZip), no navegador, com 3 tipos: leitura, audição e produção |
| Trava de 10 palavras e 20 caracteres por lote (controle de custo) | — | Limites tratados também na resposta: cota, sobrecarga e tempo limite |
| Script de terminal. Na branch principal, só mandarim; numa [branch de junho/2026](https://github.com/SanchesPinto/Agente_Flashcards_Mandarim/tree/feature/english-and-french-support), inglês e francês, com um arquivo de configuração por idioma (voz, nome do baralho, templates) | A mesma abordagem de configuração por idioma, que o Karta também adotou em `src/lib/idiomas.js` | App web com 5 idiomas, biblioteca, modo estudo e repetição espaçada |

O código dele continua neste repositório, em [`legado/`](../legado), com o histórico de commits original. **Nenhuma linha de código foi reaproveitada:** o projeto do Gabriel é Python e o Karta é JavaScript, escrito do zero. Os mockups do Karta foram desenhados a partir do pipeline dele, por isso o escopo é o mesmo.

---

## Dia 0: os mockups
Eu tinha quatro telas desenhadas a partir do pipeline do Gabriel (Biblioteca, Gerando, Baralho, Estudo) e nenhuma lógica: os dados estavam escritos à mão no HTML. Antes de publicar, avaliei o material contra o que eu queria mostrar e concluí que mockup não prova que eu sei construir produto com IA. Decidi construir o app de verdade, usando os mockups como especificação visual ([docs/design](design)).

## Dia 1 (08/11): escopo e arquitetura
| Pergunta | Decisão | Por quê |
|---|---|---|
| Qual IA? | Gemini | Camada gratuita, texto e voz no mesmo provedor |
| Qual escopo? | Texto, estudo, áudio e exportação para o Anki. Imagem fica para depois | Áudio ajuda mais no estudo de idioma do que imagem, e é menos um ponto de falha |
| Precisa de backend? | Não: uma rota `/api` do Next.js | Vira função serverless; guarda a chave da API fora do navegador |
| Banco de dados? | Não: `localStorage` | MVP sem login. Limite aceito: os dados ficam num navegador |

**A engenharia de prompt** ([lib/prompt.js](https://github.com/rebecaruivo/karta/blob/v1-final/lib/prompt.js)) foi pensada em três camadas:
1. **Instrução de sistema** com regras de qualidade. A mais importante: a frase de exemplo não pode usar palavras mais difíceis que o nível pedido. Sem essa regra, o modelo escreve frases bonitas que o aluno não consegue ler.
2. **Regras por idioma** vindas de um arquivo de configuração (pinyin com marca de tom, hiragana com romaji, fonética IPA). Telas e prompt leem do mesmo arquivo, então nunca ficam fora de sincronia.
3. **Saída estruturada:** um schema JSON obriga o formato da resposta. E como o schema garante o formato, mas não a qualidade, [lib/validar.js](https://github.com/rebecaruivo/karta/blob/v1-final/lib/validar.js) descarta cartas repetidas ou incompletas.

## Dia 2 (14/11): as telas e o primeiro teste real
As quatro telas do mockup viraram componentes. Entrou a repetição espaçada ([lib/repeticao.js](https://github.com/rebecaruivo/karta/blob/v1-final/lib/repeticao.js)): errou, a carta volta na mesma sessão; acertou com segurança, o intervalo cresce 2,5×. Com 7 dias de intervalo, a carta conta como dominada. A lógica foi testada isoladamente antes de ir para a tela.

No primeiro teste com a API, nada funcionou. Seis problemas, em sequência:

| # | Sintoma | Causa | O que mudou no projeto |
|---|---|---|---|
| 1 | `npm install` falhou | Rodei na pasta errada | Nada. Erro meu, resolvido em segundos |
| 2 | Chave começava com `AQ.`, não `AIza` | O Google mudou o formato das chaves | Nada: o formato novo funciona. Confirmei antes de culpar a chave |
| 3 | "O Gemini não respondeu como esperado" | Minha mensagem de erro genérica escondia a causa | Erros classificados por tipo (chave, modelo, limite, sobrecarga) e detalhe técnico visível na tela |
| 4 | Erro 404 | `gemini-2.5-flash` foi aposentado para contas novas, mesmo aparecendo na lista de modelos | Script `npm run diagnostico`. Como o nome do modelo estava em configuração, a troca foi uma linha |
| 5 | Erro 503 com o modelo novo | Sobrecarga no Google | Novas tentativas com espera crescente (1 s, 2 s) e uma lista de modelos reserva |
| 6 | Todos os modelos novos sobrecarregados, mais `fetch failed` | Pico de demanda e instabilidade de rede no WSL | O diagnóstico passou a medir os modelos em paralelo e sugerir a configuração. Um modelo levou 267 s, então entrou um limite de 30 s por chamada |

**Resultado:** baralho de mandarim HSK 2 gerado com pinyin correto e frases no nível, e o modo estudo funcionando.

**O que aprendi:** num produto que depende de um modelo de terceiros, o modelo é uma peça que muda sem aviso. Ele é aposentado, fica sobrecarregado, demora. Por isso o app precisa de nome de modelo em configuração, erro explicado, plano B e um jeito rápido de diagnosticar.

## Dia 2, à tarde (14/11): áudio
**Antes de construir, medir.** Escrevi `npm run diagnostico:voz`, que testa cada modelo de voz disponível para a chave pelos dois caminhos da API e salva um `.wav` de amostra. Resultado: três modelos gratuitos funcionam pelo `generateContent`; o `2.5-pro-tts` exige plano pago; o endpoint novo (`Interactions`) exige uma versão mais nova do SDK.

**Arquitetura do áudio:**
| Decisão | Por quê |
|---|---|
| Rota `/api/voz` com modelo principal e reservas | Mesma resiliência da geração de texto. Quando a cota de um modelo acaba, passa para o próximo (cada modelo tem a sua cota) |
| PCM convertido para WAV no servidor | O Gemini devolve som "cru"; o navegador só toca com o cabeçalho de 44 bytes do WAV |
| Áudios no IndexedDB, não no localStorage | WAV ocupa ~48 KB por segundo; um baralho de 10 cartas já passa de 1,5 MB e o localStorage aguenta ~5 MB no total |
| Uma carta por vez, salvando cada áudio | Respeita o limite por minuto da camada gratuita; se o limite chegar, nada se perde |
| Voz do navegador como último recurso | A carta nunca fica muda |

**O chiado no final.** No teste, todo áudio terminava com um ruído. Medi as amostras: os modelos `2.5` e `3.1` terminavam em silêncio, mas os da família `3.8` tinham ~160 ms de chiado forte depois da fala. Lendo os bytes finais, encontrei texto no meio do som: "Google LLC", "C2PA OCSP Responder" e uma assinatura digital. Era um **certificado de procedência C2PA** (Content Credentials), que o Google anexa para provar que o áudio foi gerado por IA. Como o áudio vem cru, sem envelope de arquivo, o certificado fica colado nas amostras e é tocado como se fosse som.

A correção ([`src/features/audio/wav.js`](../src/features/audio/wav.js)) procura a marca `C2PA` seguida da caixa JUMBF (`jumb`) e corta o áudio ali: 7.664 bytes removidos nos modelos 3.8, nenhum nos outros. Para os áudios já salvos com chiado, os áudios ganharam um número de versão: quando o processo de geração muda, o app trata os antigos como desatualizados e oferece gerar de novo.

**O que aprendi:** "o modelo devolveu áudio" não quer dizer que tudo o que veio é áudio. Conferir os bytes de verdade mostrou um dado que nenhuma documentação tinha mencionado.

---

## Dia 2, à noite (14/11): exportação para o Anki
**Do zero, a partir do formato.** Um `.apkg` é um ZIP com um banco SQLite (`collection.anki2`), um mapa de mídia e os arquivos de áudio numerados. Antes de escrever, abri um `.apkg` real para estudar o formato: tabelas, modelo, baralho e configurações padrão do Anki. Estudar o arquivo gerado não é reaproveitar código.

| Decisão | Por quê |
|---|---|
| Gerar no navegador, com sql.js (SQLite em WebAssembly) e JSZip | Os áudios já estão no IndexedDB do navegador; mandar tudo ao servidor seria lento e desnecessário |
| sql.js carregado de `public/`, copiado no `postinstall` | O empacotador do Next.js não lida bem com o sql.js |
| Uma nota por palavra, com 3 cartões: leitura, audição, produção | A ideia de vários cartões por palavra veio do projeto do Gabriel (que usava 5). Escolhi 3: sem imagem no Karta, e cada tipo a mais multiplica as revisões diárias |
| Cartão de audição só existe se houver áudio | Regra do próprio Anki (`req`): sem o campo exigido, o cartão não é criado |
| IDs estáveis (hash do id do baralho) | Exportar de novo atualiza as cartas no Anki em vez de duplicar |
| [`lib/apkg.js`](https://github.com/rebecaruivo/karta/blob/v1-final/lib/apkg.js) sem dependência do navegador | Permite um teste automático no Node |

**O teste real mudou a ordem do áudio.** Na primeira exportação de verdade, a cota gratuita de voz acabou depois de 5 áudios: 3 palavras e 2 frases, ou seja, só 3 cartões de audição em 10 palavras. Como esse cartão só precisa do áudio da palavra, mudei a geração para fazer primeiro a palavra de todas as cartas e só depois as frases. Com a mesma cota de 5 áudios, a simulação dá 5 cartões de audição. O app continua parando no limite sem perder nada, e a próxima rodada segue de onde parou.

**Verificação em duas camadas.** `npm run testar:apkg` monta um baralho de exemplo (uma carta sem áudio, outra com `<`, `>` e `&`), gera o arquivo, abre de volta e faz 10 verificações. Depois, abri o resultado com outra ferramenta (Python) e comparei com um `.apkg` de referência: mesmas tabelas, mesmos tipos de valor, mesmas chaves no modelo e no baralho, nenhum cartão órfão, todo `[sound:]` presente na mídia.

---

## Preparando para publicar: de quem é a chave?
Num site público, a chave do Gemini no servidor seria usada por qualquer visitante. Com a camada gratuita não há risco de cobrança, mas a cota poderia acabar justamente quando um recrutador abrisse o app. Avaliei três opções: deixar aberto, exigir um código de acesso, ou cada visitante usar a própria chave. Escolhi a terceira, com um baralho de exemplo:

| Peça | Como funciona |
|---|---|
| Baralho de exemplo em `public/demo` | Abre na hora, sem chave e sem cota. Os IDs das cartas ganham o prefixo `demo-` ao importar, para não misturar com baralhos reais |
| Chave do visitante ([`src/lib/ia/chave.js`](../src/lib/ia/chave.js)) | Fica só no navegador dele e vai no cabeçalho `x-gemini-key` de cada pedido |
| Escolha da chave no servidor ([`src/lib/ia/chaveServidor.js`](../src/lib/ia/chaveServidor.js)) | Usa a do visitante; se não houver, a do `.env.local` (só existe no meu computador). No Vercel nenhuma chave é configurada |
| Tela de Configurações | Explica como criar a chave e como ela é usada; permite remover a qualquer momento |

**Um segundo certificado C2PA.** Ao conferir o `.apkg` do exemplo, encontrei de novo um certificado C2PA nos áudios, agora assinado pela Anthropic ("Anthropic Claude Content Signing"): os arquivos de `public/demo` passaram pelo ambiente do Claude, que assina o que gera. A diferença para o caso do Gemini é que aqui o certificado está num bloco próprio do formato WAV, depois do fim do áudio indicado no cabeçalho. Os tocadores pulam esse bloco, então não há chiado. É o jeito padrão de embutir procedência num WAV, e ele documenta que o arquivo passou por uma IA.

---

## Publicado (14/11) e os primeiros erros de uso real
O Karta foi publicado no Vercel. No primeiro teste com um baralho de japonês, apareceram dois problemas:

**1. "Água" em japonês falada em mandarim.** A primeira suspeita foi reaproveitamento de áudio entre baralhos, por ser o mesmo caractere (水). Conferi o código e descartei: cada áudio é salvo com o ID único da carta. A causa real era a entrada da voz: o app mandava só "水", sem idioma. O kanji é igual em chinês e japonês, e o modelo chutou mandarim. Palavras com hiragana não sofriam com isso, porque hiragana só existe em japonês.

| Correção | Por quê |
|---|---|
| A rota de voz informa o idioma (`languageCode`) e tenta sem ele se o modelo recusar | Diz ao modelo qual língua falar |
| No japonês, palavra sem kana vai para a voz pela leitura em hiragana ([`lib/textoVoz.js`](https://github.com/rebecaruivo/karta/blob/v1-final/lib/textoVoz.js)) | Garante a língua certa mesmo se o campo de idioma for ignorado |
| Cada áudio guarda o texto que o gerou | Só os áudios cujo texto mudou são refeitos: no teste, apenas 水 em japonês. Nada de gastar a cota gerando tudo de novo |

**2. Verso das cartas inconsistente.** O verso mostrava a palavra pequena no canto e a pronúncia grande no centro; no japonês, o kanji ia para o canto e o hiragana para o centro. Agora todos os idiomas seguem o mesmo padrão da frente: a palavra grande no centro, a pronúncia logo abaixo. Em palavras escritas só em kana, a leitura não repete a palavra (mostra só o romaji).

**Ajustes de interface pedidos depois do uso:**
- **Verso por tipo de escrita.** Mandarim e japonês mostram a palavra e a leitura. Inglês, francês e espanhol mostram só o que acrescenta: a palavra já está na frente e o áudio dá a pronúncia. A regra fica em `escritaPropria`, no arquivo de idiomas.
- **Carta que vira nos dois sentidos** (clique ou espaço), com giro 3D. As duas faces ficam sempre montadas, uma de costas para a outra. Três cuidados: a carta seguinte entra já de frente (senão o giro de volta mostraria a resposta dela por um instante); o áudio só toca ao virar para o verso; quem ativa "reduzir movimento" no sistema vê a troca sem animação.
- **Menos "pílulas".** A classe gramatical virou texto pequeno e cinza abaixo da tradução, no app e nos cartões do Anki.

---

## v2 · Protótipo do Módulo 2 (15/11)
A v2 muda o cerne do Karta: a unidade central passa a ser a palavra com suas facetas, e as cartas são derivadas por pontes ([arquitetura](arquitetura/), [modelagem de dados de CauanGS](modelagem/)). Seguindo o próprio documento, o primeiro passo foi prototipar o **Módulo 2** (enriquecimento de facetas) para mandarim e medir qualidade e consumo antes de construir o resto.

**Decisões antes de começar** (a partir da análise do documento):
- Dados no navegador, sem usuários: a modelagem do Cauan não define tabela de usuários nem `user_id`, então serve para uso sem login.
- A lacuna é calculada pelo código: a IA devolve o trecho exato da palavra na frase e o código acha a posição, no formato [início, fim). Funciona com verbo conjugado (japonês 飲みます, francês *mange*), caso que quebraria a regra original de "a palavra aparece na frase".
- A versão lenta do áudio é tocada mais devagar no navegador, sem gerar um segundo arquivo (a cota de voz é curta).
- 10 palavras por chamada, por causa do limite de pedidos por minuto.

Antes de chamar a IA, 24 testes automáticos ([`tests/testar-v2.mjs`](../tests/testar-v2.mjs)) cobrem a porta de entrada, a lacuna em três idiomas, a validação do perfil mandarim e o formato das facetas.

**Três rodadas com a mesma lista**, que tem casos difíceis de propósito (palavras ambíguas, verbo genérico, "saudade"). Relatórios em [`prototipos/`](../prototipos/).

| | v1 · lite | v2 · lite | v2 · 3.5-flash |
|---|---|---|---|
| Escrita, pinyin e tons corretos | 10/10 | 10/10 | 10/10 |
| Lacunas válidas | 10/10 | 10/10 | 10/10 |
| Ambiguidades avisadas ("banco", "pegar") | 0 | 2 | 2 (e 1 falsa) |
| "saudade" | 想念 (HSK 4), sem aviso | 想念, sem aviso | 想, como em 我想你了 (nível básico) |
| Tempo | 3 s | 3,4 s | 12,3 s |
| Tokens (saída + raciocínio) | 1.158 | 1.415 | 3.554 |

**O que cada rodada ensinou:**
- **v1 → v2.** O campo de aviso era opcional e o modelo nunca o preenchia. Virou três campos obrigatórios (`ambiguous`, `other_senses`, `level_fit`): com saída estruturada, o modelo é obrigado a decidir. A maiúscula do pinyin da frase passou a ser feita pelo código, porque é regra fixa.
- **Lite × 3.5.** No essencial, os dois acertam tudo. O 3.5 julga melhor (escolhe palavras do nível, frases mais naturais), mas leva 3,6× mais tempo por causa do raciocínio. Decisão: o lite fica como padrão, e a verificação de nível deve vir da lista oficial do HSK, que é um dado, não da opinião do modelo.
- **v2 → v3.** O 3.5 marcou "manga (fruta)" como ambígua mesmo com a dica de sentido. Regra nova no prompt: com dica, a ambiguidade já está resolvida.

---

## v2 · Módulo 3 e a regra das cartas irmãs (15/11)
O **Módulo 3** ([`src/features/criacao/modulo3-pontes.js`](../src/features/criacao/modulo3-pontes.js)) transforma facetas em cartas. O catálogo de 7 pontes da seção 6.1 virou dados: cada ponte guarda os tipos de faceta da frente e do verso (como na modelagem do CauanGS) e um `layout` com o que a carta exibe. Uma ponte só vira carta se as facetas que ela mostra estiverem prontas; o áudio é a exceção, porque, pendente, a carta usa a voz do navegador. Quando uma carta não é criada, o motivo fica registrado (ex.: "frase sem lacuna válida").

**O problema das irmãs.** Sete cartas da mesma palavra no mesmo dia entregam a resposta umas das outras: depois de ver 水 → "água", a carta "áudio → 水" vira trivial. A fila do dia ([`src/features/estudo/sessao.js`](../src/features/estudo/sessao.js)) aplica a regra do Anki: **no máximo uma carta por palavra por dia**; as irmãs ficam para os dias seguintes. Isso não contradiz o documento ("todas as pontes valem ao mesmo tempo"): as 7 cartas existem desde o início, só a apresentação é espaçada. Proposta de ordem, da mais fácil para a mais difícil: reconhecer a palavra escrita, depois o áudio, depois a frase e, por último, produzir a frase.

**Com o resultado real do protótipo:** 10 palavras → 70 cartas, nenhuma deixou de ser criada; no primeiro dia, 10 cartas (uma por palavra, começando por Palavra → Significado) e 60 irmãs para os próximos dias.

Testes: 37 no total (`npm run testar:v2`). Um deles falhou na primeira execução, e o erro era do teste: ele esperava 3 pontes de áudio, mas o catálogo tem 4. O teste passou a contar pelo próprio catálogo, em vez de um número escrito à mão.

---

## v2 · Armazenamento (15/11)
As tabelas da modelagem do CauanGS (`concepts`, `facets`, `bridge_templates`, `user_cards`), mais `decks` (documento de arquitetura) e `arquivos` (os áudios), agora ficam no **IndexedDB** do navegador, num banco separado da v1 (`karta-v2`). Não há tabela de usuários: cada navegador é de uma pessoa.

**Repositório separado do armazenamento.** As operações ([`src/features/baralhos/repositorio.js`](../src/features/baralhos/repositorio.js)) falam com um adaptador ([`src/lib/dados/adaptadores.js`](../src/lib/dados/adaptadores.js)) que oferece sempre as mesmas cinco operações. Há dois: o IndexedDB, para o navegador, e um em memória, para os testes, já que o IndexedDB não existe no Node. Os mesmos testes rodam nos dois; para o do navegador, usa-se um simulador de IndexedDB instalado como dependência de desenvolvimento.

O repositório cobre o que o documento pede para a tela do baralho: adicionar palavras sem reprocessar as antigas, excluir palavra (com facetas, cartas e áudio), suspender carta, áudio sob demanda e editar faceta. A edição segue a seção 6.4 (reinicia as cartas que usam a faceta e deixa o áudio pendente se a escrita ou a frase mudou), com uma proposta nossa: `reiniciar: false` para correções pequenas, como um acento, que não deveriam apagar o histórico de estudo. A função `cartasAfetadas` permite à interface avisar quantas cartas serão reiniciadas antes de confirmar: no teste, editar a escrita afeta 5 das 7 cartas da palavra.

**Correção encontrada no caminho:** o Módulo 2 gerava IDs como `c1` e `f1`, que repetiriam entre baralhos. Com dados guardados, passaram a ser UUIDs.

---

## v2 · Repetição espaçada com FSRS (15/11)
A questão em aberto sobre o algoritmo (seção 10.2 do documento) foi decidida pelo **FSRS**, usando a biblioteca oficial **ts-fsrs**, mantida pelos autores do algoritmo. Implementar as fórmulas à mão seria arriscado; integrar uma biblioteca confiável e adaptá-la ao modelo é o trabalho que importa aqui. A modelagem do CauanGS já usava os nomes do FSRS (`stability`, `difficulty`, `due_at`), o que facilitou.

| FSRS | Modelo (`user_cards`) | Como ficou ([`src/features/estudo/srs.js`](../src/features/estudo/srs.js)) |
|---|---|---|
| 4 estados (com Relearning) | NEW, LEARNING, REVIEW | Relearning (errar uma carta que já sabia) vira LEARNING |
| Campos internos (`scheduled_days`, `learning_steps`) | Não existem | Guardados em `srs_extra` (proposta) |
| 4 notas (Again, Hard, Good, Easy) | 3 botões do Karta | Difícil = Again, Médio = Hard, Fácil = Good |

Com o algoritmo de verdade, as respostas "Fácil" seguidas espaçam a carta em **2 → 13 → 48 → 173 → 521 dias**. Os testes ([`tests/testar-srs.mjs`](../tests/testar-srs.mjs)) verificam comportamento, não números decorados: quanto melhor a resposta, mais tarde a carta volta; o intervalo cresce a cada acerto; errar uma carta madura a devolve no mesmo dia, conta um lapso e reduz a estabilidade.

Duas coisas apareceram no caminho:
- **A regra das irmãs escondia a própria carta errada.** Com o FSRS, a carta errada volta em minutos, mas a fila do dia a tratava como "palavra já estudada hoje". A regra passou a barrar só as irmãs; um teste novo cobre o caso.
- **A versão instalada era a 6**, mais nova que a esperada, e tinha removido um campo do cartão (`elapsed_days`). Conferir a interface instalada antes de confiar no código evitou guardar um campo vazio.

---

## v2 · Primeiras telas e uma decisão revista (15/11)
As cartas ganharam interface (`/v2`): criação por lista de palavras com prévia em chips antes de gastar IA, tela do baralho com os alertas da IA e uma prévia das cartas de cada palavra, e a sessão de estudo com FSRS. O componente da carta segue o protótipo; o tooltip abre com o mouse no computador, com toque no celular e com o teclado.

**Decisão revista depois de ver as cartas na tela:** a regra das irmãs (uma carta por palavra por dia) e o limite diário saíram. Todas as cartas ficam disponíveis desde a criação do baralho, e a fila de estudo vem **embaralhada**, sem limite. A troca tem um custo conhecido: às vezes duas cartas da mesma palavra caem perto e a segunda fica mais fácil. Se isso pesar no uso, a alternativa leve é impedir só que duas cartas da mesma palavra apareçam em sequência, sem desfazer o embaralhamento.

---

## v2 · Áudio opcional e modo de áudio (15/11)
Duas decisões separadas, porque respondem a perguntas diferentes:

**1. No baralho: "Incluir exercícios de áudio"** (a pessoa quer ou não treinar escuta). Desligado, cada palavra gera 3 cartas em vez de 7. O catálogo de pontes passou a distinguir áudio **essencial** (o áudio é a pergunta ou a resposta) de áudio **auxiliar** (o botão "Ouvir frase" no verso): sem áudio, as cartas com áudio auxiliar continuam existindo, só sem o botão. A opção fica em `decks.facetas_opcionais`, pensada para receber `IMAGE` no futuro.

**2. Em Configurações: de onde vem a voz** (vale para v1 e v2):

| Modo | Gerar gravações | Ao tocar |
|---|---|---|
| Cota e, se esgotar, navegador (padrão) | Sim | Gravação do Gemini; sem ela, voz do navegador |
| Só a cota | Sim | Só gravação; sem ela, a carta avisa que falta gerar |
| Só o navegador | Não (nunca gasta cota) | Sempre a voz do aparelho |

A v2 passou a gerar gravações reaproveitando a rota de voz da v1, já com a ordem aprendida no teste real: primeiro as palavras, depois as frases.

Regras definidas para quando a imagem entrar: a imagem não tem plano B como a voz do navegador (sem imagem, a carta de imagem não é criada); a faceta só é criada se a opção estiver ligada, porque buscar ou gerar imagem custa; palavras abstratas podem não ter carta de imagem.

---

## v2 · Módulo 1: baralho a partir de um tema (15/11)
O modo A do documento de arquitetura (seção 4): a pessoa digita um tema ("frutas", "no restaurante"), escolhe quantidade e nível, e o **Módulo 1** sugere as palavras. Nenhuma carta é criada antes de uma **tela de revisão**, onde dá para editar, remover, acrescentar ou pedir mais palavras à IA. Depois disso, o caminho é o mesmo do modo B (Módulos 2 e 3).

Decisões de encaixe entre os módulos:
- **O Módulo 1 já devolve a palavra em mandarim** (`lemma`) junto com a tradução (`gloss`). O Módulo 2 passou a **respeitar essa palavra** (prompt v4) em vez de traduzir de novo, e a checagem acusa se ele trocar. Sem isso, a palavra revisada poderia mudar no meio do caminho.
- **Editar uma palavra descarta o `lemma`**: o texto mudou, então o Módulo 2 traduz a versão nova. Palavras editadas ou acrescentadas ficam com origem `user`; as sugeridas, `ai`. Um mesmo baralho pode ter as duas.
- **Tema vago:** a resposta da IA tem campos obrigatórios dizendo se o tema serve (`theme_ok`) e, se não servir, uma sugestão (`refinement_hint`). É a mesma técnica de campos obrigatórios que melhorou o prompt v2 do Módulo 2: obrigar a IA a decidir explicitamente, em vez de torcer para ela avisar.
- **"Pedir mais"** manda as palavras que a lista já tem (`existing_words`), para a IA não repetir. O código também remove repetidas, já existentes e inválidas (o que não for caractere chinês), porque não dá para confiar só na instrução.
- **O `lemma` que volta do navegador não é confiável** (qualquer pessoa pode editar a requisição): a rota do Módulo 2 só aceita até 8 caracteres chineses; fora disso, descarta e traduz de novo.

Testes novos cobrem a porta de entrada do tema, a limpeza da lista, o pedido do "gerar mais", o Módulo 2 recebendo a palavra escolhida e a origem mista. Para medir a qualidade das sugestões com a IA de verdade, há o `npm run prototipo:modulo1`, com dois temas bons, um amplo demais ("coisas") e um sem sentido.

**O que o protótipo mostrou (e uma decisão minha que precisou de reforço):**
- **A IA escreveu caracteres errados que parecem certos:** 析璉 no lugar de 西瓜 (melancia), 节林 no lugar de 苹果 (maçã), 栒子 no lugar de 橙子 (laranja). Todos são caracteres chineses válidos, então a checagem de "é caractere chinês?" não pegou. E, como o Módulo 2 passou a respeitar a palavra do Módulo 1, o erro seguiria até a carta. **Correção:** cada palavra é conferida na lista oficial do HSK ([complete-hsk-vocabulary](https://github.com/drkameleon/complete-hsk-vocabulary), licença MIT, cerca de 11 mil palavras). Fora da lista, o mandarim é descartado e o Módulo 2 traduz de novo a partir do português. A mesma lista marca palavras acima do nível pedido (aviso na revisão, sem remover). Lição: **validar a IA com uma fonte externa**, não só pelo formato.
- **"Pedir mais" completou com palavras fora do tema** (水 água e 吃 comer em "frutas"), porque no HSK 1 há poucas frutas. **Correção** (prompt v2): se faltarem palavras do tema no nível, devolver menos.
- **Com a lista ligada, apareceu o limite dela:** palavras comuns e corretas como 橙子 (laranja), 草莓 (morango), 点菜 (pedir a comida) e 买单 (pagar a conta) não estão no HSK, que é uma lista de prova, não um dicionário. Por isso a regra é **"fora da lista → traduzir de novo", e não "fora da lista → remover"**: a palavra continua no baralho, e o Módulo 2, que roda de qualquer jeito, confirma o mandarim. A checagem não custa nenhuma chamada extra de IA. Já o nível (HSK 2.0, de 1 a 6) só gera um aviso na revisão.
- Os temas ruins foram recusados com boas sugestões, e "no restaurante" veio certo. Cada chamada levou de 1 a 2,5 segundos.

---

## v2 · Editar o baralho depois de criado e ajustes da interface (15/11)
Até aqui, um baralho criado não mudava mais. Agora o botão **Editar** dá três caminhos:
- **Acrescentar palavras:** digitando ou pedindo à IA sobre um tema (o Módulo 1 recebe as palavras que o baralho já tem, para não repetir), com a mesma revisão da criação antes de gerar as cartas.
- **Corrigir ou excluir em massa:** caixas de seleção à direita das palavras e uma barra com "Corrigir" e "Excluir".
- **Excluir baralho.**

Decisões:
- **Repetição barrada em duas etapas.** Antes da IA, pelo texto em português ("Água" e "água" são a mesma). Depois do Módulo 2, pelo mandarim: "copo" e "xícara" podem virar a mesma palavra, e entrariam cartas duplicadas.
- **Corrigir não apaga o estudo por padrão.** Editar o significado, o pinyin ou a tradução mostra quantas cartas usam aquilo e pergunta se o estudo delas deve recomeçar; a caixa vem desmarcada, porque um erro de digitação ("maã") não muda o que a pessoa aprendeu. É a proposta `reiniciar: false` que já estava no banco, agora com interface.
- **"Gerar de novo"** para erros maiores, com a palavra em português editável e um campo de sentido. A versão nova fica no mesmo lugar da lista. No primeiro teste, o campo de sentido foi lido como "trocar a palavra" (digitei "comidas" ali): a correção foi separar os dois campos, com nomes claros, e o aviso final dizer o que mudou.
- **O tema do "pedir à IA" é editável.** A primeira versão usava o nome do baralho como tema, e "Meu baralho" virou um pedido sem sentido. Agora o campo vem com o tema do baralho, se houver, e o tema que funcionar fica salvo.

**Estudo:**
- **Duas cartas da mesma palavra nunca aparecem em sequência** (a melhoria leve anotada quando o embaralhamento entrou). A primeira versão falhava no fim da fila, quando só sobram cartas de uma palavra; a correção devolve a carta para um ponto anterior. Um teste sorteia 500 filas e confere que nenhuma carta se perde. Um caso de teste que eu tinha escrito não tinha solução possível, e foi o teste que estava errado, não o código.
- **A barra de progresso andava só quando uma carta saía da sessão.** Como uma carta nova volta em 10 minutos (passo de fixação do FSRS), na primeira volta nada saía e a barra ficava parada. Agora ela conta as cartas vistas e mostra quantas faltam rever.

**Interface, a partir do uso:** criar baralho virou uma página própria; ações secundárias viraram links de texto (menos pills); os botões do estudo voltaram ao padrão da v1, sem o tempo de cada resposta e com os atalhos numa linha discreta; avisos de erro só com ⚠, sem a caixa pontilhada; campos menores nos painéis.

---

## v2 · Exportação para o Anki (15/11)
O baralho da v2 agora sai como `.apkg`, com os 7 tipos de carta. Conferido importando no Anki.

- **Uma nota por palavra, um tipo de cartão por ponte.** No Anki, uma nota guarda os dados e gera vários cartões, um por modelo. É o mesmo desenho das facetas e pontes: as facetas viram campos da nota, e cada ponte do catálogo vira um modelo de cartão, na ordem de apresentação (fácil → difícil). Cada carta do Karta vira um cartão; cartas suspensas ficam de fora, e baralho sem áudio sai com 3 cartões por palavra.
- **Reaproveitar sem duplicar.** A v1 já montava o pacote (banco SQLite do Anki, ZIP, mapa de mídia, IDs estáveis). Separei essas partes em funções comuns, e o teste da v1 confirmou que nada quebrou antes de escrever a v2 por cima.
- **O plano B do áudio também existe no Anki.** Gravação pronta vai dentro do pacote; sem gravação, o cartão usa a voz do sistema do próprio Anki (`{{tts zh_CN:...}}`), o equivalente à voz do navegador no Karta.
- **A lacuna e o destaque saem das posições calculadas pelo código**, como no app, e não de um pedido à IA.
- **O histórico de estudo não vai junto:** os cartões chegam novos. O Anki tem o próprio agendador, e converter o estado do FSRS seria outro projeto.

O teste (`npm run testar:apkg`) ganhou 9 verificações da v2 e gera `amostra-v2.apkg` para importar e conferir à mão.

---

## v2 · Módulo 1: um exemplo no prompt que virou regra, e um modelo mais forte (15/11)
Testando a tela nova, o tema "Comida" foi recusado como "amplo demais". **A causa estava no meu prompt:** para explicar o que era um tema amplo, o exemplo que eu tinha escrito era justamente *"comida" é amplo? sugira "frutas"*. O modelo tratou o exemplo como regra. Correção (prompt v3):
- temas amplos do dia a dia (comida, família, casa, viagem) são aceitos explicitamente; recusa só para tema sem sentido, que não é de vocabulário ("coisas") ou impróprio, com "na dúvida, aceite";
- a recusa devolve de 2 a 3 temas sugeridos em lista, e a tela mostra cada um como link que já gera as palavras;
- a primeira rodada trouxe sugestões como "comida: 苹果, 米饭", então o código também garante o formato: corta o que vem depois de ":" e descarta sugestões com caracteres chineses.

**Troca de modelo só no Módulo 1.** O protótipo mostrou que o `flash-lite` errava a escrita (戹果 no lugar de 苹果, 西璜 no lugar de 西瓜, "maã", "pêssago") e fugia do tema no "pedir mais" (água entre as frutas). Como o Módulo 1 pede poucas palavras curtas, passei só ele para o `gemini-3.5-flash`, com o lite de reserva; o Módulo 2, que é a chamada grande, continua no lite. Com a mesma bateria de temas:

| | flash-lite | 3.5-flash |
|---|---|---|
| Caracteres errados (pegos pela lista do HSK) | 4 em 8 palavras de "frutas" | nenhum |
| Erros no português | "maã", "pêssago" | nenhum |
| "Pedir mais" fora do tema | sim (水 água em frutas) | não |
| Tempo por chamada | ~1 s | 2 a 7 s |

Agora, o que aparece como "fora do HSK" são palavras corretas que só não estão na lista da prova (橙子 laranja, 牛肉 carne de boi). A regra de traduzir de novo continua valendo, por segurança. O modelo fica numa variável própria (`GEMINI_THEME_MODEL`).

**Tela de novo baralho:** formulário mais largo no computador; a coluna do mandarim se ajusta à palavra mais longa (电子邮件 não quebra mais); a pill "HSK 6+" virou um ⚠ com tooltip, e palavras fora da lista aparecem normalmente; ✕ no lugar de "remover".

---

## v2 · Ligar e desligar o áudio depois de criar o baralho (15/11)
A opção "Incluir exercícios de áudio" só existia na criação. Agora fica no menu **Editar** do baralho. A decisão foi **suspender, não apagar**:
- **Desligar** suspende as 4 cartas de áudio de cada palavra e guarda as gravações. O botão "Ouvir frase" some das outras cartas, que continuam com o histórico.
- **Ligar de novo** reativa as mesmas cartas, com o histórico de estudo de antes; palavras que entraram com o áudio desligado ganham as cartas de áudio nessa hora.
- As cartas suspensas pelo áudio levam uma marca (`suspensa_por`). Sem ela, religar o áudio reativaria também as cartas que a própria pessoa tinha suspendido de propósito. Um teste cobre esse caso.
- A contagem do baralho passou a mostrar só as cartas ativas, e a exportação para o Anki já deixava as suspensas de fora.

---

## v2 · Banco de palavras compartilhado (16/11)
O Karta passou a ter um banco de dados de verdade: um **Postgres no Neon**, conectado pela Vercel (plano gratuito). Cada palavra gerada pelo Módulo 2 vira uma linha na tabela `palavras_geradas`, campo a campo (mandarim, pinyin, significado, frase, nível no HSK, versão do prompt, quantas vezes foi usada). Na próxima vez que **qualquer pessoa** pedir a mesma palavra no mesmo nível, ela vem do banco, sem chamar o Gemini e sem gastar a cota da chave.

```sql
select entrada, lemma, significado, frase, usos from palavras_geradas order by usos desc;
```

Decisões:
- **A primeira ideia foi um "cache" (Redis, chave e valor).** Troquei por um banco SQL com colunas de verdade porque o objetivo é ter um acervo permanente e consultável, não algo temporário. O mesmo banco vai receber as contas e os baralhos na próxima fase.
- **Neon e não Supabase:** no plano gratuito do Supabase, o projeto é pausado depois de uma semana sem uso e só volta manualmente. Para um projeto de portfólio, isso significaria um recrutador encontrar o site quebrado.
- **A chave da linha inclui a versão do prompt.** Quando o prompt melhora, as palavras passam a ser geradas de novo sozinhas, sem apagar as antigas.
- **Só entra no banco o que passou na checagem e está na lista oficial do HSK.** Isso também evita guardar algo estranho ou pessoal que alguém digitou.
- **"Gerar de novo" ignora o banco e substitui a versão guardada**, porque a pessoa só gera de novo quando o resultado veio ruim.
- **O banco nunca derruba a criação:** se ele estiver fora do ar, a palavra vai para o Gemini como antes. Sem `DATABASE_URL` (por exemplo, rodando localmente sem banco), o app funciona igual.
- **Se todas as palavras estiverem no banco, nem a chave do Gemini é necessária.**

Como não dá para testar contra o Neon nos testes automáticos, o adaptador do Postgres é testado com um banco **simulado**, que registra o SQL e confere que cada valor vai para a coluna certa e volta no mesmo formato. No teste real, dois baralhos com "água, chá" repetidos mostraram `usos = 1` nas duas.

---

## v2 · Contas e baralhos no banco (17/11)
Com o banco de palavras no ar, o passo seguinte foi tirar os baralhos do navegador. Agora quem entra na conta tem baralhos, palavras, cartas e progresso de estudo guardados no Postgres, e acessa de qualquer aparelho. Quem não entra continua usando o Karta como antes, com tudo no navegador (decisão importante para um projeto de portfólio: o recrutador testa sem criar conta).

- **Login com o Neon Auth** (Google ou e-mail e senha), no mesmo Neon do banco. As contas ficam no próprio banco, no schema `neon_auth`. Sem as variáveis do login, ele fica desligado e o app funciona sem conta.
- **O repositório da v2 não mudou.** Desde o começo, ele fala com um "adaptador" de armazenamento com cinco operações (obter, todos, por índice, salvar, remover): um para o IndexedDB e um para os testes. A fase 2 foi escrever um terceiro adaptador, que fala com o servidor (`/api/v2/dados`). Para provar que ele se comporta igual, **a mesma bateria de 22 testes do repositório roda contra um Postgres simulado**, que entende o SQL gerado. Passou de primeira.
- **Tabelas da modelagem do CauanGS** (`concepts`, `facets`, `user_cards`) mais `decks`, agora com `user_id`. Campos sem coluna própria vão para uma coluna `extra`, para nada se perder.
- **Segurança, com testes:** o usuário vem sempre da sessão, nunca do navegador; toda leitura e remoção filtra pelo usuário; uma gravação só atualiza uma linha se ela for do mesmo usuário (ninguém sobrescreve dado alheio, mesmo sabendo o id); nomes de tabela e coluna vêm de uma lista fixa (sem injeção de SQL).
- **Levar para a conta:** ao entrar num navegador com baralhos locais, o Karta oferece copiá-los, com o progresso. Os IDs são mantidos, então copiar duas vezes não duplica.
- **Limite consciente:** as gravações de áudio continuam no aparelho onde foram geradas; em outro aparelho, as cartas usam a voz do navegador.

```sql
select d.name, count(c.id) as cartas, sum(c.reps) as revisoes
from decks d join user_cards c on c.deck_id = d.id group by d.name;
```

---

## v2 · Cinco idiomas (17/11)
A v2 nasceu só com mandarim. Agora ela aceita **japonês, inglês, francês e espanhol** ao lado do mandarim, e a v1 continua na raiz enquanto essa mudança é testada (fase 1; a promoção da v2 e a remoção da v1 ficam para a fase 2, com tag e documentação histórica).

| Decisão | Por quê |
|---|---|
| Perfis em [`src/lib/idiomas.js`](../src/lib/idiomas.js) reaproveitando [`src/lib/idiomas.js`](../src/lib/idiomas.js) | Nome, níveis, sigla e voz já existiam desde a v1; a v2 acrescenta o que só ela usa: código ISO, formato de leitura e limite de frase |
| Códigos ISO no dado (`zh`, `ja`, `en`, `fr`, `es`) | Os baralhos e o banco de palavras da v2 já usavam `zh`; os dados existentes e as palavras já geradas continuam valendo sem migração |
| Mandarim com pinyin; japonês com hiragana + romaji; inglês, francês e espanhol com IPA | Todos os idiomas mostram como ler a palavra e a frase; a linha de apoio usa o formato natural de cada escrita |
| Francês e espanhol sem artigo antes da palavra (“pomme”, “manzana”) | A palavra fica limpa, sem o artigo virar parte do que se decora; a frase de exemplo continua mostrando o uso com artigo e gênero |
| Limite de frase por escrita: 15 caracteres no mandarim, 20 no japonês, 12 palavras nos latinos | O limite antigo (15 caracteres) foi pensado para mandarim e cortaria frases naturais em inglês, francês e espanhol |
| A checagem oficial do HSK vale só para o mandarim | Não existe lista oficial equivalente no projeto para JLPT ou CEFR; os outros idiomas usam prompt + validação de escrita, leitura e tamanho |
| Campo interno `leitura`, com fallback para o `pinyin` antigo | O nome “pinyin” não serve para japonês e não existe nos idiomas latinos; o fallback mantém os baralhos antigos funcionando |
| Um modelo de exportação para o Anki, com campos de leitura em todos os idiomas | No Anki os campos pertencem ao modelo de nota; como todos os idiomas agora têm apoio de leitura, um modelo só basta. A voz do sistema usa o idioma certo (`zh_CN`, `ja_JP`, `en_US`, `fr_FR`, `es_ES`) |
| Japonês com kanji vai para a voz como hiragana | O kanji é o mesmo em japonês e chinês; sem a leitura, o TTS pode falar em mandarim. A regra da v1 foi trazida para a v2 |
| Cartas de áudio não repetem o som no rodapé | A carta de áudio da frase mantém o seletor Normal/Lenta; nas línguas latinas o verso das outras cartas também não repete o som, porque o IPA já diz como ler |
| Baralho de exemplo “Comida” em mandarim, com áudios | A v1 tinha um demo sem chave; a v2 agora tem o equivalente em [`public/demo-v2`](../public/demo-v2), com 6 palavras e 42 cartas |

O banco de palavras compartilhado passou a valer para os cinco idiomas (a chave já incluía o idioma) e a exportação para o Anki usa um modelo com apoio de leitura em todos eles. Os testes automáticos cobrem os perfis, a porta de entrada, os prompts, a validação, a leitura IPA dos latinos, a voz do japonês e o modelo do Anki.

---

## v2 · A versão oficial (17/11)
A v2 deixou de ser beta e virou o Karta. A v1 saiu da plataforma; o código dela continua no Git, na tag `v1-final`, e ganhou uma página própria em [`docs/v1.md`](v1.md).

| Decisão | Por quê |
|---|---|
| As telas da v2 foram para a raiz (`/`, `/novo`, `/baralho/[id]`, `/estudar/[id]`) | É a única versão que fica; o menu não precisa mais escolher entre “Biblioteca” e “Cartas por conexão” |
| `/v2/*` e `/baralho/[id]/estudar` redirecionam para as rotas novas | Links e favoritos antigos continuam funcionando |
| A v1 foi apagada do código, não escondida | Manter duas interfaces e dois modelos de dados dobraria a manutenção sem benefício |
| Infraestrutura compartilhada ficou: login, configurações, chave, voz, áudio e o `legado/` | Só a experiência antiga de baralhos saiu; o que a v2 usa todos os dias continua |
| Os baralhos da v1 no `localStorage` não foram migrados | O modelo é outro (uma carta por palavra, sem facetas) e a v2 tem banco próprio; a v1 fica consultável pela tag |
| O Anki também perdeu o rótulo “v2”: modelos “Karta (cartas por conexão)”, baralho `Karta::Idioma::…` e tags sem `karta-v2` | O que a pessoa importa deve falar do produto, não da versão interna |
| A documentação atual descreve só a v2; o diário e `docs/v1.md` preservam a história | O README é a vitrine do que existe hoje; a v1 continua registrada para quem quiser estudar as decisões anteriores |
| O `testar:apkg` passou a testar só a v2 | Os testes da v1 saíram junto com o código; os casos de mandarim, francês e japonês cobrem os dois modelos de Anki |

Nomes internos como `lib/v2`, `app/api/v2` e o banco `karta-v2` foram mantidos de propósito: mudá-los não traz benefício para quem usa e poderia perder os dados já salvos no navegador. Eles estão registrados aqui para não parecerem esquecimento. (Em 28/12 o `lib/v2` foi reorganizado; veja [a entrada desse dia](#organização-das-pastas-2812).)

---

## Revisão do que foi feito com o opencode (18/11)
Os cinco idiomas, a v2 como versão oficial e o painel foram construídos com o opencode. Depois, uma revisão com o Claude, com os testes rodando a cada correção, encontrou:

| O que | Problema | Correção |
|---|---|---|
| Banco de palavras | O prompt de inglês, francês e espanhol mudou (leitura IPA, sem artigo), mas a versão continuou 4. Como a versão faz parte da chave do banco, palavras geradas antes continuariam saindo no formato antigo | Prompt do Módulo 2 na versão 5 |
| Colunas do banco | `pinyin` e `frase_pinyin` guardavam hiragana e IPA de cinco idiomas | Renomeadas para `leitura` e `frase_leitura` por uma migração que não perde dados |
| Francês e espanhol sem artigo | "la pomme" virou "pomme" (o artigo atrapalhava a lacuna), mas o artigo é como o estudante aprende o gênero | Campo `genero` (m/f) pedido à IA e validado pelo código; aparece como "pomme (f.)" e "substantivo feminino" |
| Painel | O acesso era liberado pelo e-mail da conta sem conferir se o e-mail foi verificado: qualquer pessoa poderia criar uma conta com o e-mail de uma administradora | Só entra e-mail verificado (o login com Google já vem verificado) |
| Botões do estudo | Viraram "Difícil / Médio / Fácil", mas continuavam ligados a Errei / Difícil / Bom no FSRS: quem lembrava com esforço e apertava "Difícil" perdia o progresso da carta | Mantidos os nomes, mudado o efeito: Difícil = Hard, Médio = Good, Fácil = Easy. **Decisão consciente:** não há botão de "errei", então o FSRS pode superestimar o que a pessoa sabe |
| Sessão de estudo | Cartas não voltavam mais na sessão (para ela terminar) | Carta marcada como "Difícil" volta uma vez no fim; as outras saem |
| Carta Palavra → Áudio | Ao tirar o botão de áudio repetido do verso, a leitura saiu junto | A leitura voltou ao verso |
| Eventos | O campo livre `payload` não tinha limite, e a contagem do limite por minuto não usava os índices | Payload até 2.000 caracteres; consulta pela coluna certa |

O resto foi aprovado sem mudanças: os perfis por idioma, o Módulo 1 por idioma, a validação de idioma e nível na rota, a fila durável de eventos (que não guarda dado pessoal de quem não tem conta) e o sistema de tipografia das cartas. Lição registrada: **ferramentas diferentes de IA erram em lugares diferentes**, e a revisão com testes é o que segura a qualidade, não a ferramenta.

---

## Aba "Progresso": métricas pessoais e análise com IA (18/11)
Uma aba própria no menu, **Progresso**, com as métricas de estudo de quem usa. Decisão de produto: os números ficam só ali, para quem procurar; o resto do app continua sem métricas.

- **O que mostra:** dias seguidos de estudo, cartas respondidas por dia (14 dias), revisões previstas para os próximos 7 dias (a partir das datas que o FSRS já calcula), domínio por baralho (cartas novas, aprendendo e firmes, com "firme" = memória de 21 dias ou mais, a convenção "madura" do Anki) e os pontos fracos: as palavras que mais recebem "Difícil", com o tipo de carta em que mais pesam e um botão **"Estudar só essas"**.
- **A peça que faltava era o histórico.** Cada carta guardava só o estado atual do FSRS; para contar cartas por dia ou achar o que a pessoa marca como "Difícil", é preciso um registro de cada resposta. A tabela `revisoes` entrou no mesmo esquema de adaptadores, então funciona igual sem conta (navegador) e com conta (Postgres, com `user_id`). Apagar uma palavra apaga o histórico dela.
- **Análise com IA (cobre o requisito de análise de dados com IA):** um botão manda ao Gemini só estatísticas agregadas (sem IDs, sem nada que identifique a pessoa) e recebe, em formato obrigatório, um resumo, padrões e sugestões de prática. O prompt proíbe afirmar o que não está nos números, e com menos de 20 respostas a IA nem é chamada: não há base, e a cota fica poupada.
- **Gráficos:** forma escolhida pela função do dado (barras para quantidade por dia, barra segmentada para etapas, números em destaque para sequência e proporções), escala de um tom de azul validada por um script de acessibilidade (distinguível com daltonismo), dica ao passar o mouse ou focar com o teclado, e uma tabela "Ver os números" em cada gráfico.
- **Testes:** `npm run testar:progresso` (26 verificações): fuso de São Paulo, sequência que não quebra antes do dia acabar, previsão com cartas atrasadas, etapas, pontos fracos sem palavras apagadas, o resumo para a IA sem IDs, a limpeza da resposta da IA e o registro de revisões no repositório.

---

## Facetas à escolha: frase e áudio opcionais (18/11)
Em **Configurações → Baralhos novos**, a pessoa escolhe o que cada palavra traz: **frase de exemplo** e **áudio** viram opcionais (palavra e significado são sempre incluídos). A escolha é o **padrão dos baralhos novos**; na criação dá para mudar só para aquele baralho, e no **Editar** de cada baralho existem os dois interruptores.

- **Quantas cartas:** as duas facetas = 7 por palavra; só frase = 3; só áudio = 4; nenhuma = 1 (Palavra → Significado). A contagem aparece ao lado da escolha, calculada pelo próprio catálogo de pontes (`cartasPorPalavra`), não por um número escrito na tela.
- **Uma regra para todas as facetas:** o que antes era `definirAudio` virou `definirFacetas(deckId, {SENTENCE: false})`. Ela recalcula quais pontes o baralho permite: suspende as cartas que dependem de uma faceta desligada, reativa as que voltaram a ser permitidas (com o histórico) e cria as que faltam. Uma carta que precisa de frase **e** áudio (ouvir a frase) só volta quando as duas estão ligadas. Suspensões feitas pela pessoa não são tocadas.
- **Baralhos antigos não mudam:** "sem áudio" antes significava "com frase". Os baralhos novos guardam `facetas_versao: 2`; os antigos, sem essa marca, continuam com a frase ligada.
- **Por que a frase continua sendo gerada mesmo desligada:** o banco de palavras é compartilhado e a pessoa pode religar a faceta depois. Só as cartas somem; o custo de gerar é o mesmo, já que a frase sai na mesma chamada.
- **Testes:** novos blocos em `testar:v2` (contagens 7/3/4/1, baralho legado, ligar e desligar frase e áudio em sequência até voltar às 7 cartas).

**Ajustes depois do teste (18/11):**
- **A escolha veio para antes das sugestões.** Ela aparecia só depois que a IA sugeria as palavras; agora fica junto de idioma e nível, antes de "Sugerir palavras". Sobre economia: a frase sai na mesma chamada que a tradução e vai para o banco compartilhado, então desligar a frase não muda o custo da IA. O que economiza de fato é o áudio, porque as gravações só são geradas em baralhos com áudio ligado.
- **Sem pronúncia escrita (IPA) em inglês, francês e espanhol.** A leitura escrita fica só onde a escrita não diz como se fala: mandarim (pinyin) e japonês (hiragana). Nas línguas latinas o IPA, como /flœʁ/, mais confundia do que ajudava. Isso sim economiza tokens: o schema desses idiomas deixou de pedir `leitura` e `frase_leitura`, então a IA escreve menos por palavra. Baralhos antigos que guardaram IPA simplesmente não o mostram mais, e a exportação para o Anki desses idiomas sai sem os campos de leitura. A versão do prompt não subiu: o resultado só perdeu um campo ignorado, e subir a versão faria o banco gerar de novo também mandarim e japonês, que não mudaram.

---

## Painel de admin refinado (18/11)
O painel (`/painel`, só para administradoras) foi refeito por dentro e por fora.

- **Mesma linguagem visual da aba Progresso:** os estilos saíram do código (eram cores soltas, escritas direto nos componentes) para uma folha própria, e as cores passaram a ser a mesma escala de azul validada para daltonismo. Escuro = com conta, claro = sem conta.
- **Estrutura pensada para quem decide:** primeiro quatro números de cabeçalho (quem estudou na semana, cartas respondidas com a variação sobre a semana anterior, baralhos criados, contas); depois o gráfico por dia; depois uma **tabela comparativa** com conta × sem conta (antes eram dois blocos de cartões repetidos, difíceis de comparar).
- **Funil com conversão:** cada etapa mostra quanto passou da anterior ("64% da etapa anterior"), que é o número que importa num funil. Com zero na etapa anterior não aparece um "0%" enganoso.
- **Banco de palavras no painel:** palavras guardadas, quantas vezes foram reaproveitadas (cada reaproveitamento é uma palavra entregue sem chamar a IA) e, a partir de agora, que fração das palavras dos baralhos novos veio do banco. Para isso o evento `baralho_criado` passou a levar `n_do_banco`. É a métrica que mostra a economia de tokens.
- **Baralhos por idioma** nos últimos 30 dias.
- **Gráfico acessível sem JavaScript:** a página é um componente de servidor, então a dica das barras aparece só com CSS, com mouse ou teclado (Tab). Cada gráfico tem "Ver os números".
- **Testável:** a transformação dos números brutos no que a tela mostra virou funções puras (`src/features/painel/painel.js`), com `npm run testar:painel` (14 verificações). A parte visual ficou num componente separado, o que permitiu renderizar a tela com dados de exemplo e conferir o resultado no navegador antes de publicar.

---

## Versão para celular (18/11)
Aberto no celular, o app estava ruim: o menu do topo (Baralhos, Progresso, Configurações, Entrar) não cabia e empurrava a página para o lado, criando rolagem horizontal em todas as telas.

- **Como eu vi o problema:** abri o site publicado no navegador com a largura de um celular (390px), copiei o HTML de cada tela já carregada e renderizei com o CSS do projeto para comparar antes e depois. Um script mede se algum elemento passa da largura da tela (`scrollWidth`): antes, 460px numa tela de 390.
- **Navegação embaixo:** no celular, o topo ficou só com a marca e a conta, e Baralhos / Progresso / Ajustes viraram uma barra fixa embaixo, ao alcance do polegar e com a aba atual marcada. A barra some durante o estudo, para a carta ter a tela toda.
- **Lista do baralho:** palavra e leitura na primeira linha e o significado e a frase embaixo, usando a largura toda (antes, a coluna de "Ver as cartas" espremia o texto).
- **Menu Editar:** abria para a esquerda e saía da tela; no celular, abre para a direita e não passa da borda.
- **Estudo:** os três botões de resposta ficaram iguais e largos, os atalhos de teclado somem em telas de toque e o nome do baralho sai do topo para a barra de progresso ter espaço.
- **Detalhes:** títulos menores, botões do cabeçalho na largura toda, campos com 16px (abaixo disso o iPhone dá zoom ao tocar), dicas que abrem embaixo do ícone e quebram linha, cartas da prévia que não estouram em telas estreitas e rótulos mais curtos no Novo baralho ("Gerar por tema" / "Usar minhas palavras").
- **Bug encontrado no caminho:** o baralho de exemplo nascia sem as cartas de frase (4 cartas por palavra em vez de 7). O arquivo do exemplo está no formato antigo, em que "só áudio" ainda incluía a frase, e a mudança das facetas opcionais passou a ler esse formato do jeito novo. O exemplo agora é convertido ao ser aberto.

---

## Feedback de usuária real (25/11)
Três observações de uma pessoa testando o app, e o que cada uma revelou:

1. **"O áudio fala duas vezes a palavra"** (ao apertar o play mais de uma vez). **Bug:** cada clique criava um novo player de áudio e os sons se sobrepunham. Agora há um único áudio tocando por vez no app inteiro: tocar de novo reinicia, trocar de carta para o som, e um áudio que ainda estava carregando é descartado se outro foi pedido.
2. **"Fácil, médio e difícil não calibram as questões."** **Não era bug, era a interface enganando:** os botões dizem como foi lembrar e decidem *quando* a carta volta (FSRS); eles não escolhem a dificuldade das perguntas, e os tipos de carta de cada palavra são sempre os mesmos. A pessoa leu os botões como um ajuste de dificuldade. Primeiro passo: a pergunta "Como foi lembrar?" acima dos botões. Se a confusão continuar, o próximo passo é trocar os rótulos por algo como "Não lembrei / Com esforço / Lembrei fácil".
3. **"A barra enche antes de acabar."** **Bug:** a barra contava cartas *diferentes* vistas sobre o total inicial, mas a carta marcada como "Difícil" volta no fim da sessão. Agora a barra é respostas ÷ (respostas + o que falta na fila): cada carta que volta conta como mais uma, e a barra só enche quando a fila acaba de verdade.

Lição: teste com outra pessoa acha em minutos o que os testes automáticos não pegam: sobreposição de áudio, um número que mente e, principalmente, uma palavra na tela que comunica outra coisa.

---

## Custo por transação (26/11)
Pergunta de produto: quanto custa, em dinheiro, cada coisa que o Karta faz com IA? Antes, o app sabia contar tokens; agora sabe dizer quanto custaria pagar por eles.

- **De onde vem o número:** cada resposta do Gemini traz os tokens usados e o modelo que respondeu de fato (`modelVersion`; o apelido `gemini-flash-lite-latest` é cobrado pelo modelo para o qual aponta). Tokens × preço do plano pago = US$; × cotação = R$. A tabela de preços e a conta ficam num módulo puro, `src/lib/ia/custos.js`, com testes (`npm run testar:custos`).
- **Honestidade nos casos difíceis:** modelo fora da tabela usa o preço da família, o mais caro, e fica marcado como estimado. Modelo desconhecido fica sem preço, nunca zero. O pensamento é cobrado como saída, e a voz tem preço de áudio.
- **Onde fica registrado:** cada transação grava o custo no próprio evento (criar baralho, acrescentar palavras, gravar áudios, analisar). A rota de voz devolve o custo num cabeçalho, porque a resposta é o próprio áudio.
- **No painel:** custo médio de cada transação, custo de um baralho completo (criar + 2 gravações por palavra), projeção para 1.000 baralhos e a economia do banco de palavras.
- **Primeiro número real (protótipo de 15/11):** no Módulo 2, 10 palavras custam ≈ R$ 0,01 a 0,02 com o Flash-Lite contra R$ 0,17 com o 3.5 Flash. É de 9 a 14 vezes menos, e o grosso da diferença são 2.580 tokens de "pensamento" de que a tarefa não precisava. A escolha de modelo feita lá atrás, por qualidade e tempo, agora tem preço.
- **Medição completa (baralho de 7 palavras, sem o banco):** criar custa **R$ 0,01**; o baralho completo, com 14 gravações, **R$ 0,07**; mil baralhos, cerca de R$ 66 por mês. A surpresa: **a voz é 80% do custo**, então a próxima economia é guardar os áudios no servidor e reaproveitá-los entre usuários, como o banco faz com o texto. A medição também mostrou que o problema do Módulo 1 é o tempo: o 3.5 Flash passou do limite de 45 s e o app caiu para o modelo reserva. Detalhes em [`docs/custos.md`](custos.md).

---

## Banco de áudios (03/12)
A medição de custo mostrou que a voz é 80% do custo de um baralho. A resposta foi reaproveitar as gravações como já se reaproveitavam as palavras: cada texto (com a mesma voz) é gravado uma vez, guardado no Vercel Blob e entregue a qualquer pessoa sem chamar o Gemini.

- **Decisões:** a chave não inclui o modelo que gerou (qualquer gravação boa serve); só entra no banco texto que já está no banco de palavras, o que impede usar a rota para guardar texto qualquer; o envio ao Blob acontece depois da resposta, para a pessoa não esperar; qualquer falha desliga só o reaproveitamento, nunca o áudio.
- **Efeito colateral bom:** quem não tem chave do Gemini passa a receber áudios que já existem, e quem tem conta recupera os áudios em outro aparelho sem gastar cota.
- **Testes:** `npm run testar:audios` (chave, encontrou/não encontrou, só texto do banco de palavras, falhas que não quebram).

---

## Faceta de imagem: primeiro protótipo (05/12)
Ideia: para cada palavra, buscar as 5 primeiras fotos na Pexels (a busca vem da primeira versão do Gabriel) e deixar um embedding multimodal (Gemini Embedding 2) escolher a melhor. Antes de construir, um protótipo com 40 palavras de propósito variadas (12 concretas, 10 ambíguas, 7 ações, 11 abstratas), rotuladas às cegas: as fotos apareciam sem nota e sem dizer qual tinha sido escolhida.

| Jeito de escolher | A foto mostrada serve |
|---|---|
| 1ª foto da Pexels (referência) | 70% (28 de 40) |
| Embedding da foto × texto em português | 75% (30) |
| Embedding da foto × busca em inglês | 78% (31) |
| Embedding da descrição escrita (alt) × texto | 73% (29) |
| Teto: alguma das 5 serve | 93% (37) |

- **Nas concretas, o embedding resolve:** a 1ª foto servia em 8 de 12; a escolhida, em 12 de 12 (bicicleta, relógio, cozinha e ovo corrigidos, nenhuma piora).
- **Nas abstratas, piora:** 5 de 11 com a 1ª foto, 3 de 11 com o embedding (perdeu "ideia", "saudade" e "importante"). Semelhança com o texto não é o mesmo que "ajuda a lembrar" quando a palavra não tem imagem literal.
- **Nota mínima quase não ajudou:** só 3 palavras não tinham nenhuma foto boa, então "abstrata = sem foto" também não se confirmou. Em 8 das 11 abstratas, pelo menos uma das 5 fotos servia.
- **Cuidado com a amostra:** 40 palavras, uma pessoa rotulando. A diferença nas concretas (4 a 0) é consistente; o resto (2 a 3 palavras) ainda pode ser acaso.
- **Custo:** US$ 0,024 para as 40 palavras (≈ R$ 0,003 por palavra), uma vez por palavra, já que a escolha vai para o banco compartilhado.
- **O que fica em aberto:** a distância entre 78% e o teto de 93% está quase toda nas abstratas. Próximo teste: um juiz de IA que vê as 5 fotos e escolhe (ou diz "nenhuma"), comparado nas mesmas 40 palavras, com os mesmos rótulos.

**Segundo teste: juiz de IA.** Um modelo (Flash-Lite) vê as fotos e escolhe a que ajuda a lembrar a palavra, ou responde "nenhuma". Mesmas 40 palavras, mesmas fotos, mesmos rótulos. Aqui a métrica é o acerto geral: mostrar uma foto boa, ou não mostrar nada quando nenhuma servia.

| Jeito de escolher | Acerto geral | Abstratas certas |
|---|---|---|
| 1ª foto da Pexels | 70% | 5 de 11 |
| Embedding (foto × busca em inglês) | 78% | 4 de 11 |
| **Juiz vendo as 5 fotos** | **88%** | **9 de 11** |
| Embedding escolhe 3, juiz decide | 90% | |
| Cascata (embedding quando confiante, juiz na dúvida) | 88% | (juiz chamado em 38 de 40) |

- **O juiz resolveu as abstratas:** 9 de 11, contra 4 do embedding. Ele avalia "isso ajuda a lembrar?", e não "isso se parece com o texto?".
- **A cascata não economizou nada:** o embedding quase nunca teve folga entre a melhor e a segunda nota, então o juiz foi chamado em 38 de 40 palavras.
- **Embedding + juiz ganhou por 1 palavra (90% × 88%)**, o que, com 40 palavras, é empate, e custa dois modelos em vez de um.
- **Decisão: juiz sozinho, vendo as 5 fotos.** A hipótese inicial era o embedding; os dados mostraram que ele não é necessário. Mais simples, um modelo só, e 18 pontos acima da 1ª foto.
- **Custo:** US$ 0,0015 por palavra (≈ R$ 0,008), cerca de 2,5 vezes o embedding, e paga uma vez por palavra graças ao banco compartilhado. Próxima economia a testar: mandar as fotos em resolução baixa ao juiz.
- **Cuidado:** a instrução do juiz foi escrita depois de ver onde o embedding falhava, nas mesmas 40 palavras. Antes de confiar no número, vale confirmar numa segunda lista nova.

**Revisão da decisão (06/12): embedding filtra, juiz decide.** Abrindo as respostas, as duas variantes do juiz discordaram em só 3 palavras, e o custo empatou: juiz com 5 fotos US$ 0,0018 por palavra; embedding das 5 (US$ 0,0006) + juiz com 3 (US$ 0,0011) = US$ 0,0017. Como o embedding se paga e permite olhar mais fotos no futuro sem o juiz ficar mais caro, a escolha passou a ser **embedding separa as 3 melhores e o juiz decide**.

**Terceiro teste: EmbeddingGemma 2 no lugar do Gemini Embedding 2.** É aberto, roda no computador (custo zero) e também põe texto e imagem no mesmo espaço. Mesmas fotos, mesmos rótulos.

| | Gemini Embedding 2 | EmbeddingGemma 2 |
|---|---|---|
| Foto de maior nota serve (busca em inglês) | 78% | 75% |
| Foto de maior nota serve (texto em português) | 75% | 65% |
| Foto boa entre as 3 que vão ao juiz | 37 de 37 | 37 de 37 |
| Foto boa entre as 2 primeiras | 34 de 37 | 36 de 37 |
| **Embedding escolhe 3 + juiz decide** | 90% | **95%** |

- Escolhendo sozinho, o Gemma fica um pouco atrás (e bem atrás em português, mas a busca é sempre em inglês). Como filtro para o juiz, que é o papel dele no app, empata ou passa: as 3 fotos que ele separa levaram o juiz a 95%.
- A métrica certa depende do papel do componente: medir o embedding pela foto que ele escolheria sozinho subestimava o Gemma.
- No processador (WSL, sem placa de vídeo), `float32` foi muito mais rápido que `bfloat16`, que o processador precisa simular.
- **Decisão: EmbeddingGemma 2 como filtro.** Ele não roda nas funções da Vercel, então vai precisar de um serviço próprio, com o Gemini Embedding 2 como reserva quando esse serviço estiver fora do ar.
- Cuidado com a amostra: 95% contra 90% são 2 palavras em 40. A direção é boa e o custo é zero, mas a confirmação vem com uma lista nova.

**Do protótipo ao app (06/12): fila + worker no GitHub Actions.** O EmbeddingGemma não cabe numa função da Vercel, e os Spaces do Hugging Face com Gradio/Docker deixaram de ser grátis. O worker foi para o GitHub Actions:

- O site não chama IA para imagem. A rota `/api/v2/imagens` consulta o banco compartilhado (`imagens_geradas`, chave pelo sentido da palavra, sem depender do idioma). O que falta entra em `imagens_fila`, e o site dispara o workflow pela API do GitHub (`workflow_dispatch`). Um cron de hora em hora pega o que tiver escapado.
- O worker (`worker/imagens.py`) faz o pipeline completo: termo em inglês → 5 fotos da Pexels → EmbeddingGemma 2 separa 3 → juiz escolhe uma ou nenhuma. Uma palavra que já teve imagem escolhida não custa nada para o próximo baralho.
- No app, a faceta Imagem é opcional. A palavra ganha uma faceta IMAGE "pendente", e a carta só nasce quando chega uma foto: Imagem → palavra (nova ponte) e uma foto pequena no verso de Palavra → significado. Se o juiz diz "nenhuma", a faceta fica como falha e nenhuma carta é criada. Por isso a contagem passa a ser "até N cartas".
- A página do baralho confere a cada 45 s enquanto houver imagens pendentes. A foto sempre mostra o crédito do fotógrafo e da Pexels.
- O custo do juiz entra no painel de custos ("Escolher a imagem de uma palavra"). A Pexels e o worker não custam nada.
- A ponte de imagem não vai para o `.apkg` por enquanto.

---

## Faceta de imagem em produção: o que quebrou no caminho (06–10/12)

O protótipo funcionava no computador; levar para o GitHub Actions e para o app expôs uma falha atrás da outra. Em ordem:

- **Segredo com quebra de linha:** o `DATABASE_URL` colado no GitHub trouxe um Enter no fim e o Postgres recusou a conexão. O worker passou a limpar as pontas de todos os segredos.
- **Token sem permissão (403):** o site não conseguia acordar o worker. O token precisava de Actions: Read and write. A recusa era ignorada em silêncio; agora aparece no console.
- **Biblioteca faltando:** o processador de imagem do EmbeddingGemma 2 exige `torchvision`, que no computador já estava instalado.
- **Modelo do juiz com nome errado:** o alias `gemini-flash-lite-latest` funciona em JavaScript e dá 404 em Python. O worker tenta uma lista de modelos e grava o que respondeu.
- **Download sem tempo-limite:** passar a URL da foto direto para o modelo deixava o download por conta da biblioteca, que travou 30 minutos numa foto. O worker baixa cada foto com limite de 20 s, e o log mostra o progresso na hora.
- **Busca em português sem perceber:** os termos em inglês voltavam com a chave sha256 como id e o modelo não a copiava igual; a busca caía no português ("peixe → peixe"). Ids curtos (1, 2, 3) resolveram.
- **O app desistia das palavras:** quando o worker falhava, a palavra ficava marcada "sem foto" para sempre; quem ia direto para "Estudar" nunca buscava as fotos prontas; e a prévia do baralho não listava a carta de imagem. As três foram corrigidas, com testes.

A lição: cada etapa (site → fila → worker → banco → baralho) precisava de um sinal visível de falha. A maioria dos problemas ficou escondida porque uma etapa engolia o erro da anterior.

**Fotos de moda (08/12).** Palavras fáceis como "tecido" ganhavam fotos de editorial, em que vestido, saia e bolsa aparecem juntos. Os prompts (versão 2) passaram a pedir o objeto sozinho, de perto e com fundo simples, e o juiz responde "nenhuma" quando a foto não levaria primeiro àquela palavra. A versão entra na chave do banco de imagens, então todas as palavras são escolhidas de novo com as regras novas.

**Ocultar cartas (08/12).** Na prévia, um ícone de olho tira a carta do estudo sem apagar o histórico. Ela fica marcada como suspensa "pela pessoa", diferente da suspensão automática de quando uma faceta é desligada, e por isso ligar ou desligar áudio, frase ou imagem não a traz de volta.

**Provedor de texto (07–08/12).** O Gemini deu 503/504 várias vezes. Testei trocar: OpenAI (pago, a conta sairia da minha chave para todos os visitantes), Groq e OpenRouter (grátis, mas não funcionaram bem para mim). Fiquei no Gemini, com o modelo certo para cada etapa: 3.5 Flash só para escolher as palavras (uma chamada por baralho) e Flash-Lite para o resto, com tempo-limite menor para passar logo para o reserva. O código ficou pronto para outro provedor no formato da OpenAI: basta a chave. Quando todos os modelos do Google caem juntos, só um provedor de outra empresa resolve; é o próximo passo se voltar a acontecer.

## Organização das pastas (28/12)
O `lib/v2` tinha crescido para 34 arquivos no mesmo nível, com criação de cartas, estudo, áudio, banco e painel misturados. Os arquivos mudaram de lugar, sem mudar o comportamento do app. Os links deste diário já apontam para os lugares novos.

| Decisão | Por quê |
|---|---|
| `src/features` e `src/lib` | O que o produto faz fica separado da infraestrutura (login, dados, IA) |
| `modulo1-palavras.js`, `modulo2-facetas.js`, `modulo3-pontes.js` | O nome diz a ordem e o que cada módulo entrega |
| `banco.js` virou `repositorio.js` | Guarda os baralhos da pessoa; não é um dos acervos compartilhados (`bancoPalavras`, `bancoAudios`, `bancoImagens`) |
| Um só `idiomas.js` | O antigo arquivo da v1 só era lido pelo da v2 |
| `/api/voz` virou `/api/v2/voz` | Todos os endpoints do produto ficam juntos. O endereço antigo continua respondendo |
| `v1-python/` virou `legado/` | "v1" e "v2" passam a falar só das versões do site |
| Testes em `tests/`, com `npm test` | Um comando roda todas as suítes |

O banco do navegador continua se chamando `karta-v2`: trocar o nome faria quem usa sem conta perder o acesso aos baralhos.

## Próximas etapas
- [x] Áudio de cada carta (Gemini TTS, com a voz do navegador como plano B)
- [x] Exportação `.apkg` para o Anki
- [x] Deploy no Vercel
- [x] Faceta de imagem (Pexels + EmbeddingGemma 2 + juiz, worker no GitHub Actions)
