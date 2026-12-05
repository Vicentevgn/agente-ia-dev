const storage = require('./storage');
const fs = require('fs');
const path = require('path');

/**
 * Formata um valor numérico para o padrão monetário brasileiro (ex: R$ 1.234,56).
 *
 * @param {number} value Valor a ser formatado.
 * @returns {string} Valor formatado em reais.
 */
function formatCurrency(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return 'R$ 0,00';
  }

  const isNegative = num < 0;
  const fixed = Math.abs(num).toFixed(2);
  const [intPart, decPart] = fixed.split('.');
  const formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');

  return `${isNegative ? '-' : ''}R$ ${formattedInt},${decPart}`;
}

/**
 * Retorna a data local atual no formato AAAA-MM-DD.
 *
 * @returns {string} Data no formato AAAA-MM-DD.
 */
function getTodayDate() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Valida e normaliza a data fornecida.
 * Se omitida, retorna a data de hoje.
 *
 * @param {string} [dateStr] Data no formato AAAA-MM-DD.
 * @returns {string} Data validada.
 */
function validateDate(dateStr) {
  if (dateStr === undefined || dateStr === null || String(dateStr).trim() === '') {
    return getTodayDate();
  }

  const trimmed = String(dateStr).trim();
  const regex = /^\d{4}-\d{2}-\d{2}$/;
  if (!regex.test(trimmed)) {
    throw new Error('A data deve estar no formato AAAA-MM-DD (ex: 2026-11-15).');
  }

  const [yearStr, monthStr, dayStr] = trimmed.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);

  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    throw new Error(`A data "${trimmed}" não é uma data de calendário válida.`);
  }

  return trimmed;
}

/**
 * Valida a descrição da despesa.
 *
 * @param {string} descricao Descrição da despesa.
 * @returns {string} Descrição limpa.
 */
function validateDescription(descricao) {
  if (descricao === undefined || descricao === null || String(descricao).trim() === '') {
    throw new Error('A descrição da despesa é obrigatória.');
  }
  return String(descricao).trim();
}

/**
 * Valida e converte o valor para um número positivo com duas casas decimais.
 * Suporta tanto ponto quanto vírgula como separador decimal.
 *
 * @param {string|number} valor Valor da despesa.
 * @returns {number} Valor numérico positivo arredondado.
 */
function validateValue(valor) {
  if (valor === undefined || valor === null || typeof valor === 'boolean') {
    throw new Error('O valor da despesa é obrigatório.');
  }

  const str = String(valor).trim().replace(',', '.');
  if (str === '') {
    throw new Error('O valor da despesa é obrigatório.');
  }

  const num = Number(str);
  if (!Number.isFinite(num) || num <= 0) {
    throw new Error('O valor deve ser um número positivo maior que zero (ex: 35.50 ou 35,50).');
  }

  return Math.round(num * 100) / 100;
}

/**
 * Valida a categoria da despesa.
 *
 * @param {string} categoria Categoria da despesa.
 * @returns {string} Categoria limpa.
 */
function validateCategory(categoria) {
  if (categoria === undefined || categoria === null || String(categoria).trim() === '') {
    throw new Error('A categoria da despesa é obrigatória.');
  }
  return String(categoria).trim();
}

/**
 * Valida o ID da despesa para operações como remoção.
 *
 * @param {string|number} idStr ID a validar.
 * @returns {number} ID numérico inteiro positivo.
 */
function validateId(idStr) {
  if (idStr === undefined || idStr === null || String(idStr).trim() === '') {
    throw new Error('O ID da despesa é obrigatório.');
  }

  const num = Number(idStr);
  if (!Number.isInteger(num) || num <= 0) {
    throw new Error('O ID deve ser um número inteiro positivo (ex: 1, 2, 3).');
  }

  return num;
}

/**
 * Obtém o próximo ID numérico incremental a partir da lista atual.
 *
 * @param {Array<Object>} expenses Lista de despesas existentes.
 * @returns {number} Próximo ID.
 */
function getNextId(expenses) {
  if (!expenses || expenses.length === 0) {
    return 1;
  }
  const maxId = expenses.reduce((max, item) => {
    const id = Number(item.id);
    return Number.isFinite(id) && id > max ? id : max;
  }, 0);
  return maxId + 1;
}

/**
 * Adiciona uma nova despesa à base de dados.
 *
 * @param {Object} params
 * @param {string} params.descricao Descrição da despesa.
 * @param {string|number} params.valor Valor da despesa.
 * @param {string} params.categoria Categoria da despesa.
 * @param {string} [params.data] Data no formato AAAA-MM-DD (opcional).
 * @param {string} [filePath] Caminho do arquivo JSON (opcional).
 * @returns {Object} Despesa criada com ID atribuído.
 */
function addExpense({ descricao, valor, categoria, data }, filePath) {
  const validDescricao = validateDescription(descricao);
  const validValor = validateValue(valor);
  const validCategoria = validateCategory(categoria);
  const validData = validateDate(data);

  const expenses = storage.loadExpenses(filePath);
  const newId = getNextId(expenses);

  const newExpense = {
    id: newId,
    data: validData,
    descricao: validDescricao,
    categoria: validCategoria,
    valor: validValor,
  };

  expenses.push(newExpense);
  storage.saveExpenses(expenses, filePath);

  return newExpense;
}

/**
 * Retorna todas as despesas cadastradas.
 *
 * @param {string} [filePath] Caminho do arquivo JSON (opcional).
 * @returns {Array<Object>} Lista de despesas.
 */
function listExpenses(filePath) {
  return storage.loadExpenses(filePath);
}

/**
 * Remove uma despesa pelo ID.
 *
 * @param {string|number} id ID da despesa.
 * @param {string} [filePath] Caminho do arquivo JSON (opcional).
 * @returns {Object} Despesa removida.
 */
function removeExpense(id, filePath) {
  const validId = validateId(id);
  const expenses = storage.loadExpenses(filePath);

  const index = expenses.findIndex((e) => Number(e.id) === validId);
  if (index === -1) {
    throw new Error(`Despesa com ID ${validId} não encontrada.`);
  }

  const [removed] = expenses.splice(index, 1);
  storage.saveExpenses(expenses, filePath);

  return removed;
}

/**
 * Valida o formato do mês AAAA-MM.
 *
 * @param {string} [monthStr] Mês no formato AAAA-MM.
 * @returns {string|null} Mês validado ou null.
 */
function validateMonth(monthStr) {
  if (monthStr === undefined || monthStr === null || String(monthStr).trim() === '') {
    return null;
  }

  const trimmed = String(monthStr).trim();
  const regex = /^\d{4}-\d{2}$/;
  if (!regex.test(trimmed)) {
    throw new Error('O mês deve estar no formato AAAA-MM (ex: 2026-11).');
  }

  const [yearStr, monthStrPart] = trimmed.split('-');
  const year = Number(yearStr);
  const month = Number(monthStrPart);

  if (month < 1 || month > 12) {
    throw new Error(`O mês "${trimmed}" não é válido (deve ser entre 01 e 12).`);
  }

  return trimmed;
}

/**
 * Calcula o resumo de gastos agrupado por categoria e o total geral.
 *
 * @param {string} [filePath] Caminho do arquivo JSON (opcional).
 * @param {string} [month] Filtro opcional de mês no formato AAAA-MM.
 * @returns {Object} { byCategory: { [cat]: number }, total: number, totalCount: number, month: string|null }
 */
function getSummary(filePath, month) {
  const validMonth = validateMonth(month);
  const expenses = storage.loadExpenses(filePath);

  const filtered = validMonth
    ? expenses.filter((exp) => exp.data && exp.data.startsWith(validMonth))
    : expenses;

  const byCategory = {};
  let total = 0;

  for (const exp of filtered) {
    const val = Number(exp.valor) || 0;
    const cat = exp.categoria || 'Sem categoria';

    if (!byCategory[cat]) {
      byCategory[cat] = 0;
    }
    byCategory[cat] = Math.round((byCategory[cat] + val) * 100) / 100;
    total = Math.round((total + val) * 100) / 100;
  }

  return {
    byCategory,
    total,
    totalCount: filtered.length,
    month: validMonth,
  };
}

/**
 * Exporta todas as despesas para um arquivo CSV.
 * Cabeçalho: id;data;descricao;categoria;valor
 * Separador: ponto e vírgula (;)
 *
 * @param {string} outputFilePath Caminho do arquivo CSV de saída.
 * @param {string} [filePath] Caminho do arquivo JSON de entrada (opcional).
 * @returns {number} Quantidade de despesas exportadas.
 */
function exportExpenses(outputFilePath, filePath) {
  if (!outputFilePath || String(outputFilePath).trim() === '') {
    throw new Error('O caminho do arquivo CSV de saída é obrigatório.');
  }

  const expenses = storage.loadExpenses(filePath);

  const headers = ['id', 'data', 'descricao', 'categoria', 'valor'];
  const rows = [headers.join(';')];

  for (const exp of expenses) {
    const id = String(exp.id ?? '');
    const data = String(exp.data ?? '');
    const descricao = escapeCsvField(exp.descricao ?? '');
    const categoria = escapeCsvField(exp.categoria ?? '');
    const valor = Number(exp.valor) ? Number(exp.valor).toFixed(2) : '0.00';

    rows.push([id, data, descricao, categoria, valor].join(';'));
  }

  const csvContent = rows.join('\n') + (rows.length > 0 ? '\n' : '');

  try {
    fs.writeFileSync(outputFilePath, csvContent, 'utf8');
  } catch (err) {
    throw new Error(`Não foi possível exportar para o arquivo "${path.basename(outputFilePath)}": ${err.message}`);
  }

  return expenses.length;
}

function escapeCsvField(val) {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (str.includes(';') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

module.exports = {
  formatCurrency,
  getTodayDate,
  validateDate,
  validateDescription,
  validateValue,
  validateCategory,
  validateId,
  getNextId,
  addExpense,
  listExpenses,
  removeExpense,
  getSummary,
  validateMonth,
  exportExpenses,
};
