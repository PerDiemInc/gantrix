# @gantrix/skill-forge

Writes a set of SKILL.md folders for building a startup, then improves each one in a loop until it passes review.

```sh
npm run skills:forge -- --list
npm run skills:forge -- --skills idea-validation,pricing-strategy --max-rounds 4
npm run skills:forge                 # all ten skills, written to ./skill-forge-out
```

Needs `claude` and `codex` logged in on this machine (no API keys) and Ollama running.

## The loop, per skill

1. Claude drafts the skill. Format errors go straight back to the author to fix.
2. The local Ollama model (default `qwen3:8b`) follows the skill on two realistic tasks, with no tools.
3. Claude and ChatGPT each review the skill and the local model's actual output and score it 0 to 10.
4. It passes when the format is clean, the local output contains every required idea and both scores reach `--threshold` (default 8.5).
5. If not, ChatGPT and Claude revise in turn using both reviews. It stops at `--max-rounds`, or when `--patience` rounds pass without improvement.

The best round is written to `<out>/<skill>/SKILL.md`; every round and each review go to `rounds/` and `report.json`. Skills that already passed are skipped unless `--force`. Copy the folders you want into `GANTRIX_SKILLS_DIR`.

Options: `--local-model`, `--ollama-url`, `--claude-model`, `--chatgpt-model`, `--threshold`, `--max-rounds`, `--patience`, `--out`, `--force`.
