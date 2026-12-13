# Segurança

## Segredos

- Nunca versione `.env`, tokens, senhas, dumps de produção ou credenciais de clientes.
- Gere valores aleatórios exclusivos por ambiente para `ADMIN_PASSWORD`, `DB_PASSWORD` e `JWT_SECRET`.
- Em produção, `JWT_SECRET` deve ter no mínimo 64 caracteres.
- O Compose falha quando variáveis essenciais não estão definidas; não há senhas de fallback para produção.
- Rotacione credenciais após suspeita de exposição e invalide sessões existentes.

## Controles implementados

- Hash de senha com bcrypt e fator de custo 12.
- Política mínima de 12 caracteres para troca de senha.
- Rate limit no endpoint de login.
- CORS com allowlist configurável; não utilizar wildcard em produção.
- Helmet, limite de tamanho de payload JSON e tratamento centralizado de erros.
- API e PostgreSQL sem portas publicadas diretamente no host.
- Container backend sem root, filesystem somente leitura, capacidades removidas e no-new-privileges.
- Healthchecks, limites de rotação de logs e volume persistente do PostgreSQL.
- Backup do banco sem inclusão de segredos de ambiente.

## Implantação pública

A aplicação deve ficar atrás de um proxy HTTPS com TLS válido. Configure domínio, certificados, firewall, monitoramento e armazenamento externo criptografado para backups. Restrinja o acesso administrativo e aplique atualizações de segurança regularmente.

## Dados e demonstrações

Use dados fictícios em apresentações. Não compartilhe arquivos `.env`, tokens, dumps ou registros pessoais com terceiros. Faça restaurações de teste em ambiente isolado antes de depender de um backup.

## Reportar vulnerabilidade

Não publique detalhes de vulnerabilidades exploráveis em issues públicas. Encaminhe o relato diretamente ao mantenedor do repositório com passos de reprodução e impacto.