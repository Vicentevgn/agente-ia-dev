import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { carregarSkill, descreverSkills, listarSkills } from "../src/skills.js";

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "skills");

test("skills: lista as skills instaladas com nome e descrição", () => {
  const skills = listarSkills(DIR);
  const nomes = skills.map((s) => s.nome).sort();
  assert.deepEqual(nomes, ["diagnostico-de-bugs", "geracao-de-testes", "revisao-de-codigo"]);
  for (const s of skills) assert.ok(s.descricao.length > 20, `descrição curta em ${s.nome}`);
});

test("skills: carrega o conteúdo completo (sem o frontmatter)", () => {
  const s = carregarSkill(DIR, "diagnostico-de-bugs");
  assert.match(s.conteudo, /^# Skill/);
  assert.doesNotMatch(s.conteudo, /^---/m);
  assert.match(s.conteudo, /Reproduzir/);
});

test("skills: nome inexistente dá erro com a lista de disponíveis", () => {
  assert.throws(() => carregarSkill(DIR, "nao-existe"), /não encontrada.*diagnostico-de-bugs/);
});

test("skills: descrição para o system prompt tem uma linha por skill", () => {
  const d = descreverSkills(DIR);
  assert.equal(d.split("\n").length, 3);
  assert.match(d, /^- geracao-de-testes: /m);
});
