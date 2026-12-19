#!/bin/sh
set -eu

SCRIPT_DIR=$(CDPATH= cd "$(dirname "$0")" && pwd)
NODE_VERSION="24.24.0"
NODE_DIR="$SCRIPT_DIR/runtime/node-24"
NODE_BIN="$NODE_DIR/bin/node"
WORK=""

node_ok() {
  "$1" -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 20 ? 0 : 1)' >/dev/null 2>&1
}

if [ ! -f "$SCRIPT_DIR/deploy.js" ]; then
  echo "deploy.js not found next to macos-deploy.command" >&2
  exit 1
fi

SELECTED_NODE=""
NODE_SOURCE=""
FORCE_LOCAL="${MINEAGENT_FORCE_LOCAL_RUNTIMES:-}"

if [ -x "$NODE_BIN" ] && node_ok "$NODE_BIN"; then
  SELECTED_NODE="$NODE_BIN"
  NODE_SOURCE="项目内 runtime/node-24"
elif [ -z "$FORCE_LOCAL" ] && command -v node >/dev/null 2>&1 && node_ok node; then
  SELECTED_NODE=$(command -v node)
  NODE_SOURCE="系统 PATH"
else
  echo "未找到可用的 Node.js（需要 20 或更高版本），下载 Node.js v$NODE_VERSION ..."
  case "$(uname -m 2>/dev/null || true)" in
    x86_64|amd64)
      NODE_ARCH="x64"
      NODE_SHA256="584e8ea7a28ae61bd74d550c23883026b6febf7c0def35588a0ff62128875272"
      ;;
    arm64|aarch64)
      NODE_ARCH="arm64"
      NODE_SHA256="a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14"
      ;;
    *)
      echo "不支持的 CPU 架构；请手动安装 Node.js 20 或更高版本后重试" >&2
      exit 1
      ;;
  esac
  NODE_FILE="node-v$NODE_VERSION-darwin-$NODE_ARCH.tar.gz"
  NODE_URL="https://nodejs.org/dist/v$NODE_VERSION/$NODE_FILE"
  mkdir -p "$SCRIPT_DIR/temp"
  WORK=$(mktemp -d "$SCRIPT_DIR/temp/node-install.XXXXXX")
  trap 'rm -rf "$WORK"' 0
  trap 'exit 1' HUP INT TERM

  if command -v curl >/dev/null 2>&1; then
    if ! curl -fL --retry 3 --retry-delay 2 --connect-timeout 20 -o "$WORK/$NODE_FILE" "$NODE_URL"; then
      echo "下载 Node.js 失败；请检查网络，或手动安装 Node.js 20 或更高版本后重试" >&2
      exit 1
    fi
  elif command -v wget >/dev/null 2>&1; then
    if ! wget -O "$WORK/$NODE_FILE" "$NODE_URL"; then
      echo "下载 Node.js 失败；请检查网络，或手动安装 Node.js 20 或更高版本后重试" >&2
      exit 1
    fi
  else
    echo "需要 curl 或 wget 才能自动下载 Node.js；请安装其一，或手动安装 Node.js 20 或更高版本" >&2
    exit 1
  fi

  if command -v shasum >/dev/null 2>&1; then
    NODE_HASH=$(shasum -a 256 "$WORK/$NODE_FILE" | awk '{print $1}')
  elif command -v sha256sum >/dev/null 2>&1; then
    NODE_HASH=$(sha256sum "$WORK/$NODE_FILE" | awk '{print $1}')
  else
    echo "没有可用的 SHA-256 校验工具（shasum 或 sha256sum）" >&2
    exit 1
  fi
  if [ "$NODE_HASH" != "$NODE_SHA256" ]; then
    echo "Node.js 安装包 SHA-256 校验失败，已取消安装" >&2
    exit 1
  fi

  mkdir -p "$WORK/extract"
  if ! tar -xzf "$WORK/$NODE_FILE" -C "$WORK/extract"; then
    echo "解压 Node.js 失败" >&2
    exit 1
  fi
  NODE_TOP="$WORK/extract/node-v$NODE_VERSION-darwin-$NODE_ARCH"
  if [ ! -x "$NODE_TOP/bin/node" ] || ! node_ok "$NODE_TOP/bin/node"; then
    echo "下载的 Node.js 无法运行，未安装到运行时目录" >&2
    exit 1
  fi

  mkdir -p "$SCRIPT_DIR/runtime"
  if [ -e "$NODE_DIR" ]; then
    if ! mv "$NODE_DIR" "$WORK/old-node"; then
      echo "无法替换旧的 runtime/node-24" >&2
      exit 1
    fi
  fi
  if ! mv "$NODE_TOP" "$NODE_DIR"; then
    if [ -e "$WORK/old-node" ]; then
      mv "$WORK/old-node" "$NODE_DIR" || true
    fi
    echo "安装 Node.js 到 runtime/node-24 失败" >&2
    exit 1
  fi
  SELECTED_NODE="$NODE_BIN"
  NODE_SOURCE="项目内 runtime/node-24（新下载）"
fi

if [ -n "$WORK" ]; then
  rm -rf "$WORK"
  WORK=""
fi

printf 'Node.js %s（%s；%s）\n' "$("$SELECTED_NODE" -v)" "$NODE_SOURCE" "$SELECTED_NODE"
exec "$SELECTED_NODE" "$SCRIPT_DIR/deploy.js" "$@"
