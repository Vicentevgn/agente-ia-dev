// Loop do agente (padrão tool-calling / ReAct):
//   1. envia histórico + ferramentas ao LLM;
//   2. se o LLM responder com chamadas de ferramenta, executa cada uma (passando
//      pela política e pela aprovação humana) e devolve os resultados como ToolMessage;
//   3. repete até o LLM responder só com texto ou atingir o limite de passos.
// O LLM decide sozinho quais ferramentas usar e em que ordem; este código não tem
// nenhum fluxo fixo por tipo de tarefa.
import { AIMessage, HumanMessage, SystemMessage, ToolMessage } from "@langchain/core/messages";
import { LIMITES } from "./policy.js";
import { descreverSkills } from "./skills.js";

export function montarSystemPrompt({ workspace, dirSkills }) {
  return `Você é um agente de engenharia de software que trabalha de forma autônoma dentro do projeto em "${workspace}".
Você ajuda com diagnóstico e correção de bugs, geração de testes, revisão de código e pequenas evoluções, usando as ferramentas disponíveis.

Como trabalhar:
1. Investigue antes de agir: liste arquivos, leia o código relevante, busque por símbolos e rode os testes para reproduzir o problema. Nunca chute o conteúdo de um arquivo que não leu.
2. Faça a menor mudança que resolve a tarefa. Preserve estilo, idioma (pt-BR) e o que não precisa mudar. Ao reescrever um arquivo, envie o conteúdo COMPLETO.
3. Depois de qualquer alteração, rode os testes de novo e confirme o resultado antes de concluir.
4. Quando a tarefa corresponder a uma skill listada abaixo, chame carregar_skill com o nome dela ANTES de começar, e siga as instruções da skill.
5. Operações sensíveis (escrever arquivo, comandos que alteram estado, commit) passam por aprovação humana. Se o usuário negar, NÃO repita a ação: explique o que faria e pergunte como prosseguir. Comandos destrutivos são bloqueados pela política; não tente contorná-los.
6. Nunca faça git push, nunca apague diretórios, nunca saia do diretório do projeto.
7. Ao terminar, responda em português com um resumo curto: o que encontrou, o que mudou (arquivos) e o resultado dos testes. Se não concluiu, diga exatamente o que falta.

Skills disponíveis (carregue com carregar_skill):
${descreverSkills(dirSkills)}`;
}

function textoDe(conteudo) {
  if (typeof conteudo === "string") return conteudo;
  if (Array.isArray(conteudo)) return conteudo.map((b) => (typeof b === "string" ? b : b?.text ?? "")).join("");
  return String(conteudo ?? "");
}

function esperar(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function atrasoSugerido(err, tentativa) {
  const msg = String(err?.message ?? err);
  const m = msg.match(/retry(?:Delay)?["\s:]*(?:in\s*)?([\d.]+)\s*s/i);
  if (m) return Math.min(90000, Math.ceil(parseFloat(m[1]) * 1000) + 1000);
  return Math.min(60000, 5000 * 2 ** tentativa);
}

function ehTransitorio(err) {
  const msg = String(err?.message ?? err);
  return /429|503|RESOURCE_EXHAUSTED|UNAVAILABLE|overloaded|high demand|rate limit|ECONNRESET|fetch failed/i.test(msg);
}

/**
 * Executa uma tarefa até o fim.
 * @param {object} p
 * @param {object} p.modelo        chat model LangChain (precisa de bindTools/invoke)
 * @param {Array}  p.tools         ferramentas LangChain
 * @param {string} p.tarefa        pedido do usuário
 * @param {Array}  [p.historico]   mensagens de turnos anteriores (sem SystemMessage)
 * @param {string} p.systemPrompt
 * @param {function} [p.onEvento]  callback ({tipo, ...}) para a interface
 * @param {object} [p.auditoria]
 * @param {number} [p.maxPassos]
 * @returns {{resposta: string, mensagens: Array, passos: number, chamadas: number}}
 */
export async function executarAgente({
  modelo,
  tools,
  tarefa,
  historico = [],
  systemPrompt,
  onEvento = () => {},
  auditoria = { registrar() {} },
  maxPassos = LIMITES.maxPassos,
}) {
  const modeloComTools = modelo.bindTools(tools);
  const porNome = new Map(tools.map((t) => [t.name, t]));
  const mensagens = [new SystemMessage(systemPrompt), ...historico, new HumanMessage(tarefa)];
  let chamadas = 0;

  for (let passo = 1; passo <= maxPassos; passo++) {
    let resposta;
    for (let tentativa = 0; ; tentativa++) {
      try {
        resposta = await modeloComTools.invoke(mensagens);
        break;
      } catch (err) {
        if (tentativa < 4 && ehTransitorio(err)) {
          const ms = atrasoSugerido(err, tentativa);
          onEvento({ tipo: "espera", ms, erro: String(err.message ?? err).slice(0, 200) });
          auditoria.registrar("llm_retry", { passo, tentativa, ms });
          await esperar(ms);
          continue;
        }
        throw err;
      }
    }
    mensagens.push(resposta);
    const toolCalls = resposta.tool_calls ?? [];
    const texto = textoDe(resposta.content);
    auditoria.registrar("llm", { passo, ferramentas: toolCalls.map((c) => c.name), texto: texto.slice(0, 500) });

    if (toolCalls.length === 0) {
      onEvento({ tipo: "resposta", texto, passo });
      auditoria.registrar("fim", { passos: passo, chamadas });
      return { resposta: texto, mensagens: mensagens.slice(1), passos: passo, chamadas };
    }
    if (texto.trim()) onEvento({ tipo: "pensamento", texto, passo });

    for (const call of toolCalls) {
      chamadas++;
      const ferramenta = porNome.get(call.name);
      onEvento({ tipo: "tool_inicio", nome: call.name, args: call.args, passo });
      const inicio = Date.now();
      let saida;
      if (!ferramenta) {
        saida = `Ferramenta desconhecida: "${call.name}". Disponíveis: ${[...porNome.keys()].join(", ")}.`;
      } else {
        try {
          const r = await ferramenta.invoke(call.args ?? {});
          saida = typeof r === "string" ? r : JSON.stringify(r);
        } catch (err) {
          saida = `Erro ao executar ${call.name}: ${err.message ?? err}`;
        }
      }
      onEvento({ tipo: "tool_fim", nome: call.name, saida, duracaoMs: Date.now() - inicio, passo });
      auditoria.registrar("tool_resultado", { ferramenta: call.name, args: call.args, duracaoMs: Date.now() - inicio, resumo: saida.slice(0, 300) });
      mensagens.push(new ToolMessage({ content: saida, tool_call_id: call.id ?? `${call.name}-${chamadas}`, name: call.name }));
    }
  }

  const aviso = `Limite de ${maxPassos} passos atingido sem conclusão. Peça para continuar ou reduza a tarefa.`;
  auditoria.registrar("limite", { maxPassos, chamadas });
  mensagens.push(new AIMessage(aviso));
  onEvento({ tipo: "resposta", texto: aviso, passo: maxPassos });
  return { resposta: aviso, mensagens: mensagens.slice(1), passos: maxPassos, chamadas };
}
