// Modelo de linguagem falso: devolve respostas roteirizadas. Permite testar o loop
// do agente, a política e a aprovação humana sem gastar cota de API.
import { AIMessage } from "@langchain/core/messages";

export function chamada(name, args, id = `${name}-${Math.random().toString(36).slice(2, 8)}`) {
  return { name, args, id, type: "tool_call" };
}

export function criarModeloFalso(roteiro) {
  const fila = roteiro.map((r) =>
    r instanceof AIMessage ? r : new AIMessage({ content: r.texto ?? "", tool_calls: r.tool_calls ?? [] })
  );
  const recebidas = [];
  return {
    recebidas,
    bindTools() {
      return {
        invoke: async (mensagens) => {
          recebidas.push(mensagens.map((m) => m));
          if (fila.length === 0) return new AIMessage({ content: "fim (roteiro esgotado)" });
          return fila.shift();
        },
      };
    },
  };
}
