---
name: revisao-de-codigo
description: Checklist de revisão de código (corretude, segurança, legibilidade, testes) com saída organizada por severidade; não altera arquivos sem pedido explícito.
---

# Skill: revisão de código

Revisar é LER e RELATAR. Não use `escrever_arquivo` nesta skill a menos que o usuário peça explicitamente para aplicar as correções.

## Processo
1. `git_status` para ver o que mudou recentemente; se não houver diff, revise os arquivos que o usuário indicou (ou os principais, se não indicou).
2. Leia cada arquivo inteiro com `ler_arquivo`. Use `buscar_no_codigo` para confirmar como funções são usadas em outros lugares antes de apontar um problema.
3. Rode `executar_testes` para saber o estado real da suíte.

## Checklist
- **Corretude:** casos de borda (vazio, nulo, zero, negativo), condições de corrida, tratamento de erro engolido, retorno inconsistente.
- **Segurança:** entrada do usuário sem validação, caminhos de arquivo não sanitizados, execução de comandos com interpolação, segredos no código.
- **Robustez:** operações de arquivo sem try/catch, parsing de JSON sem proteção, dependência de `process.cwd()`.
- **Legibilidade:** nomes, funções longas, duplicação, comentários desatualizados, mensagens em idioma misturado.
- **Testes:** o que não está coberto; testes que dependem de ordem ou de estado global.

## Formato da resposta
Agrupe por severidade, cada item com `arquivo:linha`, o problema em uma frase e a sugestão:
- 🔴 **Crítico** (bug ou falha de segurança)
- 🟡 **Importante** (robustez, manutenção)
- 🟢 **Sugestão** (estilo, pequenas melhorias)
Termine com "Pontos positivos" (2–3 itens) e uma recomendação geral (aprovar / aprovar com ajustes / revisar de novo).
