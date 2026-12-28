#!/bin/bash
# Frontend CI Script - Single source of truth for all checks
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"
cd "$PROJECT_ROOT"

RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'; BLUE='\033[0;34m'; NC='\033[0m'
FAILED=0

log_info() { echo -e "${GREEN}✓${NC} $1"; }
log_error() { echo -e "${RED}❌${NC} $1"; }
log_warn() { echo -e "${YELLOW}⚠️${NC} $1"; }
log_section() { echo -e "\n${BLUE}=== $1 ===${NC}"; }

check_node_version() {
    if ! command -v node &> /dev/null; then
        log_error "Node.js is not installed"; return 1
    fi
    NODE_VERSION=$(node -v | cut -d'v' -f2 | cut -d'.' -f1)
    if [ "$NODE_VERSION" -lt 22 ]; then
        log_warn "Node.js version is $(node -v), but CI uses Node.js 22"
    fi
    return 0
}

clean_next() {
    log_section "Cleaning .next Directory"
    if [ -d ".next" ]; then
        rm -rf .next
        test ! -e .next || { log_error "Cannot remove .next directory (check ownership: ls -la .next)"; exit 1; }
        log_info "Removed .next directory"
    else
        log_info ".next directory does not exist"
    fi
}

install_deps() {
    log_section "Installing Dependencies"
    if ! command -v pnpm &> /dev/null; then
        log_error "pnpm is not installed. Install with: npm install -g pnpm"
        FAILED=1; return 1
    fi
    if [ "$CI" = "true" ]; then
        if ! pnpm install --frozen-lockfile; then
            log_error "Failed to install dependencies with --frozen-lockfile"
            FAILED=1; return 1
        fi
    else
        if ! pnpm install; then
            log_error "Failed to install dependencies"
            FAILED=1; return 1
        fi
    fi
    log_info "Dependencies installed"
}

run_typecheck() {
    log_section "TypeScript Check"
    check_node_version || return 1
    install_deps || return 1
    if ! pnpm typecheck; then
        log_error "TypeScript check failed!"; FAILED=1
    else
        log_info "TypeScript check passed"
    fi
}

run_test() {
    log_section "Frontend Data-Wiring Tests (Vitest)"
    check_node_version || return 1
    install_deps || return 1
    if ! pnpm test; then
        log_error "Frontend tests failed!"; FAILED=1
    else
        log_info "Frontend tests passed"
    fi
}

run_lint() {
    log_section "ESLint"
    check_node_version || return 1
    install_deps || return 1
    if ! pnpm lint; then
        log_error "Linter failed!"; FAILED=1
    else
        log_info "Linter passed"
    fi
    run_design
    run_api_type_collisions
    run_api_path_guard
    run_client_api_readonly
}

run_api_type_collisions() {
    log_section "API Type Name-Collision Gate (禁止手写复制 OpenAPI 生成类型)"
    check_node_version || return 1
    if ! node scripts/check-api-type-collisions.mjs; then
        log_error "发现与 OpenAPI Generated Types 重名的手写 API 类型！请改用一行 alias 绑定 @/types/generated/schema"; FAILED=1
    else
        log_info "API type name-collision check passed"
    fi
}

run_api_path_guard() {
    log_section "API 路径前缀（服务端接口必须以 /api/v1 开头）"
    local hits
    hits=$(git -C "$PROJECT_ROOT" ls-files -- src/lib/api/server src/actions \
        | while IFS= read -r f; do
            [ -f "$PROJECT_ROOT/$f" ] || continue
            grep -nE 'getApiBaseUrl\(\)\}/(safety|quality|production|hr|warehouse|procurement|equipment|identity|system|shared|agent)/' "$PROJECT_ROOT/$f" || true
        done)
    if [ -n "$hits" ]; then
        echo "$hits"
        log_error "发现缺少 /api/v1 前缀的服务端 API 路径"; FAILED=1
    else
        log_info "API path prefix guard passed"
    fi
}

run_client_api_readonly() {
    log_section "Client API Read-Only Gate (禁止 src/lib/api/client 出现 HTTP 写动词)"
    check_node_version || return 1
    if [ ! -d "$PROJECT_ROOT/node_modules/typescript" ]; then
        install_deps || return 1
    fi
    if ! node scripts/check-client-api-readonly.mjs; then
        log_error "只读客户端目录发现未授权 HTTP 写动词或过期白名单！规则见 frontend/AGENTS.md「写操作必须用 Server Actions」"; FAILED=1
    else
        log_info "Client API read-only check passed"
    fi
}

run_token_sync() {
    log_section "Design Token 一致性（src/lib/design ↔ globals.css）"
    check_node_version || return 1
    if ! node scripts/check-design-token-sync.mjs; then
        log_error "Design token 与 globals.css 不一致！唯一来源是 src/lib/design，改一侧必须同步另一侧"; FAILED=1
    else
        log_info "Design token sync passed"
    fi
}

run_design() {
    log_section "Design System Gate (硬编码颜色 / !important / .ant-* 覆盖)"
    check_node_version || return 1
    if ! node scripts/design-gate.mjs; then
        log_error "Design system gate failed! 规则见 frontend/DESIGN.md §12，白名单 frontend/design-gate/baseline.json"; FAILED=1
    else
        log_info "Design system gate passed"
    fi
    run_token_sync
}

run_build() {
    log_section "Next.js Build (Docker)"
    ROOT_DIR="$(cd "$PROJECT_ROOT/.." && pwd)"
    if ! docker compose -f "$ROOT_DIR/docker-compose.ci.yml" run --rm --build ci-build sh -c "pnpm build"; then
        log_error "Build failed!"; FAILED=1
    else
        log_info "Build passed"
    fi
}

run_clean_db() {
    log_section "Cleaning Database/Cache"
    if [ -d ".next" ]; then
        rm -rf .next
        test ! -e .next || { log_error "Cannot remove .next directory (check ownership: ls -la .next)"; exit 1; }
        log_info "Removed .next directory"
    fi
    if [ -d "node_modules" ]; then
        rm -rf node_modules
        log_info "Removed node_modules directory"
    fi
    log_info "Clean complete"
}

# ── Parse arguments ──
SUBCOMMANDS=()
for arg in "$@"; do
    case "$arg" in
        --help|-h)
            echo "Usage: $0 [typecheck|lint|test|design|token-sync|api-types|client-readonly|build|clean-db]"
            echo ""
            echo "Domain CI checks. Cross-project checks (openapi, e2e) at root: scripts/ci.sh"
            echo ""
            echo "Commands:"
            echo "  typecheck       - Run TypeScript type check"
            echo "  lint            - Run ESLint + Design System gate + token sync + API type collision + client read-only guard"
            echo "  test            - Run Vitest data-wiring test suite"
            echo "  design          - Run Design System gate + token sync (颜色 / !important / .ant-*)"
            echo "  token-sync      - Check src/lib/design ↔ globals.css consistency"
            echo "  api-types       - Check src/types/ for handwritten collisions with generated OpenAPI schemas"
            echo "  client-readonly - Check src/lib/api/client/ for forbidden HTTP write verbs"
            echo "  build           - Run Next.js build"
            echo "  clean-db        - Clean .next and node_modules"
            exit 0
            ;;
        -*) echo "Unknown option: $arg"; exit 1 ;;
        *) SUBCOMMANDS+=("$arg") ;;
    esac
done

if [ ${#SUBCOMMANDS[@]} -eq 0 ]; then
    echo "Usage: $0 [typecheck|lint|test|design|token-sync|api-types|client-readonly|build|clean-db]"
    echo "Cross-project checks (openapi, e2e) at root: scripts/ci.sh"
    exit 1
fi

for cmd in "${SUBCOMMANDS[@]}"; do
    case "${cmd}" in
        typecheck) run_typecheck ;;
        lint)      run_lint ;;
        test)      run_test ;;
        design)    run_design ;;
        token-sync) run_token_sync ;;
        api-types)  run_api_type_collisions ;;
        client-readonly) run_client_api_readonly ;;
        build)     run_build ;;
        clean-db)  run_clean_db ;;
        *) echo "Unknown command: ${cmd}"; exit 1 ;;
    esac
done

echo ""
if [ $FAILED -eq 0 ]; then
    log_info "All checks passed!"; exit 0
else
    log_error "Some checks failed!"; exit 1
fi
