# Friendo Finanças

Aplicativo desktop Windows **100% local e offline** para controle financeiro **Pessoal (PF)** e **Empresarial (PJ)**, com assistente inicial em 4 passos, cartões de crédito pós-pagos completos, ícones dos principais bancos brasileiros, ponte pronta para o **Antigravity** instalado no PC e **atualizações automáticas via GitHub Releases**.

## Recursos principais

- **Modo claro como padrão** (papel quente `#f3e6d1`, cartões `#fff9ef`, grafite `#25282f`, acento cereja `#d8304b`), com tema escuro opcional em **Ajustes**.
- **Configuração inicial em 4 passos**: perfil e titularidade (para detectar transferências próprias), contas PF/PJ com 37 instituições e carteiras, cartões de crédito pós-pagos e conexão opcional com o **Antigravity**.
- **Separação Pessoal x Empresarial**: seletor global (`Pessoal` | `Empresa` | `Geral`), contas, categorias, contas fixas, orçamentos, metas e empréstimos separados por perfil, DRE simplificada da empresa e fluxo de **Retirada / Pró-labore**.
- **Cartões de crédito reais (pós-pagos)**: limite total, utilizado e disponível, fechamento, vencimento, melhor dia de compra, compras parceladas distribuídas automaticamente nas próximas faturas e pagamento total ou parcial sem duplicar despesas.
- **Planejamento e simulador**: projeção de sobra até o fim do mês, simulador **Posso comprar?** (à vista ou parcelado no cartão), contas fixas com quitação em 1 clique, orçamento por categoria, metas e empréstimos.
- **Ponte para Antigravity local**: comando `friendo-cli` (funciona mesmo com o app fechado, criando backup automático do SQLite antes de toda gravação), API HTTP restrita a `127.0.0.1:3488`, importação de extratos OFX/CSV e JSON da IA, além de gerador de prompt personalizado dentro do app.
- **Atualização automática pelo GitHub**: ao abrir o aplicativo instalado, o Friendo Finanças verifica novas versões em [GitHub Releases](https://github.com/creachec/friendo-financas/releases), baixa em segundo plano e aplica na reinicialização com backup automático do banco de dados.

## Privacidade

- Todos os dados financeiros ficam **exclusivamente no banco SQLite local** do seu computador.
- Nenhuma transação, saldo, CPF/CNPJ ou extrato sai do seu PC.
- A única comunicação externa do aplicativo é a consulta pública ao GitHub Releases para verificar atualizações de versão.

## Instalação (Windows)

1. Baixe o instalador `Friendo-Financas-*-Setup.exe` na página de [Releases](https://github.com/creachec/friendo-financas/releases).
2. Execute o instalador em português e conclua os 4 passos iniciais.
3. Atualizações futuras chegam automaticamente dentro do próprio aplicativo (ou manualmente em **Ajustes → Atualizações**).

## Desenvolvimento e build

```powershell
npm install
npm run verify      # typecheck + testes Vitest + build Vite/Electron + auditoria de privacidade
npm run dist:win    # gera instalador NSIS, blockmap e latest.yml em release/
```

### Publicando uma nova versão

1. Atualize `"version"` em `package.json` (ex.: `1.0.1`).
2. Crie e envie a tag Git correspondente (`git tag v1.0.1 && git push origin main --tags`).
3. O workflow GitHub Actions (`.github/workflows/release.yml`) compila, valida e publica automaticamente o Release com o instalador, `.blockmap` e `latest.yml`, distribuindo a atualização para todos os aplicativos instalados.
