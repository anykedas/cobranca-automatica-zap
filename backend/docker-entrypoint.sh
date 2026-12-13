#!/bin/sh
set -eu

echo "[Backend Entrypoint] Validando configuracoes e dados iniciais..."
tsx prisma/seed.ts

echo "[Backend Entrypoint] Iniciando API..."
exec node dist/index.js