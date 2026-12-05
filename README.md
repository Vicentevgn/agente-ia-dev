# Agente de desenvolvimento — diagnóstico e correção de bugs com aprovação humana

Trabalho prático da disciplina: **agente de IA para o fluxo de trabalho de desenvolvimento de software**.

O agente recebe uma tarefa em linguagem natural ("os ids estão repetindo depois de remover uma despesa, investigue e corrija"), decide sozinho quais ferramentas usar (listar, ler, buscar, rodar testes, escrever, commitar…), carrega competências especializadas (*Agent Skills*) quando a tarefa pede, e **só altera o projeto com aprovação humana**, mostrando o diff antes.

- **Stack:** Node.js 20+, [LangChain.js](https://js.langchain.com) (`@langchain/core` para tools e mensagens, `@langchain/google-genai` para o Gemini, `@langchain/ollama` para modelo local), `zod` para os schemas das ferramentas.
- **LLM:** Google Gemini (chave gratuita do AI Studio) por padrão; Ollama como alternativa local trocando uma variável de ambiente.
- **Sem framework de fluxo fixo:** o loop do agente tem ~100 linhas ([src/agent.js](src/agent.js)) e não contém nenhum "se a tarefa for X, chame Y". Toda decisão de ferramenta é do modelo.

## Arquitetura

```
 usuário ──tarefa──▶ CLI (src/cli.js) ──▶ loop do agente (src/agent.js)
                                              │  ▲
                   system prompt + lista de    │  │ ToolMessage (resultado)
                   skills (nome+descrição)     ▼  │
                                          LLM (Gemini / Ollama)  ── decide tool_calls ──┐
                                                                                        ▼
            ┌───────────────────────── ferramentas (src/tools/index.js) ─────────────────────────┐
            │ listar_arquivos  ler_arquivo  buscar_no_codigo  executar_testes  git_status        │  ← seguras
            │ carregar_skill  (lê skills/<nome>/SKILL.md sob demanda)                            │
            │ escrever_arquivo  executar_comando  git_commit                                     │  ← sensíveis
            └────────────────────────────────┬───────────────────────────────────────────────────┘
                                             ▼
                      política (src/policy.js): sandbox de caminhos, classificação de comandos,
                      limites de passos/saída/tempo  ──▶  aprovação humana (src/approval.js)
                                             ▼
                              auditoria JSONL (logs/sessao-*.jsonl)
```

### Loop do agente (`src/agent.js`)
1. Monta `[SystemMessage, histórico, HumanMessage(tarefa)]` e chama o modelo com as ferramentas ligadas (`bindTools`).
2. Se a resposta contém `tool_calls`, executa cada ferramenta (passando pela política e pela aprovação), devolve o resultado como `ToolMessage` e volta ao passo 1.
3. Termina quando o modelo responde só com texto, ou ao atingir `maxPassos` (25).
4. Erros de ferramenta e ferramentas inexistentes voltam ao modelo como texto, para que ele se recupere; erros 429/503 da API são repetidos com espera.

### Ferramentas (Tools)
| Ferramenta | O que faz | Nível |
|---|---|---|
| `listar_arquivos` | lista recursiva do projeto (ignora `node_modules`, `.git`) | segura |
| `ler_arquivo` | lê arquivo com números de linha, opcionalmente um intervalo | segura |
| `buscar_no_codigo` | regex em todos os arquivos → `arquivo:linha: trecho` | segura |
| `executar_testes` | `npm test` ou `node --test`, devolve saída e exit code | segura |
| `git_status` | últimos commits, status e diff não commitado | segura |
| `carregar_skill` | carrega o `SKILL.md` de uma competência | segura |
| `executar_comando` | shell no diretório do projeto; classificado pela política | segura / sensível / bloqueada |
| `escrever_arquivo` | cria ou sobrescreve arquivo; mostra **diff** e pede aprovação | sensível |
| `git_commit` | `git add -A && git commit`; pede aprovação; nunca faz push | sensível |

### Agent Skills (`skills/*/SKILL.md`)
Competências especializadas com *divulgação progressiva*: o system prompt recebe apenas nome e descrição; o conteúdo completo entra no contexto só quando o modelo decide chamar `carregar_skill`.

| Skill | Conteúdo |
|---|---|
| `diagnostico-de-bugs` | reproduzir → localizar → corrigir minimamente → validar → oferecer commit |
| `geracao-de-testes` | convenções de `node:test`, isolamento de efeitos colaterais, o que cobrir, não "consertar" teste que achou bug |
| `revisao-de-codigo` | checklist (corretude, segurança, robustez, legibilidade, testes) e formato por severidade; **não** altera arquivos |

Adicionar uma skill = criar uma pasta com `SKILL.md` (frontmatter `name`/`description`). Nenhum código muda.

### Controle e segurança (`src/policy.js`, `src/approval.js`, `src/audit.js`)
- **Sandbox de arquivos:** todo caminho é resolvido dentro do workspace; `../`, caminhos absolutos fora e similares são rejeitados.
- **Três níveis para comandos:** *segura* (leitura/testes: roda direto), *sensível* (altera estado: exige aprovação), *bloqueada* (`rm -rf`, `git push`, `--force`, `format`, `curl | sh`, `sudo`, sair do diretório…: nunca roda, nem com aprovação). Redirecionamento `>` nunca é "segura".
- **Aprovação humana (human-in-the-loop):** `escrever_arquivo` (com diff), `executar_comando` sensível e `git_commit` só acontecem após o usuário responder `s`. Negar devolve ao modelo um resultado explícito ("NEGADA") e o prompt o instrui a não insistir.
- **Limites:** 25 passos por tarefa, saída de ferramenta truncada em 12 k caracteres, timeout de 90 s por comando.
- **Auditoria:** cada chamada ao LLM, cada ferramenta, cada decisão de política e cada aprovação/negação vira uma linha JSON em `logs/`.
- **Sem segredos no código:** a chave fica em `.env` (ignorado pelo git).

## Como rodar

```powershell
cd agente-dev
npm install
Copy-Item .env.example .env   # edite e cole sua GEMINI_API_KEY (https://aistudio.google.com/apikey)
npm test                      # 19 testes do agente, com modelo falso (não gasta cota)
npm run demo:reset            # cria ./workspace com o Gastos CLI, git init e um bug injetado
```

Chat interativo (recomendado para a demonstração):

```powershell
npm start
```

Tarefa única:

```powershell
node src/cli.js "Rode os testes, descubra por que um deles falha e corrija."
```

Opções: `--workspace DIR` (qualquer projeto Node.js), `--provider ollama`, `--model NOME`, `--max-passos N`, `--aprovar-tudo` (só para testes; destrutivos continuam bloqueados).

> Cota gratuita do Gemini: cada passo do agente é uma requisição. `gemini-3.1-flash-lite` (padrão) tem cota maior; para `gemini-3.5-flash` ajuste `GEMINI_MODEL` no `.env`. Ao receber 429 o agente espera e tenta de novo.

## Projeto-alvo da demonstração

`exemplo/gastos-cli` é um gerenciador de despesas em Node.js (CLI + `node:test`) com 14 testes. `npm run demo:reset` copia-o para `workspace/`, cria um repositório git e injeta um bug em `expenses.js` (`getNextId` passa a devolver `length + 1`, o que reaproveita ids após uma remoção). Um teste passa a falhar; o agente deve reproduzir, localizar, corrigir, revalidar e propor o commit.

## Roteiro da demonstração

Veja [ROTEIRO-VIDEO.md](ROTEIRO-VIDEO.md): três cenas (correção de bug com aprovação, geração de testes com skill, tentativa de comando destrutivo bloqueada + negação de aprovação), com as frases a digitar e o que mostrar no vídeo.

## Estrutura

```
agente-dev/
├── src/
│   ├── cli.js          interface (chat ou tarefa única), exibição dos passos
│   ├── agent.js        loop LLM ⇄ ferramentas, retry, limite de passos
│   ├── tools/index.js  as 9 ferramentas (LangChain tool() + zod)
│   ├── skills.js       carregador de SKILL.md (frontmatter + corpo)
│   ├── policy.js       sandbox, classificação de comandos, limites
│   ├── approval.js     aprovação humana interativa e geração de diff
│   ├── audit.js        trilha JSONL
│   └── providers.js    Gemini / Ollama, leitura do .env
├── skills/             diagnostico-de-bugs, geracao-de-testes, revisao-de-codigo
├── test/               19 testes (política, skills, loop do agente com modelo falso)
├── exemplo/gastos-cli/ projeto-alvo
├── scripts/preparar-demo.js
└── workspace/          gerado por npm run demo:reset (ignorado pelo git)
```

## Decisões de projeto
- **Loop próprio em vez de `createAgent`/LangGraph:** o requisito é demonstrar o agente decidindo; um loop de 100 linhas deixa visível que não há fluxo estático, e a aprovação humana fica explícita no código da ferramenta, em vez de escondida em middleware.
- **Aprovação dentro da ferramenta, não no loop:** cada ferramenta sensível sabe descrever a si mesma (diff, comando, arquivos do commit). O loop não precisa conhecer tipos de ação.
- **Skills como arquivos Markdown:** novas competências sem alterar código, e o modelo escolhe quando carregá-las (economia de contexto).
- **Provedor plugável:** a mesma base roda com Gemini (nuvem) ou Ollama (local); o relatório anterior mostrou que a GPU disponível não sustenta um agente local, por isso o padrão é o Gemini.

## Limitações conhecidas
- `escrever_arquivo` reescreve o arquivo inteiro (simples e seguro de revisar no diff, mas gasta tokens em arquivos grandes).
- Cota gratuita do Gemini limita quantas tarefas cabem em um dia; a saída de testes é truncada para poupar contexto.
- A classificação de comandos é por padrões: cobre os casos destrutivos comuns, não é um sandbox de SO.
