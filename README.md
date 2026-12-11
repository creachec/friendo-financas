<div align="center">
  <img src="./src/renderer/assets/friendo.svg" alt="Friendo Finanças" width="76" height="76" />
  <h1>Friendo Finanças</h1>
  <p><strong>Automatize seus lançamentos com IA e organize suas finanças pessoais e empresariais em um aplicativo Windows 100% local.</strong></p>
  <p>
    Envie prints de comprovantes, faturas ou extratos para a sua IA local — o Friendo Finanças registra, parcela, separa PF de PJ e projeta o seu mês direto no banco SQLite do seu computador, sem nuvem e sem assinatura.
  </p>

  <p>
    <a href="https://github.com/creachec/friendo-financas/releases/latest">
      <img src="https://img.shields.io/github/v/release/creachec/friendo-financas?label=Download%20Windows&color=d8304b&style=for-the-badge" alt="Baixar última versão para Windows" />
    </a>
    <img src="https://img.shields.io/badge/100%25%20Local-SQLite%20Offline-25282f?style=for-the-badge" alt="100% Local e Offline" />
    <img src="https://img.shields.io/badge/IA%20Local-Antigravity%20%7C%20friendo--cli-2f6f4e?style=for-the-badge" alt="Automação com IA Local" />
    <a href="./LICENSE">
      <img src="https://img.shields.io/badge/Licen%C3%A7a-MIT-6b7280?style=for-the-badge" alt="Licença MIT" />
    </a>
  </p>

  <p>
    <a href="#demonstração-em-vídeo">Demonstração</a> ·
    <a href="#automatização-com-ia">Automatização com IA</a> ·
    <a href="#organização-financeira-pf--pj">Organização financeira</a> ·
    <a href="#privacidade-e-segurança">Privacidade</a> ·
    <a href="#instalação-windows">Instalação</a> ·
    <a href="#desenvolvimento-e-build">Desenvolvimento</a>
  </p>
</div>

---

## Demonstração em vídeo

Assista ao passo a passo completo em **3 min 19 s** (instalação, assistente em 4 passos, organização PF/PJ, cartões pós-pagos, planejamento, simulador **Posso comprar?** e automação com **Antigravity** na prática):

https://github.com/user-attachments/assets/cb1fb777-41db-4b8c-b888-3b0b1fe76ee6

> Ative o som no player acima para acompanhar a narração completa. Todos os valores e contas mostrados no vídeo são fictícios.

---

## Automatização com IA

Em vez de preencher planilhas ou lançar gasto por gasto manualmente, o **Friendo Finanças** foi construído para trabalhar junto com a sua IA local (**Antigravity**, Codex, Claude Code ou qualquer agente com terminal no Windows).

```mermaid
flowchart LR
  A["Print, comprovante,<br/>extrato ou frase"] --> B["IA local<br/>(Antigravity / agente)"]
  B --> C["friendo-cli<br/>(backup + validação)"]
  C --> D["Banco SQLite<br/>100% no seu PC"]
  D --> E["App atualizado<br/>PF · PJ · Cartões · Plano"]
```

### Como funciona na prática

1. **Ative em 1 clique no app:** no passo 4 do assistente inicial (ou em **Ajustes → Antigravity**), clique em **Ativar `friendo-cli` no Windows** e depois em **Copiar prompt pronto**.
2. **Prompt personalizado automaticamente:** o aplicativo monta o prompt já preenchido com os slugs das suas contas reais, seus cartões (fechamento, vencimento e limite), categorias e regras contábeis.
3. **Mande prints, PDFs ou mensagens para a IA:** a partir daí, basta enviar o comprovante ou escrever o que gastou — a IA lê, classifica e grava com segurança.

### O que você pode delegar à IA

| Tarefa do dia a dia | O que a IA faz pelo `friendo-cli` |
| --- | --- |
| **Prints de Pix, cupons e notificações** | Extrai valor, data, estabelecimento, conta e categoria e lança direto no banco local. |
| **Compras parceladas no cartão** | Informa quantidade de parcelas (`Nx`) e o app distribui cada parcela na fatura do mês certo, abatendo o limite. |
| **Extratos bancários e lotes** | Importa arquivos `OFX`, `CSV` e `JSON` em lote com prévia (`--dry-run`) e proteção contra duplicidade. |
| **Pagamento de fatura sem duplicar** | Usa `pay-invoice` para quitar fatura total ou parcial sem contar a compra duas vezes como despesa. |
| **Pró-labore e transferências próprias** | Registra retiradas da PJ para a PF (`retirada_prolabore`) e transferências entre contas sem inflar gastos do negócio. |
| **Consultas rápidas e revisão** | Consulta resumo do mês por perfil (`Pessoal`, `Empresa`, `Geral`), saldos e fila **A revisar**. |

### Projetado para automação segura

- **Funciona com o app fechado:** o comando `friendo-cli` opera direto no SQLite local, sem precisar deixar a janela aberta.
- **Backup automático antes de gravar:** toda operação de escrita cria antes uma cópia consistente do banco SQLite (mantendo histórico rotativo de backups automáticos).
- **Idempotência por `externalRef`:** se o mesmo print ou extrato for enviado novamente, o aplicativo reconhece a duplicidade e evita lançamentos repetidos.
- **API HTTP estritamente local:** quando o aplicativo está aberto, também expõe uma API REST somente em `127.0.0.1:3488` (nunca `0.0.0.0`), protegida por token `Bearer` gerado localmente.

### Comandos oficiais da CLI (`friendo-cli`)

| Comando | O que faz |
| --- | --- |
| `friendo-cli context` | Lista perfil, contas, cartões, datas de fatura e categorias configuradas |
| `friendo-cli summary --scope all` | Retorna o resumo financeiro do mês (`--scope pessoal\|pj\|all`, `--month AAAA-MM`) |
| `friendo-cli record <arquivo.json>` | Grava 1 lançamento (despesa, receita, transferência, pró-labore ou parcelado no cartão) |
| `friendo-cli record-batch <arquivo.json> [--dry-run]` | Grava vários lançamentos em lote, com simulação prévia opcional |
| `friendo-cli pay-invoice <arquivo.json>` | Registra pagamento total ou parcial de fatura sem duplicar despesas |
| `friendo-cli import <arquivo> --account <slug> [--commit]` | Prévia ou importação real de extratos `OFX`, `CSV` ou `JSON` |
| `friendo-cli review` | Lista lançamentos pendentes na fila de revisão |
| `friendo-cli update <id> <arquivo.json>` | Atualiza categoria, tipo, data, notas ou confirma um lançamento |
| `friendo-cli backup` | Gera backup consistente imediato do banco SQLite |

<details>
<summary><strong>Ver exemplos de JSON aceitos pela CLI e pela API local</strong></summary>

**Compra parcelada no cartão (6x de R$ 150,00 = R$ 900,00):**

```json
{
  "account": "nubank-cartao",
  "amountCents": -90000,
  "date": "2026-04-10",
  "type": "despesa",
  "merchant": "Loja Exemplo",
  "description": "Compra parcelada",
  "category": "compras-online",
  "installmentsCount": 6,
  "installmentAmountMode": "total",
  "externalRef": "antigravity:2026-04-10:cartao:90000:loja-exemplo-6x"
}
```

**Retirada / Pró-labore da empresa (PJ) para conta pessoal (PF):**

```json
{
  "account": "inter-pj",
  "destinationAccount": "nubank-pessoal",
  "amountCents": -250000,
  "date": "2026-04-10",
  "type": "retirada_prolabore",
  "description": "Retirada pró-labore",
  "externalRef": "antigravity:2026-04-10:prolabore:250000"
}
```

**Pagamento de fatura de cartão (total ou parcial):**

```json
{
  "cardAccount": "nubank-cartao",
  "paymentAccount": "nubank-pessoal",
  "invoiceMonth": "2026-05",
  "amountCents": 125000,
  "date": "2026-05-05",
  "externalRef": "antigravity:fatura:2026-05:125000"
}
```

</details>

---

## Organização financeira (PF + PJ)

O aplicativo combina a velocidade da automação por IA com uma interface limpa e completa para acompanhar tudo no dia a dia, sem depender de planilhas.

### Separação real entre Pessoal e Empresa
- **Seletor global (`Pessoal` | `Empresa` | `Geral`):** alterne a visão em um clique sem misturar contas, orçamentos, metas ou empréstimos.
- **Visão do negócio (PJ):** acompanhe caixa da empresa, faturamento, custos operacionais, lucro operacional (DRE simplificada) e retiradas.
- **Fluxo de Pró-labore:** o dinheiro sai da conta PJ e entra na conta PF como par vinculado, sem distorcer o custo da empresa nem a renda do negócio.

### Cartões de crédito pós-pagos de verdade
- **Controle completo de limite:** limite total, utilizado e disponível atualizados automaticamente conforme compras e pagamentos.
- **Ciclo real de faturas:** dia de fechamento, vencimento, melhor dia de compra e visualização das faturas abertas, fechadas e futuras.
- **Parcelamento automático:** lance uma compra em `Nx` e cada parcela cai automaticamente na fatura correta.
- **Pagamento sem contagem dupla:** pagar a fatura total ou parcialmente libera o limite e registra o débito na conta bancária sem duplicar o gasto.

### Planejamento do mês e simulador "Posso comprar?"
- **Projeção até o fim do mês:** combina saldo atual, entradas previstas, contas fixas pendentes, faturas, empréstimos e orçamento restante para mostrar quanto deve sobrar.
- **Simulador _Posso comprar?_:** teste antes de decidir uma compra (à vista no saldo dos próximos 30 dias ou parcelada nas próximas faturas do cartão).
- **Contas fixas, orçamento, metas e empréstimos:** quitação de contas fixas em 1 clique, limites mensais por categoria com barras de progresso, metas com acompanhamento (reserva, viagem, equipamento, pessoal) e controle de empréstimos.

### Relatórios, bancos brasileiros e experiência diária
- **37 instituições brasileiras offline:** ícones vetoriais prontos para bancos tradicionais, bancos digitais, contas PJ, maquininhas, carteiras internacionais/cripto (**Wise**, **Nomad**, **Binance**), vales/benefícios (**iFood**, **Alelo**, **Pluxee**, **Ticket**, **VR**, **Flash**, **Caju**) e dinheiro em espécie.
- **Relatórios e comparativos:** evolução mensal, comparação por categoria contra o mês anterior, maiores destinos e divisão dinheiro/débito vs. cartão de crédito.
- **Conforto visual e discrição:** modo claro em papel quente como padrão, modo escuro em **Ajustes**, botão de **ocultar valores** na barra superior, backups automáticos ao abrir e fechar o app e **atualizações automáticas via GitHub Releases**.

---

## Privacidade e segurança

| Aspecto | Como o Friendo Finanças funciona |
| --- | --- |
| **Armazenamento** | 100% em banco **SQLite local** no seu computador Windows. |
| **Nuvem e telemetria** | **Zero.** Nenhuma transação, saldo, CPF, CNPJ ou extrato sai do seu PC. |
| **Acesso da IA** | Exclusivamente local (`friendo-cli` e API restrita a `127.0.0.1` com token local). |
| **Conexão com internet** | Apenas a checagem pública no [GitHub Releases](https://github.com/creachec/friendo-financas/releases) para verificar atualizações do aplicativo. |
| **Backups** | Automáticos ao abrir/fechar o aplicativo, antes de cada gravação da CLI e sob demanda em 1 clique em **Ajustes → Backup**. |

---

## Instalação (Windows)

1. Baixe o instalador `Friendo-Financas-*-Setup.exe` na página de [**GitHub Releases**](https://github.com/creachec/friendo-financas/releases/latest).
2. Execute o instalador em português e conclua o **assistente inicial em 4 passos**:
   - **Passo 1:** Perfil (nome, modo empresarial opcional, empresa, CPF/CNPJ salvos apenas localmente).
   - **Passo 2:** Contas bancárias, carteiras e saldos iniciais (37 instituições com ícones).
   - **Passo 3:** Cartões de crédito pós-pagos (limite, fechamento e vencimento).
   - **Passo 4:** Ativação do `friendo-cli` no Windows e cópia do prompt pronto para o **Antigravity**.
3. Atualizações futuras chegam automaticamente dentro do aplicativo (ou sob demanda em **Ajustes → Atualizações**).

> **Nota sobre o Windows SmartScreen:** por ser um projeto open-source sem certificado pago de assinatura de código, o Windows pode exibir um aviso na primeira instalação. Clique em **Mais informações → Executar assim mesmo**.

---

## Desenvolvimento e build

Stack: **Electron 35** · **React 19** · **TypeScript** · **Vite 6** · **SQLite (`node:sqlite`)** · **Vitest**.

```powershell
npm install
npm run verify      # typecheck + testes Vitest + build Vite/Electron + auditoria de privacidade
npm run dist:win    # gera instalador NSIS, .blockmap e latest.yml em release/
```

### Publicando uma nova versão

1. Atualize `"version"` em `package.json` (ex.: `1.0.2`).
2. Crie e envie a tag Git correspondente (`git tag v1.0.2 && git push origin main --tags`).
3. O workflow do GitHub Actions (`.github/workflows/release.yml`) executa a verificação completa e publica automaticamente a release com o instalador, `.blockmap` e `latest.yml` para entrega via auto-update.
