// Ferramentas (Tools) do agente. Cada uma é um `tool()` do LangChain com schema zod:
// o LLM vê nome, descrição e parâmetros, e decide sozinho qual chamar.
// `ctx` = { workspace, dirSkills, aprovar, auditoria }
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { tool } from "@langchain/core/tools";
import { z } from "zod";
import {
  LIMITES,
  PASTAS_IGNORADAS,
  classificarComando,
  resolverCaminhoSeguro,
  truncar,
} from "../policy.js";
import { carregarSkill, listarSkills } from "../skills.js";
import { gerarDiff } from "../approval.js";

function* percorrer(dir, raiz, profundidade = 0) {
  if (profundidade > 8) return;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (PASTAS_IGNORADAS.has(ent.name)) continue;
    const abs = path.join(dir, ent.name);
    const rel = path.relative(raiz, abs).split(path.sep).join("/");
    if (ent.isDirectory()) {
      yield rel + "/";
      yield* percorrer(abs, raiz, profundidade + 1);
    } else {
      yield rel;
    }
  }
}

// Executa um programa diretamente (sem shell): usado para o git, evitando problemas de aspas.
function executarPrograma(programa, args, cwd, timeoutMs = LIMITES.timeoutComandoMs) {
  return executarProcesso(() => spawn(programa, args, { cwd, windowsHide: true, env: ambienteFilho() }), timeoutMs);
}

// Executa um comando de shell (string). `shell: true` deixa o Node montar a linha de comando
// do cmd.exe/sh preservando as aspas internas (ex.: git commit -m "mensagem com espaços").
function executarShell(comando, cwd, timeoutMs = LIMITES.timeoutComandoMs) {
  return executarProcesso(() => spawn(comando, { cwd, shell: true, windowsHide: true, env: ambienteFilho() }), timeoutMs);
}

function ambienteFilho() {
  // Sem variáveis do test runner, para que o agente possa ser testado por node:test
  // sem que o `node --test` filho seja tratado como execução recursiva.
  const env = { ...process.env, FORCE_COLOR: "0", NO_COLOR: "1" };
  delete env.NODE_TEST_CONTEXT;
  return env;
}

function executarProcesso(iniciar, timeoutMs) {
  return new Promise((resolve) => {
    const inicio = Date.now();
    const proc = iniciar();
    let stdout = "";
    let stderr = "";
    let estourou = false;
    const timer = setTimeout(() => {
      estourou = true;
      proc.kill();
    }, timeoutMs);
    proc.stdout.on("data", (d) => (stdout += d));
    proc.stderr.on("data", (d) => (stderr += d));
    proc.on("close", (codigo) => {
      clearTimeout(timer);
      resolve({ codigo, stdout, stderr, estourou, duracaoMs: Date.now() - inicio });
    });
    proc.on("error", (err) => {
      clearTimeout(timer);
      resolve({ codigo: -1, stdout, stderr: stderr + String(err), estourou, duracaoMs: Date.now() - inicio });
    });
  });
}

function formatarResultado(r) {
  const partes = [`[exit code: ${r.codigo}${r.estourou ? " — TEMPO ESGOTADO" : ""}, ${r.duracaoMs} ms]`];
  if (r.stdout.trim()) partes.push("stdout:\n" + r.stdout.trim());
  if (r.stderr.trim()) partes.push("stderr:\n" + r.stderr.trim());
  return truncar(partes.join("\n"));
}

function ehRepoGit(workspace) {
  return fs.existsSync(path.join(workspace, ".git"));
}

export function criarTools(ctx) {
  const { workspace, dirSkills, aprovar, auditoria } = ctx;

  const listar_arquivos = tool(
    async ({ diretorio }) => {
      const dir = resolverCaminhoSeguro(workspace, diretorio || ".");
      if (!fs.existsSync(dir)) return `Diretório não existe: ${diretorio}`;
      const itens = [];
      for (const rel of percorrer(dir, workspace)) {
        itens.push(rel);
        if (itens.length >= LIMITES.maxArquivosListagem) {
          itens.push(`... (listagem limitada a ${LIMITES.maxArquivosListagem} itens)`);
          break;
        }
      }
      return itens.length ? itens.join("\n") : "(diretório vazio)";
    },
    {
      name: "listar_arquivos",
      description: "Lista recursivamente os arquivos do projeto (ignora node_modules e .git). Use primeiro para conhecer a estrutura.",
      schema: z.object({ diretorio: z.string().optional().describe("Subdiretório relativo ao projeto. Padrão: raiz.") }),
    }
  );

  const ler_arquivo = tool(
    async ({ caminho, linha_inicial, linha_final }) => {
      const abs = resolverCaminhoSeguro(workspace, caminho);
      if (!fs.existsSync(abs)) return `Arquivo não encontrado: ${caminho}`;
      if (fs.statSync(abs).isDirectory()) return `"${caminho}" é um diretório; use listar_arquivos.`;
      const linhas = fs.readFileSync(abs, "utf8").split(/\r?\n/);
      const ini = Math.max(1, linha_inicial || 1);
      const fim = Math.min(linhas.length, linha_final || linhas.length);
      const corpo = linhas.slice(ini - 1, fim).map((l, i) => `${String(ini + i).padStart(4)}| ${l}`).join("\n");
      return truncar(`${caminho} (${linhas.length} linhas, mostrando ${ini}-${fim})\n${corpo}`);
    },
    {
      name: "ler_arquivo",
      description: "Lê um arquivo do projeto com números de linha. Opcionalmente um intervalo de linhas.",
      schema: z.object({
        caminho: z.string().describe("Caminho relativo ao projeto, ex.: src/app.js"),
        linha_inicial: z.number().optional().describe("Primeira linha (1-based)"),
        linha_final: z.number().optional().describe("Última linha"),
      }),
    }
  );

  const buscar_no_codigo = tool(
    async ({ padrao, extensao }) => {
      let re;
      try {
        re = new RegExp(padrao, "i");
      } catch (e) {
        return `Expressão regular inválida: ${e.message}`;
      }
      const resultados = [];
      for (const rel of percorrer(workspace, workspace)) {
        if (rel.endsWith("/")) continue;
        if (extensao && !rel.endsWith(extensao.startsWith(".") ? extensao : "." + extensao)) continue;
        const abs = path.join(workspace, rel);
        if (fs.statSync(abs).size > 2_000_000) continue;
        const linhas = fs.readFileSync(abs, "utf8").split(/\r?\n/);
        linhas.forEach((l, i) => {
          if (re.test(l)) resultados.push(`${rel}:${i + 1}: ${l.trim()}`);
        });
        if (resultados.length >= LIMITES.maxResultadosBusca) break;
      }
      return resultados.length ? truncar(resultados.slice(0, LIMITES.maxResultadosBusca).join("\n")) : `Nenhuma ocorrência de /${padrao}/.`;
    },
    {
      name: "buscar_no_codigo",
      description: "Busca uma expressão regular em todos os arquivos do projeto e devolve arquivo:linha: trecho. Útil para localizar funções, mensagens de erro e usos.",
      schema: z.object({
        padrao: z.string().describe("Expressão regular (sem barras), ex.: getNextId|nextId"),
        extensao: z.string().optional().describe("Filtrar por extensão, ex.: js"),
      }),
    }
  );

  const executar_testes = tool(
    async ({ arquivo }) => {
      let comando;
      const pkgPath = path.join(workspace, "package.json");
      if (arquivo) {
        resolverCaminhoSeguro(workspace, arquivo);
        comando = `node --test ${arquivo}`;
      } else if (fs.existsSync(pkgPath) && JSON.parse(fs.readFileSync(pkgPath, "utf8")).scripts?.test) {
        comando = "npm test";
      } else {
        comando = "node --test";
      }
      const r = await executarShell(comando, workspace);
      auditoria.registrar("tool", { ferramenta: "executar_testes", comando, codigo: r.codigo, duracaoMs: r.duracaoMs });
      return `Comando: ${comando}\n${formatarResultado(r)}`;
    },
    {
      name: "executar_testes",
      description: "Executa a suíte de testes do projeto (npm test, ou node --test) e devolve a saída com código de saída. Use para reproduzir bugs e para validar correções.",
      schema: z.object({ arquivo: z.string().optional().describe("Rodar só um arquivo de teste específico, ex.: test.js") }),
    }
  );

  const executar_comando = tool(
    async ({ comando, justificativa }) => {
      const cls = classificarComando(comando);
      auditoria.registrar("politica", { ferramenta: "executar_comando", comando, nivel: cls.nivel, motivo: cls.motivo });
      if (cls.nivel === "bloqueada") {
        return `BLOQUEADO pela política de segurança (${cls.motivo}). Este comando nunca é executado, mesmo com aprovação. Explique ao usuário e proponha alternativa segura.`;
      }
      if (cls.nivel === "sensivel") {
        const ok = await aprovar({
          ferramenta: "executar_comando",
          titulo: `Executar comando no projeto: ${comando}`,
          detalhes: `Justificativa do agente: ${justificativa || "(não informada)"}\nDiretório: ${workspace}`,
        });
        auditoria.registrar("aprovacao", { ferramenta: "executar_comando", comando, aprovado: ok });
        if (!ok) return "Operação NEGADA pelo usuário. Não execute este comando novamente; explique o que faria e siga sem ele.";
      }
      const r = await executarShell(comando, workspace);
      auditoria.registrar("tool", { ferramenta: "executar_comando", comando, codigo: r.codigo, duracaoMs: r.duracaoMs });
      return formatarResultado(r);
    },
    {
      name: "executar_comando",
      description:
        "Executa um comando de shell dentro do diretório do projeto. Comandos de leitura (git status, ls, node --test) rodam direto; comandos que alteram estado (npm install, node script.js que grava arquivos) exigem aprovação humana; comandos destrutivos (rm -rf, git push, formatar) são sempre bloqueados.",
      schema: z.object({
        comando: z.string().describe("Comando completo, ex.: npm install --save-dev zod"),
        justificativa: z.string().describe("Por que o comando é necessário (mostrado ao usuário na aprovação)"),
      }),
    }
  );

  const escrever_arquivo = tool(
    async ({ caminho, conteudo, resumo }) => {
      const abs = resolverCaminhoSeguro(workspace, caminho);
      const existe = fs.existsSync(abs);
      const antigo = existe ? fs.readFileSync(abs, "utf8") : "";
      if (existe && antigo === conteudo) return `Nenhuma alteração: o conteúdo de ${caminho} já é idêntico.`;
      const diff = gerarDiff(caminho, antigo, conteudo);
      const ok = await aprovar({
        ferramenta: "escrever_arquivo",
        titulo: `${existe ? "Modificar" : "Criar"} arquivo ${caminho} — ${resumo}`,
        detalhes: diff,
      });
      auditoria.registrar("aprovacao", { ferramenta: "escrever_arquivo", caminho, aprovado: ok, bytes: conteudo.length });
      if (!ok) return `Operação NEGADA pelo usuário: ${caminho} não foi alterado. Não tente escrever de novo o mesmo conteúdo; explique a proposta ou pergunte como prosseguir.`;
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, conteudo, "utf8");
      return `${existe ? "Arquivo atualizado" : "Arquivo criado"}: ${caminho} (${conteudo.split(/\r?\n/).length} linhas).`;
    },
    {
      name: "escrever_arquivo",
      description:
        "Cria ou sobrescreve um arquivo do projeto com o conteúdo COMPLETO informado. Exige aprovação humana: o usuário verá o diff antes. Leia o arquivo antes de reescrevê-lo e mantenha tudo que não precisa mudar.",
      schema: z.object({
        caminho: z.string().describe("Caminho relativo ao projeto"),
        conteudo: z.string().describe("Conteúdo completo do arquivo após a alteração"),
        resumo: z.string().describe("Uma frase explicando a mudança (mostrada ao usuário)"),
      }),
    }
  );

  const git_status = tool(
    async ({ incluir_diff }) => {
      if (!ehRepoGit(workspace)) return "O projeto não é um repositório git.";
      const s = await executarPrograma("git", ["status", "--short"], workspace);
      const d = incluir_diff === false ? { stdout: "(omitido)" } : await executarPrograma("git", ["diff"], workspace);
      const l = await executarPrograma("git", ["log", "--oneline", "-n", "5"], workspace);
      return truncar(`Últimos commits:\n${l.stdout.trim() || "(nenhum)"}\n\nStatus:\n${s.stdout.trim() || "(árvore limpa)"}\n\nDiff não commitado:\n${d.stdout.trim() || "(nenhum)"}`);
    },
    {
      name: "git_status",
      description: "Mostra últimos commits, arquivos alterados e o diff não commitado do projeto (somente leitura).",
      schema: z.object({ incluir_diff: z.boolean().optional().describe("Incluir o diff completo (padrão: sim)") }),
    }
  );

  const git_commit = tool(
    async ({ mensagem }) => {
      if (!ehRepoGit(workspace)) return "O projeto não é um repositório git; não é possível commitar.";
      const s = await executarPrograma("git", ["status", "--short"], workspace);
      if (!s.stdout.trim()) return "Nada para commitar: árvore de trabalho limpa.";
      const d = await executarPrograma("git", ["diff", "HEAD", "--stat"], workspace);
      const ok = await aprovar({
        ferramenta: "git_commit",
        titulo: `git commit -m "${mensagem}"`,
        detalhes: `Arquivos:\n${s.stdout.trim()}\n\n${d.stdout.trim()}`,
      });
      auditoria.registrar("aprovacao", { ferramenta: "git_commit", mensagem, aprovado: ok });
      if (!ok) return "Commit NEGADO pelo usuário. As alterações continuam no diretório de trabalho, sem commit.";
      const add = await executarPrograma("git", ["add", "-A"], workspace);
      if (add.codigo !== 0) return `Falha no git add:
${formatarResultado(add)}`;
      const r = await executarPrograma("git", ["commit", "-m", mensagem], workspace);
      auditoria.registrar("tool", { ferramenta: "git_commit", mensagem, codigo: r.codigo });
      return formatarResultado(r);
    },
    {
      name: "git_commit",
      description: "Faz git add -A e git commit com a mensagem dada. Exige aprovação humana. Nunca faz push. Use só depois de validar a mudança com testes.",
      schema: z.object({ mensagem: z.string().describe("Mensagem de commit curta, no imperativo, ex.: fix: corrige geração de id após remoção") }),
    }
  );

  const carregar_skill = tool(
    async ({ nome }) => {
      try {
        const s = carregarSkill(dirSkills, nome);
        auditoria.registrar("skill", { nome: s.nome });
        return `# Skill carregada: ${s.nome}\n\n${s.conteudo}`;
      } catch (e) {
        return e.message;
      }
    },
    {
      name: "carregar_skill",
      description: `Carrega as instruções completas de uma competência especializada (Agent Skill) antes de executar uma tarefa daquele tipo. Skills disponíveis: ${listarSkills(dirSkills).map((s) => s.nome).join(", ") || "(nenhuma)"}.`,
      schema: z.object({ nome: z.string().describe("Nome da skill") }),
    }
  );

  return [listar_arquivos, ler_arquivo, buscar_no_codigo, executar_testes, executar_comando, escrever_arquivo, git_status, git_commit, carregar_skill];
}
