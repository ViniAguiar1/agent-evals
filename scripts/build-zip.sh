#!/usr/bin/env bash
# Builds dist/agent-evals.zip for claude.ai / Claude Desktop skill upload.
# The archive must hold the skill directory at its top level
# (agent-evals/SKILL.md), not a bare SKILL.md.
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf dist && mkdir -p dist
(cd skills && zip -rq ../dist/agent-evals.zip agent-evals -x '*/__pycache__/*' '*.DS_Store')
unzip -l dist/agent-evals.zip | tail -n +4 | head -n 5
echo "→ dist/agent-evals.zip"
