#!/usr/bin/env node
// Interface de linha de comando do agente.
//   node src/cli.js [--workspace DIR] [--provider gemini|ollama] [--model NOME] [--aprovar-tudo] [tarefa...]
// Sem tarefa, abre um chat interativo (o histórico é mantido entre as mensagens).
import path from "node:path";
import readline from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { executarAgente, montarSystemPrompt } from "./agent.js";
import { criarTools } from "./tools/index.js";
import { criarAprovadorInterativo, aprovadorAutomatico } from "./approval.js";
import { criarAuditoria } from "./audit.js";
import { carregarEnv, criarModelo } from "./providers.js";
import { listarSkills } from "./skills.js";
import { LIMITES } from "./policy.js";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const C = {
  azul: (s) => `\x1b[36m${s}\x1b[0m`,
  cinza: (s) => `\x1b[90m${s}\x1b[0m`,
  verde: (s) => `\x1b[32m${s}\x1b[0m`,
  roxo: (s) => `\x1b[35m${s}\x1b[0m`,
  amarelo: (s) => `\x1b[33m${s}\x1b[0m`,
  negrito: (s) => `\x1b[1m${s}\x1b[0m`,
};

function lerArgs(argv) {
  const opts = { workspace: path.join(RAIZ, "workspace"), aprovarTudo: false, maxPassos: LIMITES.maxPassos, tarefa: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--workspace" || a === "-w") opts.workspace = path.resolve(argv[++i]);
    else if (a === "--provider" || a === "-p") opts.provider = argv[++i];
    else if (a === "--model" || a === "-m") opts.model = argv[++i];
    else if (a === "--max-passos") opts.maxPassos = Number(argv[++i]);
    else if (a === "--aprovar-tudo") opts.aprovarTudo = true;
    else if (a === "--help" || a === "-h") {
      console.log(`Uso: node src/cli.js [opções] [tarefa]
  --workspace, -w DIR   projeto onde o agente trabalha (padrão: ./workspace)
  --provider, -p NOME   gemini (padrão) ou ollama
  --model, -m NOME      modelo do provedor
  --max-passos N        limite de iterações do agente (padrão ${LIMITES.maxPassos})
  --aprovar-tudo        NÃO pede aprovação humana (apenas para testes; comandos destrutivos continuam bloqueados)
Sem tarefa, abre o chat interativo. Comandos do chat: /skills, /tools, /sair`);
      process.exit(0);
    } else opts.tarefa.push(a);
  }
  return opts;
}

function resumir(s, n = 400) {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? t.slice(0, n) + "…" : t;
}

function criarExibidor() {
  return (ev) => {
    switch (ev.tipo) {
      case "pensamento":
        console.log(C.cinza(`\n💭 ${resumir(ev.texto, 600)}`));
        break;
      case "tool_inicio":
        console.log(`\n${C.azul("🔧 " + ev.nome)} ${C.cinza(JSON.stringify(ev.args).slice(0, 300))}`);
        break;
      case "tool_fim":
        console.log(C.cinza(`   ↳ ${resumir(ev.saida, 300)}  (${ev.duracaoMs} ms)`));
        break;
      case "espera":
        console.log(C.amarelo(`⏳ limite da API; aguardando ${Math.round(ev.ms / 1000)} s… ${C.cinza(ev.erro)}`));
        break;
      case "resposta":
        console.log(`\n${C.verde("🤖 Agente:")}\n${ev.texto}\n`);
        break;
    }
  };
}

async function main() {
  carregarEnv(RAIZ);
  const opts = lerArgs(process.argv.slice(2));
  const dirSkills = path.join(RAIZ, "skills");
  const auditoria = criarAuditoria(path.join(RAIZ, "logs"));
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const perguntar = (q) => rl.question(q);
  const aprovar = opts.aprovarTudo ? aprovadorAutomatico : criarAprovadorInterativo(perguntar);

  const { nome, modelo } = criarModelo({ provider: opts.provider, model: opts.model });
  const tools = criarTools({ workspace: opts.workspace, dirSkills, aprovar, auditoria });
  const systemPrompt = montarSystemPrompt({ workspace: opts.workspace, dirSkills });
  const onEvento = criarExibidor();

  console.log(C.negrito("Agente de desenvolvimento") + C.cinza(`  modelo=${nome}  workspace=${opts.workspace}`));
  console.log(C.cinza(`ferramentas: ${tools.map((t) => t.name).join(", ")}`));
  console.log(C.cinza(`skills: ${listarSkills(dirSkills).map((s) => s.nome).join(", ") || "(nenhuma)"}`));
  console.log(C.cinza(`auditoria: ${auditoria.arquivo}`));
  if (opts.aprovarTudo) console.log(C.amarelo("ATENÇÃO: --aprovar-tudo ativo; operações sensíveis não pedirão confirmação."));
  auditoria.registrar("inicio", { modelo: nome, workspace: opts.workspace, aprovarTudo: opts.aprovarTudo });

  let historico = [];
  const rodar = async (tarefa) => {
    auditoria.registrar("tarefa", { tarefa });
    try {
      const r = await executarAgente({ modelo, tools, tarefa, historico, systemPrompt, onEvento, auditoria, maxPassos: opts.maxPassos });
      historico = r.mensagens;
      console.log(C.cinza(`(${r.passos} passos, ${r.chamadas} chamadas de ferramenta)`));
    } catch (err) {
      console.error(C.amarelo(`Erro: ${err.message ?? err}`));
      auditoria.registrar("erro", { erro: String(err.message ?? err) });
    }
  };

  if (opts.tarefa.length) {
    await rodar(opts.tarefa.join(" "));
    rl.close();
    return;
  }

  console.log(C.cinza("Chat interativo. Digite a tarefa, ou /skills, /tools, /sair.\n"));
  for (;;) {
    const linha = (await rl.question(C.roxo("você> "))).trim();
    if (!linha) continue;
    if (linha === "/sair" || linha === "/exit") break;
    if (linha === "/skills") {
      for (const s of listarSkills(dirSkills)) console.log(`- ${s.nome}: ${s.descricao}`);
      continue;
    }
    if (linha === "/tools") {
      for (const t of tools) console.log(`- ${t.name}: ${t.description}`);
      continue;
    }
    if (linha === "/limpar") {
      historico = [];
      console.log(C.cinza("histórico limpo"));
      continue;
    }
    await rodar(linha);
  }
  rl.close();
}

main().catch((err) => {
  console.error(`[31mErro:[0m ${err.message ?? err}`);
  if (process.env.DEBUG) console.error(err);
  process.exit(1);
});
