// Fábrica de modelos de linguagem. Trocar o provedor é uma variável de ambiente;
// o restante do agente (loop, tools, skills, política) não muda.
import fs from "node:fs";
import path from "node:path";
import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { ChatOllama } from "@langchain/ollama";

export function carregarEnv(dirProjeto) {
  const arquivo = path.join(dirProjeto, ".env");
  if (!fs.existsSync(arquivo)) return;
  try {
    process.loadEnvFile(arquivo);
  } catch {
    // Node < 20.12: parser mínimo
    for (const linha of fs.readFileSync(arquivo, "utf8").split(/\r?\n/)) {
      const m = linha.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/i);
      if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  }
}

export function criarModelo({ provider, model, temperature = 0 } = {}) {
  const prov = (provider || process.env.LLM_PROVIDER || "gemini").toLowerCase();
  if (prov === "gemini") {
    const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
    if (!apiKey) {
      throw new Error(
        "GEMINI_API_KEY não definida. Crie um arquivo .env (veja .env.example) com a chave do Google AI Studio."
      );
    }
    const nome = model || process.env.GEMINI_MODEL || "gemini-3.1-flash-lite";
    return { nome: `gemini:${nome}`, modelo: new ChatGoogleGenerativeAI({ model: nome, apiKey, temperature, maxRetries: 0 }) };
  }
  if (prov === "ollama") {
    const nome = model || process.env.OLLAMA_MODEL || "qwen3:4b";
    const baseUrl = process.env.OLLAMA_BASE_URL || "http://localhost:11434";
    return { nome: `ollama:${nome}`, modelo: new ChatOllama({ model: nome, baseUrl, temperature, numCtx: 16384 }) };
  }
  throw new Error(`Provedor desconhecido: "${prov}" (use gemini ou ollama)`);
}
