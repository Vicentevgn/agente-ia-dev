# agente-ia-dev

Agente de IA que ajuda no dia a dia de desenvolvimento: ele investiga bugs, corrige o código, escreve testes e faz revisão em projetos Node.js. Foi feito como trabalho prático da disciplina, em que o objetivo era construir um agente que decide sozinho quais ferramentas usar, e não só um chatbot.

A ideia é simples. Você descreve o problema em português, e o agente lê os arquivos, roda os testes, encontra a causa e propõe a correção. Nada é alterado no projeto sem você aprovar antes.

## Como funciona

![Esquema do agente](apresentacao/esquema-agente.png)

O coração do agente é um loop em `src/agent.js`. A cada volta, o modelo (Gemini) recebe a tarefa, o histórico da conversa e a lista de ferramentas disponíveis, e responde dizendo qual ferramenta quer usar. O programa executa essa ferramenta, devolve o resultado para o modelo e repete, até ele responder só com texto. Não existe nenhuma ordem fixa no código: quem decide o próximo passo é o modelo.

Usei LangChain.js para definir as ferramentas e conversar com o Gemini, mas escrevi o loop na mão, para deixar claro onde as decisões acontecem e onde entra a aprovação.

### Ferramentas

O agente tem 9 ferramentas. As de leitura rodam direto:

- `listar_arquivos`, `ler_arquivo` e `buscar_no_codigo` para explorar o projeto
- `executar_testes` para rodar a suíte de testes
- `git_status` para ver o que mudou
- `carregar_skill` para abrir um dos manuais (ver abaixo)

As que alteram alguma coisa passam por aprovação:

- `escrever_arquivo` mostra o diff e pergunta se pode salvar
- `executar_comando` roda direto se for um comando de leitura, como `git status` ou `node --test`, e pergunta antes nos outros casos
- `git_commit` mostra os arquivos do commit e pergunta antes (push nunca é feito)

### Skills

Na pasta `skills/` ficam três "manuais" em Markdown, um para cada tipo de tarefa:

- `diagnostico-de-bugs`: reproduzir o erro, achar a causa, corrigir o mínimo e testar de novo
- `geracao-de-testes`: como escrever testes com `node:test` seguindo o estilo do projeto
- `revisao-de-codigo`: um checklist de revisão, sem alterar arquivos

O modelo só vê o nome e a descrição de cada skill. Quando acha que uma delas serve para a tarefa, ele chama `carregar_skill` e recebe o conteúdo completo. Para criar uma skill nova basta criar outra pasta com um `SKILL.md`.

### Segurança

Como o agente mexe em arquivos de verdade, coloquei alguns limites:

- Ele só enxerga a pasta do projeto. Caminhos como `../` ou absolutos para fora dela são recusados.
- Comandos destrutivos (`rm -rf`, `git push`, `--force`, `sudo`, formatar disco etc.) são bloqueados sempre, mesmo que você aprove.
- Escrever arquivo, fazer commit e rodar comandos que alteram algo precisam do seu "s" no terminal. Se você negar, o modelo recebe o aviso e não tenta de novo.
- Cada tarefa tem limite de 25 passos, e comandos têm timeout.
- Tudo fica registrado em `logs/`, um arquivo por sessão, inclusive o que foi aprovado ou negado.

As regras ficam em `src/policy.js` e a aprovação em `src/approval.js`.

## Como rodar

Precisa do Node.js 20 ou mais recente e de uma chave gratuita do Gemini, que dá para criar em https://aistudio.google.com/apikey.

```bash
npm install
cp .env.example .env
```

Abra o `.env` e coloque a sua chave em `GEMINI_API_KEY`.

Para testar com o projeto de exemplo:

```bash
node scripts/preparar-demo.js
node src/cli.js
```

O primeiro comando cria a pasta `workspace/` com uma cópia do projeto de exemplo, inicia um repositório git nela e coloca um bug de propósito. O segundo abre o chat. Dá para pedir, por exemplo:

> Um usuário relatou que depois de remover uma despesa o próximo id fica repetido. Investigue e corrija.

Para usar em outro projeto, passe a pasta com `--workspace`:

```bash
node src/cli.js --workspace ../meu-projeto
```

Outras opções: `--model` para trocar o modelo, `--provider ollama` para usar um modelo local e `--aprovar-tudo` para pular as aprovações (só para testes; os comandos bloqueados continuam bloqueados).

## Projeto de exemplo

Em `exemplo/gastos-cli` está um gerenciador de despesas por linha de comando, com 14 testes, que eu tinha feito em um trabalho anterior. O script de preparação troca a função que gera os ids por uma versão com bug (`return expenses.length + 1`), que repete ids depois de uma remoção. Um dos testes passa a falhar, e a tarefa do agente é descobrir e corrigir isso.

## Testes

```bash
npm test
```

São 19 testes que cobrem as regras de segurança, o carregamento das skills e o loop do agente. Os testes do loop usam um modelo falso, que devolve respostas pré-definidas, então não gastam a cota da API.

## Estrutura

```
src/
  cli.js           interface no terminal
  agent.js         loop do agente
  tools/index.js   as ferramentas
  skills.js        leitura dos SKILL.md
  policy.js        regras de segurança
  approval.js      aprovação e diff
  audit.js         logs
  providers.js     Gemini e Ollama
skills/            os três manuais
test/              testes do agente
exemplo/           projeto usado na demonstração
scripts/           preparação da demonstração
apresentacao/      esquema visual
```

## Limitações

- A cota gratuita do Gemini é pequena e o modelo às vezes fica sobrecarregado. Quando a API devolve erro 429 ou 503, o agente espera e tenta de novo, mas algumas tarefas podem demorar.
- `escrever_arquivo` reescreve o arquivo inteiro. Fica fácil de revisar pelo diff, mas gasta mais tokens em arquivos grandes.
- O bloqueio de comandos é feito por padrões de texto. Ele cobre os casos perigosos mais comuns, mas não substitui um sandbox de verdade.
