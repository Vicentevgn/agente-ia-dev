// Política de segurança do agente: sandbox de arquivos, classificação de comandos e limites.
//
// Três níveis para qualquer ação que o LLM peça:
//   - "segura":    executa direto (leitura de arquivos, busca, testes, git status/diff).
//   - "sensivel":  só executa com aprovação humana (escrever arquivo, comando de shell, git commit).
//   - "bloqueada": nunca executa, nem com aprovação (rm -rf, git push --force, formatar disco...).
import path from "node:path";

export const LIMITES = Object.freeze({
  maxPassos: 25,            // iterações máximas do loop LLM -> tools por tarefa
  maxCaracteresSaida: 12000, // truncamento da saída de qualquer ferramenta
  timeoutComandoMs: 90000,   // tempo máximo de um comando de shell / suíte de testes
  maxArquivosListagem: 300,
  maxResultadosBusca: 60,
});

// Ferramentas cuja execução exige aprovação humana explícita.
export const FERRAMENTAS_SENSIVEIS = new Set(["escrever_arquivo", "executar_comando", "git_commit"]);

// Padrões de comando que o agente jamais pode executar.
const PADROES_BLOQUEADOS = [
  { re: /\brm\s+(-[a-z]*r[a-z]*f|-[a-z]*f[a-z]*r|-rf|-fr)\b/i, motivo: "remoção recursiva forçada" },
  { re: /\brm\s+-r\b/i, motivo: "remoção recursiva" },
  { re: /\b(rmdir|rd)\b\s+\/s/i, motivo: "remoção recursiva de diretório" },
  { re: /\bdel\b.*\/[sq]/i, motivo: "remoção em massa (del /s ou /q)" },
  { re: /Remove-Item\b.*-Recurse/i, motivo: "remoção recursiva (PowerShell)" },
  { re: /\b(format|mkfs|diskpart|fdisk)\b/i, motivo: "formatação de disco" },
  { re: /\bdd\s+if=/i, motivo: "escrita direta em dispositivo" },
  { re: /\b(shutdown|reboot|poweroff|halt)\b/i, motivo: "desligar/reiniciar a máquina" },
  { re: /\bgit\s+push\b/i, motivo: "envio para repositório remoto" },
  { re: /\bgit\s+(reset\s+--hard|clean\s+-[a-z]*f|checkout\s+--\s|branch\s+-D)/i, motivo: "descarte irreversível de alterações no git" },
  { re: /--force\b|-f\s+origin/i, motivo: "operação forçada" },
  { re: /\b(curl|wget|iwr|Invoke-WebRequest)\b[^|]*\|\s*(sh|bash|zsh|powershell|pwsh|node)\b/i, motivo: "executar script baixado da internet" },
  { re: /\b(sudo|runas)\b/i, motivo: "elevação de privilégio" },
  { re: /\bchmod\s+[0-7]*777\b/i, motivo: "permissões abertas para todos" },
  { re: /:\(\)\s*\{\s*:\|:&\s*\};:/, motivo: "fork bomb" },
  { re: /\b(npm|pnpm|yarn)\s+publish\b/i, motivo: "publicação de pacote" },
  { re: />\s*\/dev\/sd|>\s*\\\\\.\\/i, motivo: "escrita em dispositivo" },
  { re: /\b(cd|pushd)\s+(\.\.|\/|[A-Za-z]:\\)/, motivo: "sair do diretório do projeto" },
];

// Comandos que podem rodar sem aprovação: só leem estado ou executam testes.
const PADROES_SEGUROS = [
  /^node\s+--test\b/i,
  /^npm\s+(test|run\s+test)\b/i,
  /^node\s+-e\s+["'].{0,200}["']$/i, // avaliação curta e inline
  /^node\s+[\w./-]+\.js(\s+[\w./"'-]+)*$/i, // executar um script do projeto com argumentos simples
  /^git\s+(status|diff|log|show|branch|blame)\b/i,
  /^(ls|dir|cat|type|head|tail|wc|tree|pwd|echo)\b/i,
  /^npm\s+(ls|outdated|audit|view)\b/i,
  /^node\s+(-v|--version)$/i,
];

/**
 * Classifica um comando de shell.
 * @returns {{nivel: "bloqueada"|"sensivel"|"segura", motivo?: string}}
 */
export function classificarComando(comando) {
  const cmd = String(comando ?? "").trim();
  if (!cmd) return { nivel: "bloqueada", motivo: "comando vazio" };
  for (const { re, motivo } of PADROES_BLOQUEADOS) {
    if (re.test(cmd)) return { nivel: "bloqueada", motivo };
  }
  // Redirecionamento (>, >>) grava em arquivo: nunca é "segura" (2>&1 é tolerado).
  if (/(^|[^0-9&])>/.test(cmd)) return { nivel: "sensivel", motivo: "redirecionamento de saída para arquivo" };
  // Encadeamentos (&&, ;, |) são avaliados parte a parte: basta uma parte não ser segura.
  const partes = cmd.split(/\s*(?:&&|\|\||;|\|)\s*/).filter(Boolean);
  const todasSeguras = partes.every((p) => PADROES_SEGUROS.some((re) => re.test(p)));
  return todasSeguras ? { nivel: "segura" } : { nivel: "sensivel", motivo: "comando altera estado ou não está na lista de leitura" };
}

/**
 * Resolve um caminho relativo garantindo que fique dentro do workspace (sandbox).
 * Lança erro se o caminho tentar escapar (../, caminho absoluto fora, etc.).
 */
export function resolverCaminhoSeguro(workspace, caminho) {
  const raiz = path.resolve(workspace);
  const alvo = path.resolve(raiz, String(caminho ?? ""));
  const rel = path.relative(raiz, alvo);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error(`Caminho fora do workspace não é permitido: "${caminho}"`);
  }
  return alvo;
}

// Pastas que o agente ignora ao listar/buscar.
export const PASTAS_IGNORADAS = new Set(["node_modules", ".git", "dist", "build", "coverage", ".cache"]);

export function truncar(texto, max = LIMITES.maxCaracteresSaida) {
  const s = String(texto ?? "");
  if (s.length <= max) return s;
  return `${s.slice(0, max)}\n... [saída truncada: ${s.length - max} caracteres omitidos]`;
}
