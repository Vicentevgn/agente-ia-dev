---
name: geracao-de-testes
description: Como escrever testes automatizados para projetos Node.js usando node:test e node:assert, cobrindo casos felizes, limites e erros, e verificando que a suíte passa.
---

# Skill: geração de testes automatizados (Node.js)

## Antes de escrever
1. Leia o módulo alvo inteiro com `ler_arquivo` e liste as funções exportadas (`module.exports` ou `export`).
2. Veja se já existe um arquivo de testes (`test.js`, `*.test.js`, pasta `test/`) e siga o mesmo estilo e o mesmo runner. Não introduza Jest/Mocha se o projeto usa `node:test`.
3. Identifique efeitos colaterais (arquivos, `process.cwd()`, data atual) para isolá-los: use arquivos temporários com nome próprio e limpe-os em `beforeEach`/`afterEach`.

## Como escrever
- Runner: `const test = require('node:test'); const assert = require('node:assert/strict');` (ou `import` se o projeto for ESM).
- Um `test()` por comportamento, com nome em português no formato `modulo: o que é esperado`.
- Para cada função pública cubra: (a) caso feliz; (b) limites (vazio, zero, negativo, um elemento, acento/unicode); (c) erros esperados com `assert.throws(fn, /trecho da mensagem/)`.
- Não teste detalhes de implementação privados; teste a interface pública.
- Não duplique testes que já existem; complemente-os.
- Dados de teste pequenos e literais; sem dependências externas.

## Depois de escrever
- Rode `executar_testes` (ou só o arquivo novo). Se um teste novo falhar porque encontrou um bug real, NÃO ajuste o teste para passar: relate o bug ao usuário e pergunte se deve corrigi-lo.
- Resumo final: arquivo criado, número de testes, o que ficou coberto e o que ficou de fora.
