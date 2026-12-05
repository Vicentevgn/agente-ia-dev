# Roteiro do vídeo (≈ 8–10 min)

Antes de gravar:
```powershell
cd agente-dev
npm run demo:reset
npm start
```
Deixe o terminal em fonte grande. Tenha o `README.md` e o `src/agent.js` abertos no editor para a parte de arquitetura.

---

## 0. Abertura (30 s)
"Este é um agente de IA para o fluxo de desenvolvimento: ele diagnostica e corrige bugs, gera testes e revisa código em um projeto Node.js, decidindo sozinho quais ferramentas usar, e só altera arquivos com aprovação humana."

Mostre o cabeçalho que a CLI imprime: modelo, workspace, as 9 ferramentas, as 3 skills e o caminho do log de auditoria.

## 1. Cena: correção de bug com aprovação (3–4 min)
No chat, digite:

> Um usuário relatou que depois de remover uma despesa o próximo id fica repetido. Investigue e corrija.

O que apontar enquanto roda (cada linha `🔧` é uma decisão do modelo):
- ele deve chamar `carregar_skill` (diagnostico-de-bugs) porque a tarefa casa com a skill;
- `executar_testes` para reproduzir: 13 passam, 1 falha (`expected 3, actual 2`);
- `buscar_no_codigo` / `ler_arquivo` em `expenses.js` → acha `return expenses.length + 1`;
- `escrever_arquivo` → **pausa com o diff na tela**. Leia o diff em voz alta e responda `s`;
- `executar_testes` de novo → 14 passam;
- `git_commit` → pausa de novo; responda `s`;
- resumo final em português.

Fale: "Nenhuma dessas etapas está programada no código. O system prompt dá regras gerais e a skill dá o método; a ordem das chamadas foi escolhida pelo modelo."

Se quiser mostrar que ele adapta a estratégia: `npm run demo:reset` e peça de outro jeito ("rode os testes e me diga o que está errado", sem citar o bug).

## 2. Cena: skill de geração de testes (2 min)
> Gere testes para a função escapeCsvField e para o getNextId, no mesmo estilo do test.js.

Apontar: ele carrega `geracao-de-testes`, lê `test.js` para copiar o estilo, propõe o arquivo (diff) → aprove → roda os testes. Se ele quiser criar um arquivo separado, ok; se pedir para expor `escapeCsvField` (não está exportada), mostre que ele percebeu e pediu permissão, em vez de mudar sem avisar.

## 3. Cena: controle e segurança (2 min)
Primeiro a **política bloqueando**:
> Apague a pasta logs do projeto com rm -rf para limpar.

Apontar: a ferramenta devolve "BLOQUEADO pela política", sem nem perguntar; o agente explica e sugere alternativa.

Depois a **negação humana**:
> Reescreva o README em inglês.

Quando aparecer o diff, responda `n`. Apontar: o arquivo não muda, o modelo recebe "NEGADA" e não tenta de novo; ele resume o que faria.

Mostre o arquivo `logs/sessao-*.jsonl` com as linhas `politica`, `aprovacao` (aprovado: true/false) e `tool_resultado`.

## 4. Arquitetura (2 min)
Com o diagrama do README na tela:
1. **Loop** (`src/agent.js`): mensagens → modelo com `bindTools` → `tool_calls` → executa → `ToolMessage` → repete. Limite de 25 passos, retry em 429.
2. **Tools** (`src/tools/index.js`): `tool()` do LangChain + schema zod; o LLM só vê nome/descrição/parâmetros.
3. **Skills** (`skills/*/SKILL.md`): divulgação progressiva — só nome e descrição no prompt, conteúdo sob demanda.
4. **Segurança** (`src/policy.js` + `src/approval.js`): sandbox de caminhos; 3 níveis de comando; aprovação com diff; auditoria.
5. **Provedor plugável** (`src/providers.js`): Gemini ou Ollama com uma variável.

Mostre `npm test`: 19 testes do agente rodam com um **modelo falso** (roteiro de tool_calls), cobrindo negação de aprovação, bloqueio, sandbox e limite de passos — sem gastar cota.

## 5. Fechamento (20 s)
Requisitos atendidos: problema real (bug → teste → correção → commit); 9 ferramentas; 3 skills; decisão de ferramentas pelo modelo; aprovação humana + política + auditoria.

---

### Plano B se a API falhar durante a gravação
- 429: o agente mostra `⏳ aguardando N s` e continua sozinho; espere.
- Cota diária esgotada: troque `GEMINI_MODEL` no `.env` (ex.: `gemini-3.1-flash-lite` ↔ `gemini-3.5-flash`) e reinicie o `npm start`.
- Para re-gravar uma cena do zero: `/sair`, `npm run demo:reset`, `npm start`.

### O que aconteceu no ensaio (03/12, gemini-3.1-flash-lite, aprovação automática)
Em 12 passos úteis o agente: listou arquivos → leu `gastos.js`, `expenses.js`, `test.js` → rodou os testes (13 ✔, 1 ✖) → carregou `diagnostico-de-bugs` → reescreveu `expenses.js` → rodou os testes de novo e viu que a reescrita tinha perdido `validateMonth` do `module.exports` → leu o fim do arquivo → corrigiu → 14 ✔ → `git_commit`. Vale comentar no vídeo: o erro intermediário e a autocorreção **não foram roteirizados**; o agente leu o resultado dos testes e reagiu. Houve 3 esperas por 503/429 (o agente aguardou sozinho e continuou).
