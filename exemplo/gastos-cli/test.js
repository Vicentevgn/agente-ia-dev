const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { execSync, spawnSync } = require('child_process');

const storage = require('./storage');
const expenses = require('./expenses');

const TEST_FILE = path.resolve(__dirname, 'gastos_test.json');

function cleanup() {
  if (fs.existsSync(TEST_FILE)) {
    fs.unlinkSync(TEST_FILE);
  }
}

test.beforeEach(cleanup);
test.afterEach(cleanup);

test('storage: carrega lista vazia se arquivo não existir', () => {
  const result = storage.loadExpenses(TEST_FILE);
  assert.deepEqual(result, []);
});

test('storage: salva e carrega despesas com sucesso', () => {
  const sample = [
    { id: 1, data: '2026-11-15', descricao: 'Teste', categoria: 'Geral', valor: 25.5 },
  ];
  storage.saveExpenses(sample, TEST_FILE);
  const loaded = storage.loadExpenses(TEST_FILE);
  assert.deepEqual(loaded, sample);
});

test('storage: lança erro se JSON estiver corrompido', () => {
  fs.writeFileSync(TEST_FILE, '{ invalid-json', 'utf8');
  assert.throws(
    () => storage.loadExpenses(TEST_FILE),
    /contém JSON inválido ou corrompido/
  );
});

test('expenses: formatCurrency formata no padrão brasileiro', () => {
  assert.equal(expenses.formatCurrency(1234.56), 'R$ 1.234,56');
  assert.equal(expenses.formatCurrency(0), 'R$ 0,00');
  assert.equal(expenses.formatCurrency(35.5), 'R$ 35,50');
  assert.equal(expenses.formatCurrency(1000000.99), 'R$ 1.000.000,99');
  assert.equal(expenses.formatCurrency(-45.2), '-R$ 45,20');
});

test('expenses: validação de data', () => {
  assert.equal(expenses.validateDate('2026-11-15'), '2026-11-15');

  // Se omitida, deve retornar data de hoje no formato YYYY-MM-DD
  const today = expenses.getTodayDate();
  assert.equal(expenses.validateDate(), today);
  assert.equal(expenses.validateDate(null), today);
  assert.equal(expenses.validateDate(''), today);

  // Formato inválido
  assert.throws(() => expenses.validateDate('15/11/2026'), /formato AAAA-MM-DD/);
  assert.throws(() => expenses.validateDate('2026-1-1'), /formato AAAA-MM-DD/);

  // Data impossível
  assert.throws(() => expenses.validateDate('2026-02-31'), /não é uma data de calendário válida/);
});

test('expenses: validação de valor', () => {
  assert.equal(expenses.validateValue(45.5), 45.5);
  assert.equal(expenses.validateValue('45,50'), 45.5);
  assert.equal(expenses.validateValue('1234.56'), 1234.56);

  // Valores inválidos
  assert.throws(() => expenses.validateValue(0), /número positivo/);
  assert.throws(() => expenses.validateValue(-15), /número positivo/);
  assert.throws(() => expenses.validateValue('abc'), /número positivo/);
  assert.throws(() => expenses.validateValue(''), /obrigatório/);
});

test('expenses: validação de descrição e categoria', () => {
  assert.equal(expenses.validateDescription(' Mercado '), 'Mercado');
  assert.throws(() => expenses.validateDescription(''), /descrição da despesa é obrigatória/);
  assert.throws(() => expenses.validateDescription('   '), /descrição da despesa é obrigatória/);

  assert.equal(expenses.validateCategory(' Alimentação '), 'Alimentação');
  assert.throws(() => expenses.validateCategory(''), /categoria da despesa é obrigatória/);
  assert.throws(() => expenses.validateCategory('   '), /categoria da despesa é obrigatória/);
});

test('expenses: fluxo de add, list, remove e summary', () => {
  const exp1 = expenses.addExpense(
    { descricao: 'Almoço', valor: '35,50', categoria: 'Alimentação', data: '2026-11-15' },
    TEST_FILE
  );
  assert.equal(exp1.id, 1);
  assert.equal(exp1.valor, 35.5);

  const exp2 = expenses.addExpense(
    { descricao: 'Uber', valor: 20.0, categoria: 'Transporte' },
    TEST_FILE
  );
  assert.equal(exp2.id, 2);

  const list = expenses.listExpenses(TEST_FILE);
  assert.equal(list.length, 2);
  assert.equal(list[0].id, 1);
  assert.equal(list[1].id, 2);

  const summary = expenses.getSummary(TEST_FILE);
  assert.equal(summary.totalCount, 2);
  assert.equal(summary.byCategory['Alimentação'], 35.5);
  assert.equal(summary.byCategory['Transporte'], 20.0);
  assert.equal(summary.total, 55.5);

  // Remover exp1
  const removed = expenses.removeExpense(1, TEST_FILE);
  assert.equal(removed.id, 1);

  const listAfterRemove = expenses.listExpenses(TEST_FILE);
  assert.equal(listAfterRemove.length, 1);
  assert.equal(listAfterRemove[0].id, 2);

  // Adicionar exp3: ID deve ser incremental (maxId + 1 = 3)
  const exp3 = expenses.addExpense(
    { descricao: 'Lanche', valor: 15.0, categoria: 'Alimentação' },
    TEST_FILE
  );
  assert.equal(exp3.id, 3);
});

test('expenses: remover despesa inexistente lança erro', () => {
  assert.throws(
    () => expenses.removeExpense(999, TEST_FILE),
    /não encontrada/
  );
});

test('CLI E2E: execução completa dos comandos via subprocesso', () => {
  const rootGastos = path.resolve(__dirname, 'gastos.json');
  // Se existir um gastos.json antes, preservamos ou limpamos
  let originalData = null;
  if (fs.existsSync(rootGastos)) {
    originalData = fs.readFileSync(rootGastos, 'utf8');
    fs.unlinkSync(rootGastos);
  }

  try {
    // 1. list vazia
    const listEmpty = execSync('node gastos.js list', { encoding: 'utf8' });
    assert.match(listEmpty, /Nenhuma despesa cadastrada/);

    // 2. add sem data (data de hoje)
    const add1 = execSync('node gastos.js add "Almoço Executivo" 42.50 Alimentação', { encoding: 'utf8' });
    assert.match(add1, /Despesa adicionada com sucesso!/);
    assert.match(add1, /ID: 1/);
    assert.match(add1, /R\$ 42,50/);

    // 3. add com data específica
    const add2 = execSync('node gastos.js add Metro 5.00 Transporte 2026-11-10', { encoding: 'utf8' });
    assert.match(add2, /Despesa adicionada com sucesso!/);
    assert.match(add2, /ID: 2/);
    assert.match(add2, /R\$ 5,00/);

    // 4. list
    const listOutput = execSync('node gastos.js list', { encoding: 'utf8' });
    assert.match(listOutput, /ID\s+Data\s+Descrição\s+Categoria\s+Valor/);
    assert.match(listOutput, /Almoço Executivo/);
    assert.match(listOutput, /R\$ 42,50/);
    assert.match(listOutput, /Metro/);
    assert.match(listOutput, /R\$ 5,00/);

    // 5. summary
    const summaryOutput = execSync('node gastos.js summary', { encoding: 'utf8' });
    assert.match(summaryOutput, /Total gasto por categoria:/);
    assert.match(summaryOutput, /Alimentação: R\$ 42,50/);
    assert.match(summaryOutput, /Transporte: R\$ 5,00/);
    assert.match(summaryOutput, /Total geral: R\$ 47,50/);

    // 6. remove
    const removeOutput = execSync('node gastos.js remove 1', { encoding: 'utf8' });
    assert.match(removeOutput, /Despesa com ID 1/);
    assert.match(removeOutput, /removida com sucesso/);

    // 7. list após remoção
    const listAfter = execSync('node gastos.js list', { encoding: 'utf8' });
    assert.doesNotMatch(listAfter, /Almoço Executivo/);
    assert.match(listAfter, /Metro/);

    // 8. Testes de erros e código de saída
    const errAddNoArgs = spawnSync('node', ['gastos.js', 'add'], { encoding: 'utf8' });
    assert.equal(errAddNoArgs.status, 1);
    assert.match(errAddNoArgs.stderr, /Argumentos insuficientes/);

    const errAddInvalidVal = spawnSync('node', ['gastos.js', 'add', 'Item', '-10', 'Cat'], { encoding: 'utf8' });
    assert.equal(errAddInvalidVal.status, 1);
    assert.match(errAddInvalidVal.stderr, /número positivo/);

    const errAddInvalidDate = spawnSync('node', ['gastos.js', 'add', 'Item', '10', 'Cat', '2026-99-99'], { encoding: 'utf8' });
    assert.equal(errAddInvalidDate.status, 1);
    assert.match(errAddInvalidDate.stderr, /não é uma data de calendário válida/);

    const errRemoveNotFound = spawnSync('node', ['gastos.js', 'remove', '999'], { encoding: 'utf8' });
    assert.equal(errRemoveNotFound.status, 1);
    assert.match(errRemoveNotFound.stderr, /não encontrada/);

    const errUnknownCommand = spawnSync('node', ['gastos.js', 'xyz'], { encoding: 'utf8' });
    assert.equal(errUnknownCommand.status, 1);
    assert.match(errUnknownCommand.stderr, /Comando desconhecido/);

    // Help
    const helpOutput = execSync('node gastos.js --help', { encoding: 'utf8' });
    assert.match(helpOutput, /Comandos:/);
    assert.match(helpOutput, /add/);
    assert.match(helpOutput, /list/);
    assert.match(helpOutput, /remove/);
    assert.match(helpOutput, /summary/);
    assert.match(helpOutput, /export/);
  } finally {
    if (fs.existsSync(rootGastos)) {
      fs.unlinkSync(rootGastos);
    }
    if (originalData !== null) {
      fs.writeFileSync(rootGastos, originalData, 'utf8');
    }
  }
});

test('expenses: validação de mês', () => {
  assert.equal(expenses.validateMonth('2026-11'), '2026-11');
  assert.equal(expenses.validateMonth(null), null);
  assert.equal(expenses.validateMonth(undefined), null);
  assert.equal(expenses.validateMonth(''), null);

  assert.throws(() => expenses.validateMonth('2026/11'), /formato AAAA-MM/);
  assert.throws(() => expenses.validateMonth('26-11'), /formato AAAA-MM/);
  assert.throws(() => expenses.validateMonth('2026-13'), /não é válido/);
  assert.throws(() => expenses.validateMonth('2026-00'), /não é válido/);
});

test('expenses: resumo filtrado por mês (getSummary)', () => {
  const sample = [
    { id: 1, data: '2026-11-15', descricao: 'Almoço', categoria: 'Alimentação', valor: 40.0 },
    { id: 2, data: '2026-11-20', descricao: 'Uber', categoria: 'Transporte', valor: 20.0 },
    { id: 3, data: '2026-10-10', descricao: 'Conta Luz', categoria: 'Moradia', valor: 100.0 },
  ];
  storage.saveExpenses(sample, TEST_FILE);

  const summaryNov = expenses.getSummary(TEST_FILE, '2026-11');
  assert.equal(summaryNov.totalCount, 2);
  assert.equal(summaryNov.total, 60.0);
  assert.equal(summaryNov.byCategory['Alimentação'], 40.0);
  assert.equal(summaryNov.byCategory['Transporte'], 20.0);
  assert.equal(summaryNov.month, '2026-11');

  const summaryOct = expenses.getSummary(TEST_FILE, '2026-10');
  assert.equal(summaryOct.totalCount, 1);
  assert.equal(summaryOct.total, 100.0);
  assert.equal(summaryOct.byCategory['Moradia'], 100.0);

  const summaryEmpty = expenses.getSummary(TEST_FILE, '2026-12');
  assert.equal(summaryEmpty.totalCount, 0);
  assert.equal(summaryEmpty.total, 0);
});

test('expenses: exportação para CSV (exportExpenses)', () => {
  const sample = [
    { id: 1, data: '2026-11-15', descricao: 'Almoço "Especial"', categoria: 'Alimentação', valor: 45.5 },
    { id: 2, data: '2026-11-16', descricao: 'Café; Pão', categoria: 'Lazer', valor: 12.0 },
  ];
  storage.saveExpenses(sample, TEST_FILE);

  const CSV_TEST_FILE = path.resolve(__dirname, 'gastos_test.csv');
  try {
    const count = expenses.exportExpenses(CSV_TEST_FILE, TEST_FILE);
    assert.equal(count, 2);

    assert.ok(fs.existsSync(CSV_TEST_FILE));
    const content = fs.readFileSync(CSV_TEST_FILE, 'utf8');
    const lines = content.trim().split(/\r?\n/);

    assert.equal(lines.length, 3); // Header + 2 rows
    assert.equal(lines[0], 'id;data;descricao;categoria;valor');
    assert.equal(lines[1], '1;2026-11-15;"Almoço ""Especial""";Alimentação;45.50');
    assert.equal(lines[2], '2;2026-11-16;"Café; Pão";Lazer;12.00');
  } finally {
    if (fs.existsSync(CSV_TEST_FILE)) {
      fs.unlinkSync(CSV_TEST_FILE);
    }
  }
});

test('CLI E2E: comando summary com --mes e export', () => {
  const rootGastos = path.resolve(__dirname, 'gastos.json');
  let originalData = null;
  if (fs.existsSync(rootGastos)) {
    originalData = fs.readFileSync(rootGastos, 'utf8');
    fs.unlinkSync(rootGastos);
  }

  const CSV_OUT = path.resolve(__dirname, 'export_test.csv');

  try {
    execSync('node gastos.js add Supermercado 100.00 Alimentação 2026-11-05', { encoding: 'utf8' });
    execSync('node gastos.js add Cinema 50.00 Lazer 2026-10-12', { encoding: 'utf8' });

    // summary total
    const sumAll = execSync('node gastos.js summary', { encoding: 'utf8' });
    assert.match(sumAll, /Alimentação: R\$ 100,00/);
    assert.match(sumAll, /Lazer: R\$ 50,00/);
    assert.match(sumAll, /Total geral: R\$ 150,00/);

    // summary --mes 2026-11
    const sumNov = execSync('node gastos.js summary --mes 2026-11', { encoding: 'utf8' });
    assert.match(sumNov, /Alimentação: R\$ 100,00/);
    assert.doesNotMatch(sumNov, /Lazer/);
    assert.match(sumNov, /Total geral: R\$ 100,00/);

    // summary --mes 2026-12 (none)
    const sumDec = execSync('node gastos.js summary --mes 2026-12', { encoding: 'utf8' });
    assert.match(sumDec, /Nenhuma despesa cadastrada para o mês 2026-12/);

    // export
    const exportOut = execSync(`node gastos.js export "${CSV_OUT}"`, { encoding: 'utf8' });
    assert.match(exportOut, /2 despesa\(s\) exportada\(s\) com sucesso/);
    assert.ok(fs.existsSync(CSV_OUT));

    const csvContent = fs.readFileSync(CSV_OUT, 'utf8');
    assert.match(csvContent, /id;data;descricao;categoria;valor/);
    assert.match(csvContent, /Supermercado/);
    assert.match(csvContent, /Cinema/);

  } finally {
    if (fs.existsSync(rootGastos)) {
      fs.unlinkSync(rootGastos);
    }
    if (originalData !== null) {
      fs.writeFileSync(rootGastos, originalData, 'utf8');
    }
    if (fs.existsSync(CSV_OUT)) {
      fs.unlinkSync(CSV_OUT);
    }
  }
});
