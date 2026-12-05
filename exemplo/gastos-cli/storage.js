const fs = require('fs');
const path = require('path');

const DEFAULT_FILE_NAME = 'gastos.json';

function getDefaultFilePath() {
  return path.resolve(process.cwd(), DEFAULT_FILE_NAME);
}

/**
 * Carrega a lista de despesas a partir do arquivo JSON.
 * Se o arquivo não existir, retorna um array vazio.
 *
 * @param {string} [filePath] Caminho do arquivo de dados.
 * @returns {Array<Object>} Lista de despesas.
 */
function loadExpenses(filePath) {
  const targetPath = filePath || getDefaultFilePath();

  if (!fs.existsSync(targetPath)) {
    return [];
  }

  let rawContent;
  try {
    rawContent = fs.readFileSync(targetPath, 'utf8');
  } catch (err) {
    throw new Error(`Não foi possível ler o arquivo "${path.basename(targetPath)}": ${err.message}`);
  }

  const trimmed = rawContent.trim();
  if (trimmed === '') {
    return [];
  }

  let data;
  try {
    data = JSON.parse(trimmed);
  } catch {
    throw new Error(`O arquivo "${path.basename(targetPath)}" contém JSON inválido ou corrompido.`);
  }

  if (!Array.isArray(data)) {
    throw new Error(`O arquivo "${path.basename(targetPath)}" não contém uma lista válida de despesas.`);
  }

  return data;
}

/**
 * Salva a lista de despesas no arquivo JSON especificado.
 *
 * @param {Array<Object>} expenses Lista de despesas a salvar.
 * @param {string} [filePath] Caminho do arquivo de dados.
 */
function saveExpenses(expenses, filePath) {
  const targetPath = filePath || getDefaultFilePath();

  if (!Array.isArray(expenses)) {
    throw new Error('Os dados a serem salvos devem ser uma lista (array).');
  }

  try {
    const jsonContent = JSON.stringify(expenses, null, 2) + '\n';
    fs.writeFileSync(targetPath, jsonContent, 'utf8');
  } catch (err) {
    throw new Error(`Não foi possível salvar em "${path.basename(targetPath)}": ${err.message}`);
  }
}

module.exports = {
  DEFAULT_FILE_NAME,
  getDefaultFilePath,
  loadExpenses,
  saveExpenses,
};
