// Aprovação humana (human-in-the-loop) para operações sensíveis.
// O agente descreve a ação (incluindo diff quando é escrita de arquivo) e só
// prossegue se a pessoa responder "s". Negar devolve ao LLM uma mensagem clara,
// e ele precisa seguir sem executar a ação.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const C = {
  amarelo: (s) => `\x1b[33m${s}\x1b[0m`,
  vermelho: (s) => `\x1b[31m${s}\x1b[0m`,
  verde: (s) => `\x1b[32m${s}\x1b[0m`,
  cinza: (s) => `\x1b[90m${s}\x1b[0m`,
  negrito: (s) => `\x1b[1m${s}\x1b[0m`,
};

/** Gera um diff unificado entre dois textos usando `git diff --no-index` (sem depender de libs). */
export function gerarDiff(nomeArquivo, antigo, novo) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "agente-diff-"));
  const a = path.join(tmp, "a");
  const b = path.join(tmp, "b");
  try {
    fs.writeFileSync(a, antigo ?? "", "utf8");
    fs.writeFileSync(b, novo ?? "", "utf8");
    const r = spawnSync("git", ["diff", "--no-index", "--color=always", "--", a, b], { encoding: "utf8" });
    if (r.error) throw r.error;
    let saida = (r.stdout || "")
      .split("\n")
      .filter((l) => !/^(diff --git|index |\x1b\[\d*m?(diff --git|index ))/.test(l))
      .join("\n")
      .replaceAll(a.replace(/\\/g, "/"), nomeArquivo)
      .replaceAll(a, nomeArquivo)
      .replaceAll(b.replace(/\\/g, "/"), nomeArquivo)
      .replaceAll(b, nomeArquivo);
    return saida.trim() || "(sem diferenças)";
  } catch {
    return `--- ${nomeArquivo} (anterior)\n${antigo ?? "(arquivo novo)"}\n+++ ${nomeArquivo} (proposto)\n${novo}`;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/**
 * Cria um aprovador interativo. `perguntar(texto) -> Promise<string>` é injetado
 * (normalmente readline), para que a mesma interface sirva ao chat e às aprovações.
 * Retorna uma função assíncrona `aprovar(acao) -> boolean`.
 * acao = { ferramenta, titulo, detalhes }
 */
export function criarAprovadorInterativo(perguntar, { saida = process.stdout } = {}) {
  return async function aprovar(acao) {
    const linha = "─".repeat(70);
    saida.write(`\n${C.amarelo(linha)}\n`);
    saida.write(`${C.amarelo("⚠  APROVAÇÃO NECESSÁRIA")}  ${C.cinza(`(ferramenta: ${acao.ferramenta})`)}\n`);
    saida.write(`${C.negrito(acao.titulo)}\n`);
    if (acao.detalhes) saida.write(`${C.cinza(linha)}\n${acao.detalhes}\n`);
    saida.write(`${C.amarelo(linha)}\n`);
    const resposta = (await perguntar(`Aprovar esta ação? [s/N] `)).trim().toLowerCase();
    const ok = resposta === "s" || resposta === "sim" || resposta === "y";
    saida.write(ok ? C.verde("✔ aprovado pelo usuário\n") : C.vermelho("✖ negado pelo usuário\n"));
    return ok;
  };
}

/** Aprovador que aceita tudo: só para testes automatizados ou uso consciente (--aprovar-tudo). */
export const aprovadorAutomatico = async () => true;
