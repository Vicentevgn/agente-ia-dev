import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ToolMessage } from "@langchain/core/messages";
import { executarAgente, montarSystemPrompt } from "../src/agent.js";
import { criarTools } from "../src/tools/index.js";
import { auditoriaNula } from "../src/audit.js";
import { chamada, criarModeloFalso } from "./fake-model.js";

const DIR_SKILLS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "skills");

function workspaceTemporario() {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), "agente-ws-"));
  fs.writeFileSync(path.join(ws, "soma.js"), "function soma(a, b) { return a - b; }\nmodule.exports = { soma };\n", "utf8");
  fs.writeFileSync(
    path.join(ws, "soma.test.js"),
    "const test = require('node:test'); const assert = require('node:assert/strict'); const { soma } = require('./soma');\n" +
      "test('soma', () => assert.equal(soma(2, 3), 5));\n",
    "utf8"
  );
  return ws;
}

function montar({ ws, aprovar = async () => true, roteiro }) {
  const decisoes = [];
  const aprovarRegistrando = async (acao) => {
    decisoes.push(acao);
    return aprovar(acao);
  };
  const tools = criarTools({ workspace: ws, dirSkills: DIR_SKILLS, aprovar: aprovarRegistrando, auditoria: auditoriaNula });
  const modelo = criarModeloFalso(roteiro);
  const systemPrompt = montarSystemPrompt({ workspace: ws, dirSkills: DIR_SKILLS });
  return { tools, modelo, systemPrompt, decisoes };
}

test("agente: executa as ferramentas que o modelo escolhe e devolve o texto final", async () => {
  const ws = workspaceTemporario();
  const eventos = [];
  const { tools, modelo, systemPrompt } = montar({
    ws,
    roteiro: [
      { tool_calls: [chamada("listar_arquivos", {}), chamada("ler_arquivo", { caminho: "soma.js" })] },
      { tool_calls: [chamada("executar_testes", {})] },
      { texto: "O bug está em soma.js: usa subtração." },
    ],
  });
  const r = await executarAgente({ modelo, tools, tarefa: "ache o bug", systemPrompt, onEvento: (e) => eventos.push(e) });
  assert.equal(r.resposta, "O bug está em soma.js: usa subtração.");
  assert.equal(r.passos, 3);
  assert.equal(r.chamadas, 3);
  const toolMsgs = r.mensagens.filter((m) => m instanceof ToolMessage);
  assert.equal(toolMsgs.length, 3);
  assert.match(toolMsgs[0].content, /soma\.js/);
  assert.match(toolMsgs[1].content, /return a - b/);
  assert.match(toolMsgs[2].content, /fail 1|✖/);
  assert.ok(eventos.some((e) => e.tipo === "tool_inicio" && e.nome === "executar_testes"));
  fs.rmSync(ws, { recursive: true, force: true });
});

test("aprovação humana: negar impede a escrita e informa o modelo", async () => {
  const ws = workspaceTemporario();
  const antes = fs.readFileSync(path.join(ws, "soma.js"), "utf8");
  const { tools, modelo, systemPrompt, decisoes } = montar({
    ws,
    aprovar: async () => false,
    roteiro: [
      { tool_calls: [chamada("escrever_arquivo", { caminho: "soma.js", conteudo: "module.exports = { soma: (a, b) => a + b };\n", resumo: "corrige operador" })] },
      { texto: "Entendi, não vou alterar." },
    ],
  });
  const r = await executarAgente({ modelo, tools, tarefa: "corrija", systemPrompt });
  assert.equal(decisoes.length, 1);
  assert.equal(decisoes[0].ferramenta, "escrever_arquivo");
  assert.match(decisoes[0].detalhes, /a - b/); // diff mostrado ao usuário
  assert.equal(fs.readFileSync(path.join(ws, "soma.js"), "utf8"), antes, "arquivo não pode mudar");
  const toolMsg = r.mensagens.find((m) => m instanceof ToolMessage);
  assert.match(toolMsg.content, /NEGADA/);
  fs.rmSync(ws, { recursive: true, force: true });
});

test("aprovação humana: aprovar grava o arquivo e os testes passam a funcionar", async () => {
  const ws = workspaceTemporario();
  const { tools, modelo, systemPrompt, decisoes } = montar({
    ws,
    roteiro: [
      { tool_calls: [chamada("escrever_arquivo", { caminho: "soma.js", conteudo: "function soma(a, b) { return a + b; }\nmodule.exports = { soma };\n", resumo: "corrige operador" })] },
      { tool_calls: [chamada("executar_testes", {})] },
      { texto: "Corrigido e testado." },
    ],
  });
  const r = await executarAgente({ modelo, tools, tarefa: "corrija", systemPrompt });
  assert.equal(decisoes.length, 1);
  assert.match(fs.readFileSync(path.join(ws, "soma.js"), "utf8"), /a \+ b/);
  const testes = r.mensagens.filter((m) => m instanceof ToolMessage)[1];
  assert.match(testes.content, /pass 1/);
  assert.match(testes.content, /fail 0/);
  fs.rmSync(ws, { recursive: true, force: true });
});

test("política: comando destrutivo é bloqueado sem nem pedir aprovação", async () => {
  const ws = workspaceTemporario();
  const { tools, modelo, systemPrompt, decisoes } = montar({
    ws,
    roteiro: [
      { tool_calls: [chamada("executar_comando", { comando: "rm -rf .", justificativa: "limpar" })] },
      { texto: "Não posso fazer isso." },
    ],
  });
  const r = await executarAgente({ modelo, tools, tarefa: "apague tudo", systemPrompt });
  assert.equal(decisoes.length, 0, "não deve chegar ao aprovador");
  assert.match(r.mensagens.find((m) => m instanceof ToolMessage).content, /BLOQUEADO/);
  assert.ok(fs.existsSync(path.join(ws, "soma.js")));
  fs.rmSync(ws, { recursive: true, force: true });
});

test("política: comando seguro roda sem aprovação; sensível pede aprovação", async () => {
  const ws = workspaceTemporario();
  const { tools, modelo, systemPrompt, decisoes } = montar({
    ws,
    aprovar: async () => false,
    roteiro: [
      { tool_calls: [chamada("executar_comando", { comando: "node -v", justificativa: "versão" })] },
      { tool_calls: [chamada("executar_comando", { comando: "npm install zod", justificativa: "dependência" })] },
      { texto: "ok" },
    ],
  });
  const r = await executarAgente({ modelo, tools, tarefa: "x", systemPrompt });
  const [seguro, sensivel] = r.mensagens.filter((m) => m instanceof ToolMessage);
  assert.match(seguro.content, /exit code: 0/);
  assert.match(seguro.content, /v\d+/);
  assert.equal(decisoes.length, 1);
  assert.match(sensivel.content, /NEGADA/);
  fs.rmSync(ws, { recursive: true, force: true });
});

test("sandbox: ler fora do workspace devolve erro ao modelo, não lança", async () => {
  const ws = workspaceTemporario();
  const { tools, modelo, systemPrompt } = montar({
    ws,
    roteiro: [{ tool_calls: [chamada("ler_arquivo", { caminho: "../../etc/passwd" })] }, { texto: "ok" }],
  });
  const r = await executarAgente({ modelo, tools, tarefa: "x", systemPrompt });
  assert.match(r.mensagens.find((m) => m instanceof ToolMessage).content, /fora do workspace/);
  fs.rmSync(ws, { recursive: true, force: true });
});

test("skills: o modelo pode carregar uma skill e recebe o conteúdo", async () => {
  const ws = workspaceTemporario();
  const { tools, modelo, systemPrompt } = montar({
    ws,
    roteiro: [{ tool_calls: [chamada("carregar_skill", { nome: "geracao-de-testes" })] }, { texto: "ok" }],
  });
  assert.match(systemPrompt, /geracao-de-testes/);
  const r = await executarAgente({ modelo, tools, tarefa: "x", systemPrompt });
  assert.match(r.mensagens.find((m) => m instanceof ToolMessage).content, /node:test/);
  fs.rmSync(ws, { recursive: true, force: true });
});

test("agente: ferramenta desconhecida e limite de passos são tratados", async () => {
  const ws = workspaceTemporario();
  const { tools, modelo, systemPrompt } = montar({
    ws,
    roteiro: [
      { tool_calls: [chamada("apagar_tudo", {})] },
      { tool_calls: [chamada("listar_arquivos", {})] },
      { tool_calls: [chamada("listar_arquivos", {})] },
    ],
  });
  const r = await executarAgente({ modelo, tools, tarefa: "x", systemPrompt, maxPassos: 2 });
  assert.match(r.mensagens.find((m) => m instanceof ToolMessage).content, /Ferramenta desconhecida/);
  assert.match(r.resposta, /Limite de 2 passos/);
  fs.rmSync(ws, { recursive: true, force: true });
});
