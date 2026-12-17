# Agent Bubbles

Watch your Claude Code subagents work, live. Every agent is a bubble: its colour shows what it is doing, its size shows how much it has written, and its eyes follow the file it is working on. The busiest files sit in the middle, and a dot flies to a file each time an agent edits it.

![Twelve made-up agents working on a to-do app](screenshot.png)

## Run it

Needs Node 18 or newer. There is nothing to install.

```
git clone https://github.com/WynandVStaden/agent-bubbles
cd agent-bubbles
node server.js
```

Open http://localhost:4321, then start some subagents in Claude Code. They appear within a few seconds. Click a bubble to follow one agent.

To see it without any agents, run `node server.js --demo`.

## Options

| Option | What it does |
| --- | --- |
| `--port 4321` | Port to use |
| `--session ID` | Only agents started by this session |
| `--since 60` | Only agents active in the last 60 minutes |
| `--private` | Hide file names, commands and messages, for streaming or screenshots. One-word agent names still show. |
| `--root DIR` | Where transcripts live, if not `~/.claude/projects` |
| `--demo` | Made-up agents; no transcripts are read |

## Naming your agents

Start an agent's prompt with a line like this and the bubble takes the name:

```
Agent: Ada | Fixes the parser
```

Agents in a workflow can use a label like `Ada: Fixes the parser` instead. Otherwise the bubble shows the agent's description.

## Your data

Claude Code already writes a transcript of every subagent to your computer. This reads those files and changes nothing. The server only answers on your own machine and sends nothing anywhere. The page does show file names, commands and snippets of what agents say, so use `--private` before you share your screen.

The transcript format is not documented and may change between Claude Code versions. If bubbles stop appearing after an update, please open an issue.

This is an unofficial project, not made by Anthropic.

## Licence

MIT
