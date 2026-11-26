
<!-- BACKLOG.MD GUIDELINES START -->
<!-- backlog.md-instructions-version: 1.57.4 -->
<CRITICAL_INSTRUCTION>

## Backlog.md Workflow

This project uses Backlog.md for task and project management.

**At the beginning of each conversation in this project, run `backlog instructions overview` before answering or taking action. Re-read it only if you have not read it yet in the current conversation.**

Use the overview to decide whether to search, read, create, or update Backlog tasks.

Before task lifecycle actions, read the matching detailed guide:
- `backlog instructions task-creation` before creating or splitting tasks
- `backlog instructions task-execution` before planning, changing status or assignee, adding a plan or implementation notes, or implementing task work
- `backlog instructions task-finalization` before checking acceptance criteria, writing final summaries, or moving tasks to terminal statuses

Use `backlog <command> --help` before running unfamiliar commands. Help shows options, fields, and examples.

Do not edit Backlog task, draft, document, decision, or milestone markdown files directly. Use the `backlog` CLI so metadata, relationships, and history stay consistent.

</CRITICAL_INSTRUCTION>
<!-- BACKLOG.MD GUIDELINES END -->

# Project rules — MapX 2.0

Read `PLAN.md` first. Work is tracked in Backlog.md; choices are Backlog decisions.

## Work loop (on "continue")

1. `backlog task list --status "In Progress" --plain`; resume it, else take the top To Do task of the current milestone whose dependencies are Done.
2. Set it In Progress, write the plan in the task.
3. Create a git worktree + branch for the task.
4. Tests first, then implementation (coder agent).
5. Review by a second agent; fix findings.
6. Run `npm run check`; read the line `gate exit=<code>` itself and continue only on `gate exit=0`.
7. `git merge --ff-only` into `main`, remove the worktree.
8. Check acceptance criteria, write the final summary, set the task Done.
9. Compact context before the next task.

Blocked on a choice: record it as a proposed Backlog decision with a default, move to another task.

## Rules

- Commits: one-line Conventional Commits, no body, no Co-Authored-By or any trailer.
- Legacy (`_mapx/`, `_mapx_doc/`) is reference only: never copy, wrap or run legacy code in the product.
- SQL only through typed `sqlx` queries; never build SQL from strings.
- Never touch the legacy stack (`../mapx`, `*.mapx.localhost:8880`), secrets or env files; ask the user.
- Ask before anything irreversible or outward: push, prod data, deleting data.
- Context hygiene: never print dumps or large outputs; scripts output summaries; large data stays out of git.
