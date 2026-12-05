// Trilha de auditoria: cada chamada ao LLM, cada ferramenta e cada decisão humana
// vira uma linha JSON em logs/sessao-<timestamp>.jsonl.
import fs from "node:fs";
import path from "node:path";

export function criarAuditoria(dirLogs) {
  fs.mkdirSync(dirLogs, { recursive: true });
  const nome = `sessao-${new Date().toISOString().replace(/[:.]/g, "-")}.jsonl`;
  const arquivo = path.join(dirLogs, nome);
  return {
    arquivo,
    registrar(tipo, dados = {}) {
      const linha = JSON.stringify({ ts: new Date().toISOString(), tipo, ...dados });
      fs.appendFileSync(arquivo, linha + "\n", "utf8");
    },
  };
}

export const auditoriaNula = { arquivo: null, registrar() {} };
