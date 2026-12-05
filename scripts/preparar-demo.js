// Prepara o workspace da demonstração: copia o projeto exemplo (Gastos CLI),
// inicia um repositório git com commit inicial e injeta um bug conhecido,
// commitado como se fosse uma "refatoração". O agente deve achar e corrigir.
//   node scripts/preparar-demo.js [destino] [--sem-bug]
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ORIGEM = path.join(RAIZ, "exemplo", "gastos-cli");
const posicionais = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const DESTINO = posicionais[0] ? path.resolve(posicionais[0]) : path.join(RAIZ, "workspace");
const semBug = process.argv.includes("--sem-bug");

const git = (...args) => execFileSync("git", args, { cwd: DESTINO, stdio: "pipe", encoding: "utf8" });

fs.rmSync(DESTINO, { recursive: true, force: true });
fs.mkdirSync(DESTINO, { recursive: true });
for (const f of fs.readdirSync(ORIGEM)) fs.copyFileSync(path.join(ORIGEM, f), path.join(DESTINO, f));
fs.writeFileSync(path.join(DESTINO, ".gitignore"), "gastos.json\n*.csv\n", "utf8");

git("init", "-q", "-b", "main");
git("config", "user.name", "Demo");
git("config", "user.email", "demo@example.com");
git("add", "-A");
git("commit", "-q", "-m", "feat: gastos cli com testes");

if (!semBug) {
  const arq = path.join(DESTINO, "expenses.js");
  const original = fs.readFileSync(arq, "utf8");
  // O exemplo pode estar com CRLF: compara e substitui independentemente do fim de linha.
  const eol = original.includes("\r\n") ? "\r\n" : "\n";
  const trechoOriginal = [
    "  const maxId = expenses.reduce((max, item) => {",
    "    const id = Number(item.id);",
    "    return Number.isFinite(id) && id > max ? id : max;",
    "  }, 0);",
    "  return maxId + 1;",
  ].join(eol);
  const trechoComBug = [
    "  // Simplificação: o próximo id é sempre o tamanho atual da lista + 1.",
    "  return expenses.length + 1;",
  ].join(eol);
  if (!original.includes(trechoOriginal)) throw new Error("Trecho de getNextId não encontrado; o exemplo foi alterado?");
  fs.writeFileSync(arq, original.replace(trechoOriginal, trechoComBug), "utf8");
  git("add", "-A");
  git("commit", "-q", "-m", "refactor: simplifica getNextId");
}

console.log(`Workspace pronto em ${DESTINO}${semBug ? " (sem bug)" : " (bug injetado em expenses.js → getNextId)"}`);
console.log(git("log", "--oneline"));
