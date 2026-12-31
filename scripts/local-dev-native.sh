#!/usr/bin/env bash
# 本机原生开发栈启动脚本（非 Docker）。
#
# 适用场景：本机没有 Docker，但需要以「工作区这份代码」运行前后端，
# 访问 http://localhost:3000 —— 与容器栈不同，这里运行的是当前工作区（含未提交改动）。
#
# 前置条件（首次执行）：
#   apt-get install -y postgresql redis-server
#   安装 PostgreSQL/Redis 并确保 backend/.env 指向本机数据库与 Redis。
#
# 用法：
#   bash scripts/local-dev-native.sh start   # 启动后端 8000 与前端 3000
#   bash scripts/local-dev-native.sh stop    # 停止
#   bash scripts/local-dev-native.sh status  # 查看状态

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LOG_DIR="${REPO_ROOT}/.local-dev-logs"
PY_BIN="${PYTHON_BIN:-/root/.workbuddy/binaries/python/versions/3.12.8/bin}"
NODE_BIN="${NODE_BIN:-/root/.workbuddy/binaries/node/versions/22.12.0/bin}"

export PATH="${PY_BIN}:${NODE_BIN}:${PATH}"

start_postgres() {
  if pg_isready -h 127.0.0.1 -q 2>/dev/null; then
    echo "postgres: 已在运行"
  else
    pg_ctlcluster 18 main start 2>/dev/null || service postgresql start
    echo "postgres: 已启动"
  fi
}

start_redis() {
  if redis-cli ping 2>/dev/null | grep -q PONG; then
    echo "redis: 已在运行"
  else
    redis-server --daemonize yes --bind 127.0.0.1 --port 6379 --save ''
    echo "redis: 已启动"
  fi
}

start_backend() {
  mkdir -p "${LOG_DIR}"
  cd "${REPO_ROOT}/backend"
  nohup .venv/bin/python -m uvicorn app.main:app --host 0.0.0.0 --port 8000 \
    >"${LOG_DIR}/backend.log" 2>&1 &
  echo "backend: 已启动 (pid=$!) 日志 ${LOG_DIR}/backend.log"
}

ensure_frontend_env() {
  # 前端 server action / RSC 请求后端依赖 API_BASE_URL。
  # Docker 场景由 compose 注入；本机原生运行时必须写 frontend/.env.local，
  # 否则 lib/api/server/base.ts 的 getApiBaseUrl() 抛错，登录页报「网络异常，请稍后重试」。
  local env_file="${REPO_ROOT}/frontend/.env.local"
  if [ -f "${env_file}" ] && grep -q '^API_BASE_URL=' "${env_file}"; then
    echo "frontend env: 已存在 (.env.local)"
    return
  fi
  cat >"${env_file}" <<'ENV'
# 本地原生开发环境变量（不提交版本库：.gitignore 已忽略 .env*）
API_BASE_URL=http://127.0.0.1:8000
ENV
  echo "frontend env: 已生成 (.env.local, API_BASE_URL=http://127.0.0.1:8000)"
}

start_frontend() {
  mkdir -p "${LOG_DIR}"
  cd "${REPO_ROOT}/frontend"
  nohup pnpm dev >"${LOG_DIR}/frontend.log" 2>&1 &
  echo "frontend: 已启动 (pid=$!) 日志 ${LOG_DIR}/frontend.log"
}

stop_all() {
  pkill -f "uvicorn app.main:app" 2>/dev/null && echo "backend: 已停止" || echo "backend: 未运行"
  pkill -f "next-server" 2>/dev/null && echo "frontend: 已停止" || echo "frontend: 未运行"
}

show_status() {
  ss -lntp 2>/dev/null | grep -E ":(3000|8000|5432|6379)" || echo "没有相关端口在监听"
}

case "${1:-start}" in
  start)
    start_postgres
    start_redis
    ensure_frontend_env
    start_backend
    start_frontend
    echo
    echo "就绪后访问 http://localhost:3000"
    ;;
  stop) stop_all ;;
  status) show_status ;;
  *) echo "用法: $0 {start|stop|status}" >&2; exit 1 ;;
esac
