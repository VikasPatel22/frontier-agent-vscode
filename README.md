# FrontierAgent for VS Code

**Sovereign, hallucination-verified, multi-model autonomous coding & web research agent inside Visual Studio Code.**

Built on the complete Frontier Agent architecture (`frontierharness`, `loopcircuit`, `groundanchor`, `searchharnes`):
- **Multi-Provider Native Adapter**: Connect **Google Gemini**, **Anthropic Claude**, **OpenAI**, **OpenRouter**, **DeepSeek**, **Groq**, **Local Ollama**, or any custom OpenAI-compatible URL (`vLLM`, `LM Studio`, `Together`). API keys are stored encrypted via VS Code `SecretStorage`.
- **Autonomy Modes (`SAFE` · `AUTO` · `PLAN` · `YOLO`)**:
  - `SAFE`: Prompts for inline confirmation inside the sidebar before every file write, surgical edit, or shell command.
  - `PLAN`: Strictly read-only exploration & web research.
  - `AUTO` / `YOLO`: Autonomous execution with pre-mutation snapshots.
- **Surgical Diffs & Pre-Mutation Checkpoints**: Every file edit (`edit_file`) or write (`write_file`) automatically snapshots prior contents so **Undo Last Checkpoint** cleanly restores modified files and removes created ones.
- **Anti-Loop Circuit Breaker (`LoopGovernor`)**: Catches 1-step repetition, 2-step ping-pong cycles, and repeated error vortices mid-turn.
- **Deterministic GroundAnchor Verification**: Audits agent responses against gathered workspace files & web evidence and flags numerical drift or polarity inversions before output.
- **Subscription-Free Web Search (`SearchHarnes`)**: Zero-API-key DuckDuckGo + Wikipedia search cascade and HTML-to-Markdown scraping built into both the agent's tools and the Command Palette.

---

## Commands & Shortcuts

| Shortcut / Command | Description |
| :--- | :--- |
| `Ctrl+Alt+A` (`Cmd+Alt+A`) | Open FrontierAgent Sidebar |
| `Ctrl+Alt+M` (`Cmd+Alt+M`) | Cycle Autonomy Mode (`safe` → `auto` → `plan` → `yolo`) |
| `FrontierAgent: Configure Model Provider & API Key` | Select provider, model, custom base URL, and store API key in `SecretStorage` |
| `FrontierAgent: Undo Last Checkpoint` | Revert modified files and remove newly created files from the last agent step |
| `FrontierAgent: Free Web Search` | Run zero-key web search directly in VS Code |
| `FrontierAgent: GroundAnchor Verify Selection` | Audit highlighted text in the editor against the rest of the document |

---

## Local Development & Packaging

```bash
npm install
npm test
npm run compile
npx @vscode/vsce package
```

Then install the generated `.vsix` directly in VS Code via **Extensions → Install from VSIX...**.

---

## License

MIT — [Vikas Patel](https://github.com/VikasPatel22/frontier-agent-vscode)
