#!/usr/bin/env bash
set -eo pipefail

if [[ $(uname -s) != Darwin ]]; then
  echo '请在 macOS 上运行此打包脚本。' >&2
  exit 1
fi

cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
nvm_script="${NVM_DIR:-$HOME/.nvm}/nvm.sh"
if [[ ! -s "$nvm_script" ]]; then
  echo '找不到 nvm。请确认已安装 nvm，并检查 NVM_DIR。' >&2
  exit 1
fi

source "$nvm_script" --no-use
if ! nvm use --silent; then
  nvm install
fi

set -u
cache_dir="$PWD/.cache"
tool_dir="$cache_dir/tooling"
export npm_config_cache="$cache_dir/npm"
export XDG_CACHE_HOME="$cache_dir"
export PNPM_HOME="$cache_dir/pnpm"
export electron_config_cache="$cache_dir/electron"
export ELECTRON_BUILDER_CACHE="$cache_dir/electron-builder"
export TMPDIR="$cache_dir/tmp"
export PATH="$tool_dir/node_modules/.bin:$PATH"
mkdir -p "$TMPDIR"

pnpm_version=12.23.0
local_pnpm="$tool_dir/node_modules/.bin/pnpm"
if [[ ! -x "$local_pnpm" || $("$local_pnpm" --version) != "$pnpm_version" ]]; then
  npm install --prefix "$tool_dir" --no-save --no-package-lock --no-audit --no-fund \
    "pnpm@$pnpm_version"
fi

"$local_pnpm" install --frozen-lockfile --store-dir "$cache_dir/pnpm-store"
"$local_pnpm" run build:mac "--config.electronDownload.cache=$electron_config_cache"
