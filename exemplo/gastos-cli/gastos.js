#!/usr/bin/env node

const expenses = require('./expenses');

function printHelp() {
  console.log(`
Aplicativo de Gerenciamento de Despesas - Gastos

Uso:
  node gastos.js <comando> [argumentos]

Comandos:
  add <descricao> <valor> <categoria> [data]
      Adiciona uma nova despesa.
      - descricao: Descrição da despesa (use aspas se contiver espaços).
      - valor: Valor numérico positivo (ex: 35.50 ou 35,50).
      - categoria: Nome da categoria (ex: Alimentação, Transporte, Moradia).
      - data: (Opcional) Data no formato AAAA-MM-DD. Se omitida, usa a data de hoje.

  list
      Lista todas as despesas cadastradas em formato de tabela.

  remove <id>
      Remove a despesa correspondente ao ID informado.

  summary [--mes AAAA-MM]
      Exibe o total gasto agrupado por categoria e o total geral.
      - --mes AAAA-MM: (Opcional) Filtra o resumo apenas pelas despesas daquele mês.

  export <arquivo.csv>
      Exporta todas as despesas para um arquivo CSV com cabeçalho (id,data,descricao,categoria,valor) e separador ponto e vírgula (;).

Exemplos:
  node gastos.js add "Almoço" 35.50 Alimentação
  node gastos.js add Supermercado 150.25 Alimentação 2026-11-10
  node gastos.js list
  node gastos.js summary
  node gastos.js summary --mes 2026-11
  node gastos.js export despesas.csv
  node gastos.js remove 1
`);
}

function handleAdd(args) {
  if (args.length < 3) {
    console.error('Erro: Argumentos insuficientes para o comando "add".');
    console.error('Uso: node gastos.js add <descricao> <valor> <categoria> [data]');
    process.exit(1);
  }

  const [descricao, valor, categoria, data] = args;

  const created = expenses.addExpense({
    descricao,
    valor,
    categoria,
    data,
  });

  console.log(`Despesa adicionada com sucesso!`);
  console.log(`ID: ${created.id} | Data: ${created.data} | Descrição: ${created.descricao} | Categoria: ${created.categoria} | Valor: ${expenses.formatCurrency(created.valor)}`);
}

function handleList() {
  const allExpenses = expenses.listExpenses();

  if (allExpenses.length === 0) {
    console.log('Nenhuma despesa cadastrada.');
    return;
  }

  const headers = {
    id: 'ID',
    data: 'Data',
    descricao: 'Descrição',
    categoria: 'Categoria',
    valor: 'Valor',
  };

  const rows = allExpenses.map((e) => ({
    id: String(e.id),
    data: String(e.data),
    descricao: String(e.descricao),
    categoria: String(e.categoria),
    valor: expenses.formatCurrency(e.valor),
  }));

  const colWidths = {
    id: Math.max(headers.id.length, ...rows.map((r) => r.id.length)),
    data: Math.max(headers.data.length, ...rows.map((r) => r.data.length)),
    descricao: Math.max(headers.descricao.length, ...rows.map((r) => r.descricao.length)),
    categoria: Math.max(headers.categoria.length, ...rows.map((r) => r.categoria.length)),
    valor: Math.max(headers.valor.length, ...rows.map((r) => r.valor.length)),
  };

  const sep = '   ';
  const headerLine = [
    headers.id.padEnd(colWidths.id),
    headers.data.padEnd(colWidths.data),
    headers.descricao.padEnd(colWidths.descricao),
    headers.categoria.padEnd(colWidths.categoria),
    headers.valor.padStart(colWidths.valor),
  ].join(sep);

  const divider = '-'.repeat(headerLine.length);

  console.log(headerLine);
  console.log(divider);

  for (const row of rows) {
    console.log([
      row.id.padEnd(colWidths.id),
      row.data.padEnd(colWidths.data),
      row.descricao.padEnd(colWidths.descricao),
      row.categoria.padEnd(colWidths.categoria),
      row.valor.padStart(colWidths.valor),
    ].join(sep));
  }
}

function handleRemove(args) {
  if (args.length === 0 || !args[0]) {
    console.error('Erro: O ID da despesa é obrigatório.');
    console.error('Uso: node gastos.js remove <id>');
    process.exit(1);
  }

  const id = args[0];
  const removed = expenses.removeExpense(id);

  console.log(`Despesa com ID ${removed.id} ("${removed.descricao}") removida com sucesso.`);
}

function handleSummary(args) {
  let month = null;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--mes') {
      if (i + 1 < args.length) {
        month = args[i + 1];
        i++;
      } else {
        throw new Error('A opção "--mes" requer um argumento no formato AAAA-MM.');
      }
    } else if (arg.startsWith('--mes=')) {
      month = arg.substring(6);
    } else if (!month && /^\d{4}-\d{2}$/.test(arg)) {
      month = arg;
    } else {
      throw new Error(`Opção ou argumento desconhecido para summary: "${arg}".`);
    }
  }

  const summary = expenses.getSummary(undefined, month);

  if (summary.totalCount === 0) {
    console.log(`Nenhuma despesa cadastrada${summary.month ? ` para o mês ${summary.month}` : ''}.`);
    return;
  }

  console.log('Total gasto por categoria:');
  const categories = Object.keys(summary.byCategory).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  for (const cat of categories) {
    console.log(`- ${cat}: ${expenses.formatCurrency(summary.byCategory[cat])}`);
  }

  console.log('');
  console.log(`Total geral: ${expenses.formatCurrency(summary.total)}`);
}

function handleExport(args) {
  if (args.length === 0 || !args[0]) {
    console.error('Erro: O caminho do arquivo CSV de saída é obrigatório.');
    console.error('Uso: node gastos.js export <arquivo.csv>');
    process.exit(1);
  }

  const outputFilePath = args[0];
  const count = expenses.exportExpenses(outputFilePath);

  console.log(`${count} despesa(s) exportada(s) com sucesso para "${outputFilePath}".`);
}

function main() {
  const argv = process.argv.slice(2);

  if (argv.length === 0) {
    printHelp();
    process.exit(0);
  }

  const [command, ...args] = argv;

  try {
    switch (command.toLowerCase()) {
      case 'add':
        handleAdd(args);
        break;

      case 'list':
        handleList();
        break;

      case 'remove':
        handleRemove(args);
        break;

      case 'summary':
        handleSummary(args);
        break;

      case 'export':
        handleExport(args);
        break;

      case 'help':
      case '--help':
      case '-h':
        printHelp();
        break;

      default:
        console.error(`Erro: Comando desconhecido "${command}".`);
        console.error('Execute "node gastos.js --help" para ver os comandos disponíveis.');
        process.exit(1);
    }
  } catch (err) {
    console.error(`Erro: ${err.message}`);
    process.exit(1);
  }
}

if (require.main === module) {
  main();
}

module.exports = {
  main,
};
