# Gastos - Gerenciador de Despesas Pessoais em Linha de Comando (CLI)

Aplicativo simples e direto em Node.js para gerenciamento de despesas financeiras pessoais, utilizando exclusivamente módulos nativos do Node.js (sem dependências externas).

Os dados são armazenados localmente no arquivo `gastos.json` na pasta de execução.

---

## 📋 Requisitos

- Node.js instalado (versão 14 ou superior).
- Não requer `npm install` nem bibliotecas externas.

---

## 🚀 Como Usar

Execute os comandos a partir do terminal utilizando `node gastos.js <comando> [argumentos]`.

### 1. Adicionar despesa (`add`)

Adiciona uma nova despesa com descrição, valor positivo, categoria e opcionalmente a data.

```bash
node gastos.js add <descricao> <valor> <categoria> [data]
```

- **`<descricao>`**: Descrição do gasto (utilize aspas duplas caso contenha espaços).
- **`<valor>`**: Valor numérico positivo (aceita ponto ou vírgula, ex: `35.50` ou `35,50`).
- **`<categoria>`**: Nome da categoria (ex: `Alimentação`, `Transporte`, `Lazer`).
- **`[data]`**: *(Opcional)* Data no formato `AAAA-MM-DD`. Se omitida, utiliza a data de hoje.

**Exemplos:**
```bash
# Data padrão (hoje):
node gastos.js add "Almoço de Negócios" 45.90 Alimentação

# Informando data específica:
node gastos.js add Uber 28.50 Transporte 2026-11-10
```

---

### 2. Listar despesas (`list`)

Exibe todas as despesas cadastradas em uma tabela formatada, com valores no padrão brasileiro (`R$ 1.234,56`).

```bash
node gastos.js list
```

**Exemplo de saída:**
```
ID   Data         Descrição              Categoria       Valor
-------------------------------------------------------------------
1    2026-11-15   Almoço de Negócios     Alimentação     R$ 45,90
2    2026-11-10   Uber                   Transporte      R$ 28,50
```

---

### 3. Remover despesa (`remove`)

Remove uma despesa existente a partir de seu ID numérico.

```bash
node gastos.js remove <id>
```

**Exemplo:**
```bash
node gastos.js remove 1
```

---

### 4. Resumo de gastos (`summary`)

Exibe o total gasto agrupado por categoria e o valor total acumulado. Permite filtrar por mês utilizando a opção `--mes AAAA-MM`.

```bash
node gastos.js summary [--mes AAAA-MM]
```

**Exemplos:**
```bash
# Resumo geral:
node gastos.js summary

# Resumo filtrado por mês:
node gastos.js summary --mes 2026-11
```

**Exemplo de saída:**
```
Total gasto por categoria:
- Alimentação: R$ 45,90
- Transporte: R$ 28,50

Total geral: R$ 74,40
```

---

### 5. Exportar despesas para CSV (`export`)

Exporta todas as despesas cadastradas para um arquivo CSV com cabeçalho (`id,data,descricao,categoria,valor`) e utilizando ponto e vírgula (`;`) como separador.

```bash
node gastos.js export <arquivo.csv>
```

**Exemplo:**
```bash
node gastos.js export despesas.csv
```

---

## 📁 Estrutura do Projeto

- **`storage.js`**: Módulo de persistência para leitura e escrita segura no arquivo `gastos.json`.
- **`expenses.js`**: Regras de negócio, validações (datas, valores, tipos), incremento de IDs e cálculos.
- **`gastos.js`**: Ponto de entrada CLI, análise de argumentos e formatação de saídas no terminal.
- **`gastos.json`**: Base de dados local em formato JSON gerada automaticamente.
