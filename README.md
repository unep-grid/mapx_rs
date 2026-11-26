# MapX 2.0

Port of [MapX](https://www.mapx.org) to a Rust API and a React UI.
Licence: GPL-3.0-or-later.

- **Plan** (goals, architecture, milestones): [PLAN.md](PLAN.md)
- **Kanban, decisions, docs**: `backlog/` (Backlog.md)
- **Rules for agents**: [AGENTS.md](AGENTS.md)

## Follow the work

```sh
backlog browser                      # kanban in the browser, http://127.0.0.1:6420
backlog board                        # kanban in the terminal
backlog task list --plain            # all tasks
backlog milestone list               # progress per milestone
backlog decision list --plain        # technical decisions (ADR)
backlog task view task-1 --plain     # one task with notes and acceptance criteria
```

## Run the stack (available after milestone M0)

Hosts `app|api|search|mail|traefik.mapx.rs` must point to `127.0.0.1` in `/etc/hosts`.

```sh
npm run stack:up     # docker stack behind Traefik
npm run dev          # API + app in watch mode
npm run check        # quality gate; last line must be "gate exit=0"
npm run stack:down
```

## Resume an agent session

Start Claude Code in this folder and say `continue`: the agent follows the
work loop in [AGENTS.md](AGENTS.md), picking the next **To Do** task of the
current milestone on the board.

## Reference material (git-ignored, read-only)

| Folder          | Content                                  |
|-----------------|------------------------------------------|
| `_mapx/`        | Legacy code base (reference only)        |
| `_mapx_doc/`    | Legacy documentation and screenshots     |
| `_design_ref/`  | UI grammar inspiration                   |
| `_legacy_data/` | Small PostgreSQL dump and user data      |
