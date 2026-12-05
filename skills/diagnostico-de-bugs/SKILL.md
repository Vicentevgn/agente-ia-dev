---
name: diagnostico-de-bugs
description: Método para reproduzir, localizar e corrigir um bug com a menor mudança possível, validando com a suíte de testes antes e depois.
---

# Skill: diagnóstico e correção de bugs

Siga estas etapas, nesta ordem. Não pule a reprodução.

## 1. Reproduzir
- Rode `executar_testes` antes de mexer em qualquer coisa. Anote quais testes falham e a mensagem exata (esperado vs. obtido).
- Se nenhum teste falhar, tente reproduzir o relato do usuário com `executar_comando` (ex.: rodar a CLI com os argumentos que ele descreveu). Se não conseguir reproduzir, diga isso e pergunte por mais detalhes em vez de alterar código.

## 2. Localizar
- Use `buscar_no_codigo` com o nome da função, da mensagem de erro ou do campo envolvido; depois `ler_arquivo` nos trechos encontrados.
- Leia também o teste que falha: ele diz qual comportamento é esperado.
- Formule a causa em uma frase ("o id é calculado por `length + 1`, então reaproveita ids após remoção"). Só avance quando tiver essa frase.

## 3. Corrigir
- Faça a menor alteração que corrige a causa, sem refatorações oportunistas e sem mudar comportamento não relacionado.
- Mantenha o estilo do projeto (aspas, ponto e vírgula, idioma dos comentários).
- Ao usar `escrever_arquivo`, envie o arquivo completo e um `resumo` que descreve a causa e a correção.
- Se a correção exigir mudar um teste, explique por que o teste estava errado; nunca "corrija" apagando a asserção.

## 4. Validar
- Rode `executar_testes` novamente. Todos os testes que passavam antes devem continuar passando.
- Se algo novo quebrar, volte à etapa 2 em vez de empilhar remendos.

## 5. Encerrar
- Se o projeto for um repositório git e os testes passarem, ofereça o commit via `git_commit` com mensagem no formato `fix: <o que foi corrigido>`.
- Resumo final: causa raiz, arquivos alterados, resultado dos testes (quantos passam/falham).
