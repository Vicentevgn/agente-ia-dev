// Agent Skills: competências especializadas descritas em skills/<nome>/SKILL.md.
// O system prompt recebe só nome + descrição (divulgação progressiva); o conteúdo
// completo entra no contexto apenas quando o agente decide chamar `carregar_skill`.
import fs from "node:fs";
import path from "node:path";

function lerFrontmatter(texto) {
  const m = texto.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return { meta: {}, corpo: texto };
  const meta = {};
  for (const linha of m[1].split(/\r?\n/)) {
    const i = linha.indexOf(":");
    if (i > 0) meta[linha.slice(0, i).trim()] = linha.slice(i + 1).trim().replace(/^["']|["']$/g, "");
  }
  return { meta, corpo: m[2].trim() };
}

export function listarSkills(dirSkills) {
  if (!fs.existsSync(dirSkills)) return [];
  return fs
    .readdirSync(dirSkills, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(dirSkills, d.name, "SKILL.md")))
    .map((d) => {
      const texto = fs.readFileSync(path.join(dirSkills, d.name, "SKILL.md"), "utf8");
      const { meta } = lerFrontmatter(texto);
      return { nome: meta.name || d.name, descricao: meta.description || "", pasta: d.name };
    });
}

export function carregarSkill(dirSkills, nome) {
  const skill = listarSkills(dirSkills).find((s) => s.nome === nome || s.pasta === nome);
  if (!skill) {
    const nomes = listarSkills(dirSkills).map((s) => s.nome).join(", ") || "(nenhuma)";
    throw new Error(`Skill "${nome}" não encontrada. Disponíveis: ${nomes}`);
  }
  const texto = fs.readFileSync(path.join(dirSkills, skill.pasta, "SKILL.md"), "utf8");
  return { ...skill, conteudo: lerFrontmatter(texto).corpo };
}

export function descreverSkills(dirSkills) {
  const skills = listarSkills(dirSkills);
  if (skills.length === 0) return "(nenhuma skill instalada)";
  return skills.map((s) => `- ${s.nome}: ${s.descricao}`).join("\n");
}
