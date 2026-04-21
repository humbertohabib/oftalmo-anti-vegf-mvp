# Oftalmo anti-VEGF MVP

MVP multiplataforma em português do Brasil para organização e acompanhamento de pacientes em tratamento intravítreo com anti-VEGF.

O foco do produto é reduzir perda de seguimento e quebra de ciclo terapêutico, conectando médico, clínica/secretaria e paciente em uma rotina simples de agenda, protocolo e alertas.

## Funcionalidades

- Cadastro de pacientes com contato, diagnóstico, olho tratado, medicação e consentimento de notificação.
- Histórico de aplicações intravítreas.
- Protocolos:
  - Tratar e Estender (T&E)
  - Intervalo fixo mensal/bimestral
  - PRN
- Sugestão automática de próxima aplicação ou reavaliação.
- Controle de pacientes atrasados e próximos do prazo.
- Dashboard com pacientes ativos, atrasados, próximos e taxa de adesão.
- Simulação de alertas para WhatsApp, push e equipe interna.
- Interface responsiva com comportamento PWA para uso no celular, tablet ou desktop.

## Stack

- Node.js sem dependências externas.
- API HTTP nativa.
- Banco de dados em memória para o MVP.
- Frontend HTML, CSS e JavaScript puros.
- PWA com manifest e service worker.
- Preparado para deploy no Render.

## Como rodar localmente

```bash
npm start
```

Acesse:

```text
http://localhost:3000
```

Ao iniciar, o MVP carrega uma base de demonstração em memória com pacientes simulados em diferentes cenários: em dia, atrasados, próximos do prazo, PRN, intervalo fixo e Tratar e Estender.

## Testes

```bash
npm test
```

## Deploy no Render

Este repositório já inclui `render.yaml`.

No Render:

1. Crie um novo Blueprint ou Web Service apontando para o repositório.
2. Use Node 20.
3. Build command: `npm install`
4. Start command: `npm start`

O Render definirá a variável `PORT` automaticamente.

## Observações sobre LGPD

Este MVP evita dados excessivos e usa apenas informações operacionais mínimas. Para produção, a evolução recomendada inclui:

- Autenticação e perfis por clínica.
- Banco persistente com criptografia em repouso.
- Controle de acesso por papel.
- Trilha de auditoria persistente.
- Termos de consentimento versionados.
- Integração real com provedor de WhatsApp ou push.
- Backups, retenção e política de exclusão de dados.

## Próximos passos naturais

- Banco PostgreSQL.
- Login de médico, clínica e secretaria.
- Multi-clínica e multi-médico.
- Integração com WhatsApp Business API.
- Importação/exportação CSV.
- Relatórios por doença, droga, intervalo e adesão.
- Templates de mensagem por clínica.
