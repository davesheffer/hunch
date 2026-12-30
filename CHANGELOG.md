# Changelog

## 2.5.3 — 2026-12-31

Your assistant waits much less for Hunch in a large project.

- **The hooks no longer ask Git the same thing again and again** (#794). For every message and every edit, Hunch worked out several times which decisions still hold, and each time asked Git about the same commits. In a large private project on Windows that was about 300 Git processes for one edit. It now asks once, and keeps the answer for as long as the repository is unchanged. There an edit went from 7.7 to 0.6 seconds, and a message from 6.1 to 0.5 seconds. The first message of a session went from 7 to 1.3 seconds, and the first edit from 7.7 to 1 second. In two smaller projects an edit went from 0.3 or 0.4 to 0.15 seconds; another one stayed as fast as it was. Your assistant is told the same as before.

## 2.5.2 — 2026-12-30

What another worktree recorded and never committed stays out of your committed files, and the check before a commit does less work, which makes it faster in some projects.

- **Committed files hold only this checkout's records.** When you work in several worktrees of one clone, Hunch tells your assistant in each of them what the others recorded. Such a record could also end up in `CLAUDE.md`, `AGENTS.md` and the other instruction files (#783), and in the documents that `hunch export-hld`, `hunch export-adr` and `hunch wiki` make. There it could be committed on a branch that doesn't have it. These files now leave it out until it is committed. Your assistant still sees it. With `next-commit`, what this branch's next commit brings along is still included.
- **After the update, such a file may change once.** Where another worktree's record already got in, the next refresh takes it out. The numbers of exported ADRs can move then.
- **The check before a commit does less work** (#776). It no longer reads the whole Git history, and it starts fewer Git processes. How much that saves depends on the project. In a made-up project with 6,000 files on Linux it went from 3.5 to 1.7 seconds. On Windows it is about 20% faster in Hunch's own, smaller repository (1.7 to 1.4 seconds), and no faster in a large private one (1.8 seconds before and after). It still covers every file.
- **Each stable release is listed in the official MCP registry.** The registry still had 1.38.1, because listing a version was a step by hand. The release now does it itself, starting with this one.

## 2.5.1 — 2026-12-29

The Hunch plugin finds the memory of older projects, and one project whose Hunch is broken or hangs no longer takes the tools from the others. Only the plugin changed; the `hunch` command works as in 2.5.0.

- **The Hunch plugin finds the memory of older projects.** Where a project's `.hunch` had no `config.json`, the plugin said that there was no memory and brought none of it, unless the project had Hunch's own hooks. Its `manifest.json` is now enough, together with Hunch's instructions in `CLAUDE.md` or `AGENTS.md` or a connection to a separate memory repository. That repository itself is still not taken for a project.
- **One broken project no longer takes the tools from the others.** In a session above several projects, the plugin asked only the first one for its list of tools. When Hunch can't start there, or takes longer than five seconds, it now asks the next. A project whose Hunch hasn't started after a minute gets an error instead of holding up the call.
- **"Always" is kept in older projects too.** After "always update Hunch", the plugin said that the project remembers it, also where `.hunch` had no `config.json` and nothing was written. It is now saved there once the update has made that file, and is only said when it is true.

## 2.5.0 — 2026-12-28

What Hunch drafts from a commit is saved as a draft, and a worktree can go without losing its records.

- **`hunch private` and `hunch shared` ask before they set anything up.** Without a folder or an option they now show what is connected, how many records there are and what they would change, and then need a person's yes. Before, a bare `hunch private` moved the whole memory out of the project at once. **A script that runs either of them bare now stops with exit code 4 and changes nothing.** With `--repo <address>`, a folder or another option that says what you want, they act at once as before.
- **`hunch worktree remove <path>` removes a worktree and keeps its records.** Git refuses while a record there is not committed, and `--force` deletes it. This command saves every such record in Git's own folder first, checks the copies, and then lets Git remove the worktree. It lists ignored files of yours, such as `.env`, and committed files that Hunch changed there, and needs a person's yes for them. It refuses while the worktree holds work of yours, or another repository or worktree. `hunch worktree records` lists what was saved and brings it back. [How it works](docs/features/team.md#remove-one).
- **`hunch adopt-drafts --undo` takes a bulk yes back.** It shows the accepted decisions that only a capture wrote, and after a person's yes they wait as drafts again. What you confirmed, gave a topic or recorded yourself is never touched, nor what you edited or linked with this version. `--keep <ids>` leaves some accepted, `--only <ids>` takes only those. Hunch notes from now on what was adopted in bulk; for older ones it says that it can't tell. `hunch edit`, `hunch link` and `hunch restore` now leave a dated line in the evidence of such a decision.
- **A decision is linked again only to the commit that carries its change.** After a squash or a rebase, `hunch repair-provenance` could propose a commit that touched the same files and made a different change. It now compares the change itself, and says it isn't sure when several commits fit or git can't compare them.
- **A few broken files no longer stop the code graph** (#759). Up to three files of a language that can't be read are left out and named, and the rest is indexed. When the language itself can't be read here, the graph you have is kept.
- **An older Hunch never takes a project back.** `hunch integrations repair-pins` and `hunch update` refuse to set a project to an older version than its assistants already use, and `hunch doctor` says to update Hunch instead. When the memory is still in an older format, `hunch update` says so and names `hunch migrate`; it changes no records itself.
- **What Hunch drafts from a commit is saved as a draft.** Until now it was saved as `accepted`, though nobody had read it, so a later `git add -A` committed a guess as if the team had decided it. Now it is saved as `proposed`. Your assistant still sees it, marked as a draft, and it blocks nothing. It becomes a decision when you accept it with `hunch review --accept <id>`, or when your assistant records the decision itself, as it could before.
- `hunch adopt-drafts` accepts all waiting drafts at once. It now shows them and asks you first, and needs a person's yes like `hunch review --accept`. A script that runs it without one stops with exit code 4. The VS Code extension opens it in a terminal for the same reason.
- Drafts that were saved as `accepted` before 2.5.0 stay as they are. A change you cherry-pick brings its drafted decision along as a draft.
- **The code graph stays out of git.** `.hunch/symbols/` and `.hunch/edges/` are rebuilt from your code and can run to megabytes. When git doesn't have them yet, `hunch index` now adds them to the committed `.gitignore`, so no clone or branch commits them by accident. A project that already commits its graph is left as it is; `hunch quiet --apply` takes it out.
- **Memory works with review checks.** A project from before `next-commit` got a separate `hunch: …` commit after each of yours, which a review check refuses because nobody reviewed it. When you run `hunch init` again in such a project, new memory goes along with your next commit instead, reviewed and signed with it. Commit `.hunch/config.json` so your team has it too. `"auto_commit": true` keeps the separate commits, and any other choice you made stays. If your hook manager doesn't have Hunch's pre-commit lines yet, nothing changes until you add them and run `hunch init` again.
- A separate commit that Hunch makes after yours now has your commit's name and email, not the computer's. Hunch still doesn't sign it, so where commits must be verified, use `next-commit`.
- **A merge leaves the instruction files alone.** When a merge brought in memory, Hunch updated the numbers in `CLAUDE.md`, `AGENTS.md` and the like right after it. That left changed files behind and stopped merge queues. They now catch up when you run `hunch grounding --refresh`, or with the next commit that Hunch makes itself. With `next-commit` Hunch makes none, so there it is only the command. Hooks that are already installed follow this too.
- **The numbers in the instruction files say when they were counted.** `CLAUDE.md` and the like could say that the memory holds 26 decisions in a checkout that had none. They now say what the memory held when the file was last written.
- **The first session on a new machine starts without waiting for a download.** When the Hunch plugin is installed and has the same version as the project, the project's hooks start from the plugin's own copy. That first session also adds Hunch's Git hooks to the new copy of the project. `hunch update` writes the new `.claude/hunch-hook-launch.cjs`; commit it with the rest.
- **Smaller fixes from the 2.4.1 security review.** In a project inside a larger repository, Hunch now notices an ignore rule in the outer `.gitignore` that keeps its memory out of git. A warning about such a rule no longer repeats folder names from the repository. A git command that hangs no longer holds up these checks, and `hunch serve init` ignores two more kinds of lock file.
- **`hunch index` works in a clean checkout on Windows.** It could refuse files you had not changed, because it didn't see the line-ending setting that Git for Windows keeps outside the repository (#771). It also understands the other common ways to write that setting, such as `yes`, `on` or `1` (#773).
- **Only a person can bring a removed draft back as accepted.** When `hunch restore <id>` would bring back as accepted a decision that only a capture wrote, also one accepted in bulk, it now asks for a person (exit code 4 without one), as `hunch review --accept` does, and puts their signature on it. Without a person, `--status proposed` still brings it back as a draft.

## 2.4.2 — 2026-12-27

The plugin follows the rules of Claude's plugin directory.

- **The plugin's program is split into smaller, readable files**, none over 256 KB. What it does for your project stays the same.
- **The plugin no longer includes two optional features:** `hunch state`, the client for a state server you run yourself, and the `openai-compat` model endpoint. Both send a key or token to an address you set, and the directory does not allow that in a plugin. In the plugin, `hunch state` says it isn't included; with `openai-compat` selected, drafts are made without a model, and `hunch provider` says why.
- **The npm package keeps both.** If you use either one, run it from there: `npx @davesheffer/hunch state --help`.

## 2.4.1 — 2026-12-27

When git leaves the memory behind, Hunch says why.

- **A `.gitignore` line that hides the memory is named in more places.** A line such as `.hunch/` keeps your records out of git, so other clones and cloud sessions start with no memory. `hunch init` and `hunch doctor` already said so. Now `hunch update`, `hunch init --memory-only`, a session that starts with no memory and "There is no Hunch memory in this project yet" say it too, with the file, the line and the rule.
- A line that hides only one kind of record, for example `.hunch/findings/`, is reported as well. Before, only decisions were checked.
- Hunch's lock files are now ignored by the `.gitignore` block itself, so they stay out of commits in every clone. `hunch update` adds the lines.
- A project set up to publish no memory is left alone. Hunch never edits your line; it tells you which one it is.

## 2.4.0 — 2026-12-27

Faster, shorter, and for teams.

- The first message of a session is answered faster: Hunch reads the memory while you type. In a project with 650 records it took 235 ms and now takes 140; later messages went from 155 to 113. Over a whole short session Hunch's own time is a third shorter in a large project and 42% shorter in a small one, with a recent Claude Code. [All measurements](bench/README.md), beside 2.3.0 and beside no Hunch.
- Files opened many at a time bring their rules and decisions too: `cat */*.py`, a loop over files, and `cat $(git ls-files '*.py')`.
- **`hunch drift` is the one command for what is out of date.** `hunch drift --stale` lists the records whose files changed after they were last checked, and `hunch drift --resync` drafts the decisions among them again. `hunch stale` is gone. Drift itself only counts those records and does not fail for them.
- **Two current decisions on one topic: `hunch drift` finds them too, and fails in CI as before.** `hunch reconcile-topics` still works, with the same exit code, and says to use `hunch drift`.
- **`hunch remove <id>` retires a rule.** `hunch retire-constraint` did the same in other words and is gone. A person still has to do it, and the rule stays in the history with your reason.
- **`hunch landscape` is gone.** What you adopted with it stays in `.hunch/` as it was, but no longer comes along with a file.
- `hunch ui`, `hunch shortlist` and `hunch evidence-map` no longer answer with a hint.
- `hunch dna` alone prints one card: how your project is built, why, and what the memory costs in each session.
- Removed: `hunch experiment` and `hunch constitution g2`, `g3`, `scorecard`, `ingest` and `delta`. They were trial tools for Hunch's own development. For this version each still answers with what to use instead. Your records stay on disk, untouched.
- `hunch constitution bootstrap` and everything under `hunch policy` stay, and policies you turned on are still checked. If a policy can no longer be checked, Hunch says so and a strict check fails; it never passes in silence.
- A correction is a rule from the moment it is recorded, as before. Hunch no longer also makes a policy draft from it that nobody could ever turn on, so `hunch policy upgrade-correction` and its assistant tool are gone. To drop an old draft, run the command `hunch escalations` prints for it.
- The tool group `constitution-experiments` is gone from `mcp_tools`. An old setting that names it is ignored.
- When you run `hunch sync` yourself, it no longer saves the refreshed code graph in some repositories only; all repositories now behave the same.
- `hunch doctor` is a few lines when all is well. When something is wrong it names only that, the worst first, each with the one thing to do. `hunch doctor --details` prints every check as before. A script that reads doctor's lines needs `--details`; the exit codes are the same.
- `hunch uninstall` says in short what went, that your memory is kept and how to come back. `--details` lists every file. In a folder that can't be written to it says so, instead of asking you to close programs.
- `hunch init` alone brings Hunch back after `hunch uninstall` or a no. There is no file to delete first.
- `hunch update` says in plain words what it updates. You see an npm command only when a step failed and you have to run it yourself.
- `hunch sync` and `hunch doctor` tell you when husky, lefthook or another tool runs your Git hooks and Hunch's lines are not in them yet, and which file they belong in.
- `hunch import-adr` says which documents are unchanged, and "nothing changed" when none did.
- `hunch check` and the pull request report say in words why a blocking rule only reminds, for example "its files have changed since it was last confirmed".
- A mistyped file name gets one plain sentence instead of the system's error. `hunch new … --file` tells you when the file isn't there.
- A team can say who may sign: `hunch signoff --approvers dana@example.com,lior@example.com`. Rules saved by anybody else stay drafts and wait for them. Without a list everybody signs, as before.
- `hunch why <id>` shows who signed a rule or decision in a project with such a list.
- The pull request check fails when somebody who may not sign signs, changes or removes a blocking rule, or changes the list.
- **The plugin for your Claude account brings everything with it.** It downloads no packages: adding Hunch to a project and updating it use the Hunch inside the plugin. A project is updated when the plugin is newer, and never set back.
- **The plugin is half the size** and starts as fast as before.
- **Install the plugin from Claude Code too:** `/plugin marketplace add davesheffer/hunch#plugin`. Uploading the zip works as before.
- **A project with Hunch in its `package.json`** is updated by its own package manager. Your assistant shows you the command.
- **A [privacy page](docs/privacy.md)** says what Hunch reads, keeps and sends, and how to delete it.
- Faster in Claude Code 2.1.354 or newer: the checks around commands and after edits go through Hunch's server, which already runs, instead of starting a program each time. `hunch init`, `hunch update` and `hunch sync` set it up. The check before an edit works as before.
- Where that server isn't running, Hunch says so once, checks at the end of the turn what commands wrote, and uses its usual hooks on that computer from the next session on.
- A Claude Code older than 2.1.118 can't read the new settings and then reads none of the project's settings. Hunch's server says so and asks to update it.
- **The documentation is in Hebrew too**, at [hunchmemory.com/he/docs](https://www.hunchmemory.com/he/docs).

## 2.3.0 — 2026-12-26

One yes, and it takes care of itself.

- **Install once.** [A plugin for your Claude account](docs/features/plugin.md) offers Hunch in every project that has none. One yes sets up everything, for every assistant, for teammates and for cloud sessions, and "always" keeps it up to date.
- **Nothing to maintain.** Rules and records follow files that move, documents follow decisions that change, and a daily check names what is out of date.
- **Three commands are enough:** `hunch`, `hunch sync` and `hunch why <file>`.
- **More accurate.** More rejected ideas are noticed when they come back, with fewer false alarms, and memory in any language is found.
- **Safe to talk to.** Passwords and keys you say in chat stay out of the memory, and private memory stays out of the repository.

Run `hunch update` in each repository to get it.

### Everything that changed

- **A spec is an ordinary document in your repository.** Mark it with one line, `hunch: spec`, by hand or with `hunch specs --mark`. When your assistant opens code the spec names, it gets the sentence that names it. `hunch specs` lists your specs and the documents that read like one. Your assistant asks you once which of those still hold. A spec keeps working when a file it names is renamed, and `hunch drift` gives the new name. Nothing is imported or copied.
- **Documents follow when a decision is replaced.** Hunch tells your assistant at once which lines were written for the old decision, so the text changes in the same commit. It goes by the decision's id and by the commit the text came from, not by the subject.
- **`hunch drift` says what to do about each finding.** `hunch heal` said the same in other words and is now part of it. Drift also finds a document that still follows a replaced decision without a marker.
- **`hunch spec-sync` is gone.** Specs as documents take its place. The command says so for one version.
- **Rules arrive when Claude Code was started somewhere else.** Hunch left out what its rule files hold, because Claude Code reads those itself. It does so only for the folder the session started in, so a session started in a parent folder, a subfolder or another worktree missed those rules at the edit. Hunch now says them there.
- **One install for every project.** A plugin for your Claude account brings a project's memory to any session, on your computer or in the cloud, whatever folder it starts in. It goes by the file, the command or the project your prompt names. In projects without Hunch it says nothing and costs no tokens. Where a project runs its own Hunch, of any version, that one speaks and nothing comes twice. From a folder above several projects the `hunch_*` tools are not offered; the memory still arrives with the files.
- **The plugin looks across your projects.** When you work in one project, your assistant hears what the projects beside it recorded about it: that prices come in cents, or that a call needs a key. That also works in a project without memory of its own. Only projects of the same owner count, and those you commit in on this machine, so a stranger's clone can't speak.
- **Asking and saving work from above your projects.** In a session started in the folder that holds your projects, your assistant can ask a project why something is so, and save a decision, rule or finding in the project you mean.
- **The plugin keeps Hunch up to date.** When you edit in a project whose own Hunch is behind, your assistant asks you once whether to update it. Say "always" and every project you work in is updated from then on, each in a small commit of its own. Without your yes nothing changes, nothing is pushed, and your unfinished work stays out of it.
- **The plugin offers Hunch where a project has none.** Your assistant asks once per project, after doing what you asked. A yes sets it up on the spot. No is kept in a small file, `.hunch-removed`, so cloud sessions don't ask again either. Ask "do I have Hunch here?" to change your mind.
- **Memory works across languages.** A decision or rule saved in Hebrew, Arabic or any other language gets one line in English beside it, so a question in English finds it, and your assistant searches in English too when you write in another script. The original stays as you said it.
- **Three commands are enough.** `hunch` shows what it remembers, what it did this week and what needs you. `hunch sync` puts memory, documents and team in order and tells you what it can't decide. `hunch why <file>` explains a file. All other commands still work; `hunch help --all` lists them. One change: to save a decision from your last commit by hand, type `hunch sync HEAD`.
- **Hunch looks for outdated text by itself.** Once a day it checks for documents and files that still follow a replaced decision. Claude Code or Codex tells you once and offers to fix it. `hunch switches daily_check off` stops it.
- **An order to deploy brings the rules for it.** "Deploy the shop to production" opens no file, so the rules about deploying never came. They now arrive with the order, blocking ones too. The same goes for releasing, rolling back and migrating.
- **More rejected ideas are noticed when they come back.** "No md5 for passwords" now also holds in the import script, not just in the folder that was open when it was decided; a decision that speaks of one folder still covers only that folder. A decision for one broker or library no longer excuses the others of its kind. In the last exam with decisions Hunch had never seen, it noticed 83 of 106 comebacks, with 1 false alarm in 120.
- **Fewer false alarms.** Lines that take the old thing out (`localStorage.removeItem`, `drop column`), messages that only talk about it, and Go packages marked `// indirect` no longer count. Neither do another library of the same maker, a pause that repeats nothing when retry loops were rejected, or data files that happen to hold the word.
- **Shorter texts and faster prompts.** What your assistant reads about Hunch itself at the start of a session is shorter, old session files are cleaned up every six hours instead of on every prompt, and rules about other folders are passed over at once.
- **No `hunch init` in every copy.** Git doesn't copy its hooks when somebody clones, so in a teammate's copy, and in every cloud session, memory that was saved there never reached a commit. The first assistant session now adds the Git hooks by itself, once, and says so. Where they can't be, such as with only the plugin, saved memory joins the commit your assistant makes.
- **One yes sets up everything.** When the plugin asks whether to add Hunch to a project, a yes now installs it for every supported assistant and for teammates without the plugin, and keeps it up to date. "Always" also adds what an older setup never had, such as newer hooks for Cursor and Copilot.
- **Rejected things that sneak back in.** Hunch now also notices a rejected library that returns inside another package, as a container image, through its own config file, or by a setting that switches it on (`queue_adapter = :delayed_job`). And it stays quiet when a function was only rejected for one use: `parseFloat` for money says nothing about a weight. It also notices a rejected service that is called directly by its web address, and a rejected tool that comes back with its own file (`.tool-versions`, a notebook) or on a script's first line. "Redis streams" is about streams, not about every use of Redis.
- **Git hooks that keep working.** They are now really added in a fresh clone used with Claude Code, and with tools that don't say when a session starts. After a Node upgrade they pointed at a Node that was gone, and a strict guard then refused every commit: now the commit goes through, Hunch says so, and the next session repairs them. `hunch sync` repairs them too, and `hunch` names it when new memory can't reach your commits.
- **Commits don't wait for Hunch.** A program that reads what `git commit` prints (an editor, a script) waited until Hunch had finished its work in the background. It no longer does.
- **Committing chosen files takes memory along.** `git commit <file>`, which is also how some editors commit, left saved memory behind every time.
- **Husky in a copy whose packages aren't installed yet** is recognised, so nothing is written that husky would leave behind. Where Git's hooks are switched off, `hunch init` says so and sets up the rest instead of stopping halfway.
- **Private means private.** `hunch private` now moves all of this project's memory out of the repository and commits none of it here any more. It used to need `--migrate`, and without it most records were still committed in the open. To keep the memory in the repository and send only what is marked private, use `--keep-public`. A project that already says which kinds stay public keeps that choice.
- **Merging worktrees no longer stops on Hunch's own file.** After a commit its record waits as a new file for the next one. A worktree's commit took it along, and Git then refused to merge that branch back over the waiting file. The waiting copy now steps aside.
- **A review job no longer reads a note as a breakdown.** With memory in another repository, `hunch check --format sarif --public-only` printed a note on the error stream, and a job that treats that as a failure went red. The note is now inside the report.
- **A prompt typed above your projects brings its memory.** In a session started in the folder that holds your projects, "deploy the shop to production" now brings the shop's rules, as it does inside the shop.
- **Notebook edits are checked.** Claude Code changes notebooks with a tool of its own, and Hunch never saw it, so even a blocking rule in strict mode let the change through. An existing project gets this with `hunch update`.
- **A rule about one helper arrives in time.** "Today is always computed with todayInShop" stayed away when your prompt only said "today" and the work was in another file. The word such a rule is about is now enough.
- **The first file in a new folder gets the folder's rules.** A rule for `migrations/**` stayed silent until the folder held a file.
- **When a command writes many files, no rule is missed.** Only the first three files were looked at, and a rule for all of them was told three times. Now each rule comes once, and folders with rules of their own come first.
- **A file's own past bug is no longer pushed out by general rules.** With eight rules for every file it dropped off the list. A list that was cut now always says how many more there are and how to see them.
- **Asking in German, French or any other language.** Your words alone don't find a rule saved in English. Your assistant is now told so and looks in English as well; before, it only heard this for other scripts, such as Hebrew.
- **Codex in a subfolder follows the right rules.** Started in `packages/api`, its changes were judged as if they were made at the top of the project, so rules and refusals didn't apply.
- **Codex saves a rule without an extra step.** As in Claude Code, a rule you state goes into its closing message and Hunch saves it from there. Other assistants are no longer asked for a line that nobody read; they are asked to save it with the tool.
- **The pull request check runs in a merge queue.** It also runs again when a pull request gets another target branch, and a run that was cancelled no longer leaves a comment. A new title costs nothing. Run `hunch update` or `hunch ci` to get the new workflow file.
- **Your memory stays out of your npm package.** `npm publish` takes every file along when `package.json` has no `files` list, and so it took `.hunch/`. Hunch now adds its folders to an `.npmignore` you have, and otherwise `hunch init` and `hunch doctor` tell you what to add.
- **Quiet commits.** The check at the commit says nothing when no rule has to do with the change. Hunch's own files no longer count as changed files, a rule that can't be checked gets one line, and the empty `rationale: —` is gone.
- **Turned down for one use, free for the others.** "Redis sessions" no longer warns about Redis for a cache, and "JWT in localStorage" no longer warns about every token library or every use of localStorage.
- **Replace a decision in one step.** `hunch new decision … --supersedes <id>` saves the new decision and closes the old one. When a topic already has a decision, the message names this command.
- **An assistant that tries `hunch record-constraint` hears what to do instead.** That command is for a person. The message now names the way an assistant saves a rule, and shows the command as it was typed.
- **Hunch says when Node is too old.** With a Node before 22.13 the hooks stayed silent and nothing arrived. Claude Code and Codex now say it once at the start of a session.
- **`CLAUDE.md` and `AGENTS.md` can be one file.** A `CLAUDE.md` that is a link to `AGENTS.md` stays a link, and one that imports it with `@AGENTS.md` no longer gets the same section twice.
- **Asking for Hunch back after `hunch uninstall` works.** The plugin found the memory and stayed silent. A yes now brings Hunch back with the memory that is still there.
- **Settings files saved by some Windows editors work.** They start with an invisible mark (a BOM), and Hunch refused them as broken. It now reads them and keeps the mark.
- **A project opened through a linked folder is one project.** The plugin took the link and the folder for two, and on Windows also paths that differ only in upper and lower case.
- **A renamed file or folder can't slip out of its rules.** Renaming a file and breaking its signed rule in the same change passed the check. The check, the comparison with rejected ideas and the word before an edit now know a file under its earlier name too, also before the rename is committed, and for rules, decisions, bugs and findings alike.
- **Records follow a move by themselves, for everybody.** The commit that renames a file also corrects the records that name it, so teammates get both together. That includes whole folders and past bugs. When someone without Hunch renamed something, your copy is corrected after the pull.
- **A rule that covers nothing is reported.** When all the files of a rule are gone, `hunch drift`, `hunch sync` and `hunch status` say so. Rules made ahead of their files are left in peace.
- **A rule said for a second place holds in both.** Saving the same draft again for another file took it away from the first. The same goes for two people who each save it on their own branch.
- **No repair asked after deleting a file.** Hunch's own notes about a commit no longer count as out of date when a file they name is deleted later.
- **One decision after an amend, also when it was pushed.** Changing a commit you had already pushed left its decision in force twice.
- **A reversed draft rule says so.** When a newer rule takes the place of a draft, your assistant now reads "being replaced by" with the old one, instead of two rules that contradict each other.
- **Records stay on their branch.** After switching branches, the waiting record of another branch's commit lay in the folder and `git add -A` committed it there. It is now put aside and goes with its own branch.
- **`git stash pop` works after a commit.** With a new record in the stash, the commit wrote it again and the pop failed.
- **`hunch` names records it can't read.** A rule file with a merge conflict in it was not used, while `hunch` said nothing needed you.
- **A record you ask to keep private is private wherever your assistant writes that.** When `private: true` stood next to the record instead of inside it, Hunch dropped it without a word and saved the record in the repository. Both places count now, and an argument Hunch doesn't know is refused with the right names instead of ignored.
- **Documents made from the memory leave with it.** After `hunch private`, the exported decision and design documents still told everything that had just moved out. They are now written again without it, and one you edited by hand is named before you commit.
- **Your memory follows you to your other computer.** With memory in a private repository, what you saved on one computer reached the other only after a `hunch private --sync`. A new session now fetches it in the background, at most once a minute, and nothing waits for it. On a computer where that memory isn't connected, Hunch said "nothing yet" and "everything is in order". It now says that the memory is elsewhere and how to connect it.
- **`hunch init` works before the shared memory is connected.** In a new copy or a cloud session it stopped with an error and set up nothing. It now sets up that copy, says that the team's memory isn't connected, and leaves that step to you. The start page has the lines for a cloud session.
- **Teammates hear once that the team's memory isn't connected.** Your assistant tells somebody who has committed in the project one time. A stranger who only cloned it is left alone.
- **One memory repository for one project.** Two projects connected to the same repository mixed without a word, and each assistant was told the other project's reasons. Hunch now refuses the second. Memory from before this keeps working.
- **"Not here yet" is no longer reported as broken.** Shared memory often arrives before the code it is about. `hunch sync` now says so in one line instead of listing it under what needs you.
- **Merging an old branch no longer brings the memory back.** A branch from before the memory moved out put its records back into the repository, and `hunch sync` found that fine. The merge and `hunch sync` now move them out again and say which ones.
- **`hunch private --keep-public` works on a project that is already private.** It said it was done and changed nothing. New records now go into the repository again. `hunch memory-policy status` shows the setting that is really used.
- A session's first prompt no longer waits for the shared memory when the start of the session already fetched it.
- The assistant's merge verdict also checks what decisions say about the structure, like `hunch check`.
- The daily check speaks in every assistant that shows Hunch's messages, not only in Claude Code and Codex.
- A private project that is cloned while a session runs says at the first edit that its memory isn't connected.
- A plain `cat`, `head`, `tail` or `sed -n` of one file no longer brings its rules twice in Claude Code versions that load them by themselves.
- A memory that two projects shared is only claimed by the project whose files it names.
- The plugin doesn't ask to add Hunch to a try-out in the temporary folder.
- `hunch sync` names memories in another language that have no English line, and `hunch edit <id> --english` adds one. Your assistant may do that without changing the words or the signature.
- **A reverted pull request no longer takes unrelated rules along.** A rule about mail that was saved while you worked on the cache went away for everybody when the cache was reverted. It now stays. Where it is already missing, `hunch sync` brings it back and says so.
- **A rule follows when most of its folder moves.** Making a package out of a folder and leaving one file behind left the moved code without its rule. The rule now covers both places. If the files went to several places, `hunch sync` and `hunch drift` name the rule instead of guessing.
- `hunch supersede` refuses a new decision that is itself withdrawn, and `hunch drift` no longer advises it. Following that advice could leave no decision in force.
- **Damaged rules are named everywhere.** A rule with a mistyped value was off while `hunch sync` said that everything is in order. `hunch`, `hunch sync` and `hunch doctor` now give the same count, and `hunch doctor` says what is wrong and finds the last copy that can be read.
- A record saved by a Windows editor, or a rule's place written as `/src/pay/**` or `./src/pay/**`, now works.
- **A path means the file in the folder you work in.** In a package of a monorepo, a rule about `src/config.ts` was saved for a file at the top of the repository that didn't exist, and nobody ever got it. Saving and asking now both mean the package's own file, for patterns like `src/**` too. Where the top has the same name, Hunch says which one it took.
- **A submodule's own rules arrive in the main project too.** Working from the main project, an edit in a submodule with its own Hunch memory got no word from it, not even from a blocking rule. The same goes for commands, for questions, and for another repository inside the project that you use Hunch in yourself.
- **A sparse checkout no longer looks like a project without memory.** `hunch init` set up an empty memory over the team's and changed its settings. It now brings the memory into your checkout as it is, and every other command says that it is left out. The plugin doesn't offer to add Hunch there.
- **Passwords and keys you say in chat stay out of the memory.** Only some kinds were recognised: a Stripe, Google, GitLab, npm or SendGrid key, a Slack webhook address or "the password is …" was saved and committed word for word. They are now left out of every record, also one made from a commit message, a failing test or a rule you type yourself. The rest of the sentence stays and Hunch tells you in one line. What is already saved isn't changed: if a key is in there, replace the key.
- **"No Alpine" also counts when the decision names its image.** With "use `python:3.12-slim`, not Alpine", a change to `python:3.12-alpine` went by without a word. An option that names an exact image, such as `node:22-alpine`, is checked too.
- A rejected library is also noticed in every form of a Gradle version catalog, and where a build file uses the catalog's name for it.
- **A rule can leave files out.** `--scope "src/**,!src/old/**"` covers everything in `src` except the old folder. Such an exception was accepted at sign-off before and then ignored, so the rule still stopped edits there.
- **A sign-off answer is never lost without a word.** When a reply to the question can't be read, or the question is no longer open, your assistant hears that nothing was recorded and asks again. "Yes, but not the third" is understood, and two conversations can each have their own list waiting.
- **Signing a rule that replaces another ends the old one.** The question names it. Before, both stayed in force. If you discard the new rule, the old one is no longer marked as being replaced.
- **"Is it still right?" can be answered in chat and with `hunch signoff`.** Saying yes to a decision whose review date passed gives it a new date. `hunch` now also counts every open question that `hunch escalations` lists.
- **What you were still weighing comes back to you.** If you stopped in the middle of a choice, only your teammates' assistants heard about it. Yours now hears once per session where you stopped, when you work on the same subject or file. `hunch` counts what is not decided yet.
- **A plan or a "no" stays one when more is said about it.** Recording it again without a status made it a decision in force. It now keeps its status, and the answer says when one changes. A decision you threw away comes back only when your assistant says that you decided it after all.
- **A resolved finding that comes back is open again.** Recorded again with a new observation, it stayed "resolved" and nobody was told.
- **Thoughts don't stay open by accident.** After a decision, your assistant is asked about the open thought it may answer. An option you ruled out can count again. Dropping or settling a thought that isn't there names the open ones instead of saving a second one, and a thought is open again when its decision is thrown away.
- **A rule for two places holds in both.** `Hunch rule: ... (src/pay.ts and src/queue.ts)` held in one of them, or in the whole project. A place Hunch can't read is now handed back to the assistant.
- A rule saved without a reason no longer gets a text about its missing signature as its reason.
- **People on different versions no longer undo each other's records.** What a newer Hunch wrote in a record stays when this version changes that record. An English line that an older version dropped comes back with `hunch sync`.
- **`min_version` now does what it says.** A Hunch older than the project asks for refuses to save, and `hunch` and `hunch sync` say to update. Reading keeps working. Before, only `hunch doctor` mentioned it.
- **Off for a moment is off for you only.** `hunch firmness off --here` switches Hunch off in your own copy. Without `--here` it is for the project, and Hunch no longer slips that change, or any other you make in `.hunch/config.json`, into your next commit. While Hunch is off, `hunch` and `hunch sync` say so.
- **A typing error in `.hunch/config.json` is no longer silent.** `hunch` and `hunch sync` said all was well while nothing was being saved.
- **`hunch why` gives the reason.** For a commit remembered without a model it showed what changed; it now shows what your commit message said.
- **`hunch why` on a mistyped path says so** and names the file you probably meant. An unknown record is an error, and a question is searched for in the memory. All three used to read as "nothing recorded".
- **Small commits leave nothing behind.** Without a model, every "tweak" became a decision that marked the ones before it as out of date. A changed setting is still remembered.
- **`hunch update` finishes the job.** It adds what a new version listens to in the assistants you already use, which took a `hunch init` before. Without a network it says so in one line.
- `hunch lock`, `hunch unlock` and `hunch hld-approve` take your name from Git. They used to stop and ask for `--reviewed-by`.
- `hunch footprint` no longer counts its own measuring as something shown to your assistant.
- **Replacing a decision finds the document lines that say the same in ordinary words.** Short sentences such as "A cart is kept for a day" were never named. A line you leave as it is stays in `hunch drift` and `hunch sync` for a month, and your assistant reads next to it in a spec that a newer decision came since.
- **Withdrawing a decision names the documents that follow it.** `hunch remove` shows the lines, and `hunch drift` keeps naming the document. Both said nothing.
- **Specs are found in every folder.** Documents in a folder called `site`, or five folders deep, were never read, and `.mdx` files neither. Other people's documents in `vendor/` are no longer offered. `hunch specs --mark` says when a document stays silent because of its own status.
- **A finding that was fixed is no longer told as true.** A commit that says `fix: … (fnd_…)`, "fixes", "closes" or "resolves" with the finding's id settles it, `hunch sync` says so, and a revert opens it again. For the others your assistant reads when it was seen, and that the file changed since.
- **An imported decision document that changes is noticed.** `hunch sync` takes over a new status when nobody signed the decision, and says so for signed ones, for changed text and for new files in that folder. The design document of `hunch export-hld` is brought up to date too. `hunch: no` in a document's front matter keeps it out for good.
- **A new decision that takes what another turned down is asked about.** `hunch new decision` asks whether it replaces the other one, and `hunch drift` and `hunch sync` name the two until that is settled.
- When more than two specs name one file, your assistant gets the newest ones, and the names of the others.
- A rule your assistant states is saved also when its turn goes on afterwards, for example because Hunch still asks for a check. It used to be lost without a word.
- A rule that you correct in one session reaches your other open sessions with your next message there. Until now they kept the old one until the next commit.
- What you type in your editor while your assistant runs the tests is no longer blamed on it. And in `strict`, the same lines in the same file don't hold up its answer again after your next message.
- After a compaction in the middle of its work, your assistant still knows how to save a rule and which task it is on.
- Fewer repeated lines: the reminder that a change was never checked comes once per change and stops when you commit, and "yes", "go on" or "thanks" no longer brings the task line again.
- The task of a session you closed in the middle is closed and recorded a day later, not left open for good.
- With several sessions on one shared memory, Hunch sometimes refused to answer because another session was just saving. It no longer does.
- **Fast in a huge project.** In a project the size of Kubernetes, an edit waits about a third of the time it did, because Hunch reads only what is about that file.
- **A rule said in chat is kept exactly as written.** Code, any alphabet, long lines, folders with brackets and more than five rules at once all arrive. Some were dropped without a word before, or held for the whole project.
- **The same rule said twice stays one rule,** also with another full stop, quote or capital. The same choice asked the other way round is one question.
- **A rule that may contradict another on the same files is asked about.** Hunch saves it and asks which one holds.
- **Questions in words find the right decision,** also in a project that has rules for every file. Those used to hide the rest.
- **Japanese, Chinese and Korean are found by the words inside a sentence.** And plain English is no longer mistaken for another language because of one word.
- A rule for a folder is no longer called stale because of the next commit.
- Imported decision documents: one that replaces another is in force, and names in any alphabet are read. If you imported before, run `hunch import-adr` again.
- **`hunch sync` leaves no second command to run.** It updates an outdated `CLAUDE.md` or `AGENTS.md` itself, fetches your team's newest memory first, and says when it can't reach it and how many saved changes wait.
- **When two people replace each other's decision, Hunch asks which one stands.** After the merge neither was in force, and `hunch sync` found that fine.
- **A record that Git merged with two versions in it is put together again** by `hunch sync` and after a merge. That happens when somebody without Hunch commits the conflict marks.
- **After a squash or rebase merge** a branch's decisions are no longer called lost or out of date.
- `hunch shared --trust` adds the commits you made before joining.
- When your team's memory moves to another address, Hunch says so, what to do, and whether something was never sent. The advice used to be to delete the folder.
- **A failed or empty commit takes no memory along.** With nothing staged, `git commit` turned into a commit of memory alone, and so did an empty commit that only starts a deploy.
- **Naming a finding in a commit leaves no changed file behind.** That stopped `npm version` and other release tools.
- **A commit that touches many rules shows the eight most important ones** and counts the rest. Unsigned rules for every file are one line.
- `hunch test` no longer calls two tests that break together a repeated bug, and a failure is remembered for the code under test.
- **Outside a Git project `hunch check` fails.** It used to pass without having checked anything. A project without Hunch now says so, and `hunch ci` says what to run on GitLab, Bitbucket and Azure.
- `hunch help --all` says in plain words what each command does, saving a rule gives a short answer, and `hunch new` says when the file of a rule doesn't exist.
- `hunch` also counts the rules nobody signed yet, and `hunch footprint` prints only its result.
- **What you save about a folder or a pattern reaches your assistant at every file in it.** Decisions, bugs and findings saved for a folder never came at an edit, and in assistants without rule files a rule on `k8s/` didn't either.
- **When an assistant changes several files in one go,** as Codex and Copilot do, the memory of all of them arrives, not only of the first.
- **A script that brings back something you decided against is noticed too,** right after it ran.
- Rejected packages are noticed in notebooks, and a rejected package manager by the lock file it leaves.
- A rule for "*.sql" covers SQL files in every folder.
- Searching two words finds the records about one of them when no record holds the other.
- Name a file by its short name ("fix total.ts") and its memory comes along.
- Commands that work in another worktree get its memory.
- In assistants without rule files, a rule for the whole project is said once a session instead of at every file.
- **An older Hunch no longer takes a team's project back to its own version.** `hunch init` with an older one on one computer changed the settings for everybody. It now refuses and says what to install.
- **`hunch` and `hunch sync` see more that is wrong:** assistants that still use an older Hunch, a settings file with a typing error, and a fresh clone without Git hooks, which `hunch sync` adds.
- **In a folder that can't be written to,** Hunch still answers from memory and says why it saves nothing.
- `hunch init` sets nothing up in your home folder, and what lies there no longer affects the folders below it.
- After a no to the plugin's question, Hunch says that it was a no and how to change it.
- Shorter endings: `hunch update` says in one line what to do next, `hunch init` names the step that fits the project, and `hunch doctor` is one line where Hunch isn't set up.

## 2.2.0 — 2026-12-26

The agent knows before it writes.

- **A record marked private no longer goes to your team.** With shared team memory (`hunch shared`), `private: true` or `--private` still sent the record to the shared repository, while Hunch answered that it was private. A record your assistant marks private now stays on your machine only; the `--private` commands refuse and tell you about `hunch work private`. If you used it before, check the shared repository: those records are there, and its Git history keeps them.
- **Work privately when you want to.** Shared stays the default. `hunch work private`, or asking your assistant for it, keeps everything new on your machine: thinking, findings, decisions, rules, captured commits and finished-task records. They live inside Git's own folder, so no commit or push can carry them, and all worktrees of the clone share them. Your assistant still reads them, labelled private. `hunch status`, `hunch doctor` and the start of each session say that it is on. Only you can switch back (`hunch work shared`); that publishes nothing, and `hunch work share <id>` shares one record on purpose.
- **Talk that never reaches a commit can still be kept.** After a longer discussion with nothing saved or committed, Hunch asks the assistant once to save one short summary of what was settled, found or is still open, in a reply it writes anyway. It asks at a pause of 15 minutes, after a compaction, when you resume, or after 12 messages, and stays silent for small tasks and short answers. It adds about 550 characters, in any language, with no extra model call and no words of yours stored. `hunch switches save_nudge off` turns it off.
- **Edits no longer wait for the network in a team.** With shared team memory, every edit hook asked the memory repository for news first. Hooks now reuse what a pull of the last minute brought, so five edits in a row make two network calls instead of ten. Strict mode, checks and writes still ask every time. A repository that can't be reached is tried again after a minute, not on each edit. After that minute, for up to ten, an edit is answered at once from your own copy while a background process fetches the news. The first prompt of a session still waits for it. Checking that the memory goes to the right repository now takes less than half the Git calls per edit, with the same checks before anything is served.
- **Two people saving at once no longer leaves one of them behind.** In a new memory repository, only the first person to push got through: the others' memory stayed on their machine and never synced, with only "push deferred" to show for it. Their first records now join the same history. A push that loses to a teammate's is also tried again a few times instead of once. A repository that was replaced by another one is still refused.
- **Thinking that isn't decided yet can be saved and shared.** While you weigh options, your assistant can save the question, what is being considered, which way you lean and what you ruled out, with your Git name. Several people can think about the same question at once and nobody's words are overwritten. It is always shown as "being considered, not agreed", and never as a rule or a decision. When a decision answers it, the two are linked, so asking why shows what was ruled out on the way. See it with `hunch thoughts`. In a team it goes to the shared memory. With a separate memory repository it stays out of the code repository. If your repository holds its own memory, it goes there, and the assistant says so.
- **When teammates are weighing something about the files or the topic you ask about, or found something there in the last two weeks, your assistant hears it once per session.** It gets the person's name, what they lean towards and what they ruled out, marked as not agreed. Your own thinking isn't told back to you as news, and it never stops an edit. The pick-up brief of a branch names the open thinking about it too.
- **Claude Code gets the rules when it opens a file.** Hunch showed a file's rules at the first edit, after the agent had written the change. It now also keeps one small rule file per scope in `.claude/rules/hunch`, which Claude Code loads by itself when it opens or edits a matching file. They are a local copy, rewritten at session start, and the folder ignores itself, so they never show up in a commit. Blocking and the broken-rule note stay as they are. `hunch switches rule_files off` turns the files off and removes them at the next session.
- **Claude Code gets a file's history when it opens the file.** Decisions in force, what they rejected, and past bugs with their cause used to arrive at the first edit, after the change was written. They now load the same way as the rules, from local files in `.claude/rules/hunch`, and the edit hook doesn't repeat them. A decision shows up there when it names a rejected alternative or a topic.
- **The prompt line says what was decided, not only its title.** Hunch named the records that matter for a task and left the agent to look them up, two more steps nearly every time. The two best matches now come with the decision, what it rejected, or the bug's cause. In a new test (`bench/history-ab`) where the lessons were only in commit messages, Claude Code repeated 4 of 12 old mistakes without Hunch and none with it, one run per task.
- **What a teammate learned about a file reaches you when you create that file.** Hunch took such a record for outdated, because the file was not on your branch yet. And the prompt line now says what a finding found, not only its title.
- **Opening a file with `cat` counts too.** Agents often read files with `cat`, `head`, `tail` or `sed -n` in the shell, and Claude Code loads no rule file for that, so the rules still came after the change. In 5 of 20 recorded tasks with 300 rules that is what happened. Hunch now shows the rules and history of the files such a command opened, in Claude Code and Codex. Each line comes once per session, and rules Claude Code already loaded are left out. Replaying those 20 recordings, the rules would have come before the first write in all 20.
- **Rules are said once.** When a rule file already gives Claude Code a rule, the edit hook doesn't repeat it. The task's evidence still covers it.
- **An edit that breaks a rule always hears about that rule.** A signed blocking rule already refused such an edit. Drafts, warnings and unsigned rules only appeared in the list shown at a file's first edit, which holds eight of them, so with many rules the one being broken was often left out. Hunch now checks the new lines against every rule for the file and names the broken ones first. The edit still goes through.
- **Tasks need no Hunch calls.** Hunch told the agent to load context and file a finish report on every task, though its hooks already bring each file's rules, decisions and past bugs and close the task. Where the hooks do that, the agent is now told to start on the work. Hosts without those hooks keep the old steps. In the rules test (`bench/rules-ab`) an earlier step of this change cut average turns from 7.8 to 5.7 and cost from $0.167 to $0.124, one run per task, with no rule broken. `hunch update` brings the new wording to each repository.
- **Opening a file names its tests.** From the changes Hunch recorded, the assistant hears which tests changed together with that file, so it doesn't have to look for them or run everything.
- **Less said, more of it right.** The first edit of a file no longer brings a list of callers, a header around one line, or advice to ask again, and a session no longer starts with one. A prompt that names a file no longer brings records about other files that share two words with it, and weak matches are left out. "Deliberately removed from this file" leaves out names the file still uses and changes across many files.
- **An edit no longer brings back what opening the file left out.** Decisions learned from a commit that hold no choice, or that spread over many files, stay out unless the prompt's list named them. What somebody recorded on purpose always arrives. A file the assistant opened with its Read tool isn't explained again after a shell command changes it.
- **Work in every language is remembered.** Commits in Rust, Java, C#, Ruby, C and other languages Hunch has no parser for were skipped, so a Rust project remembered little more than its documents. They now count like any other. So do Dockerfiles, Compose, Terraform, Helm, Kubernetes, Ansible, Makefiles, shell scripts, SQL, notebooks (never their output), API definitions, policies and styles. Generated, vendored, lock and data files don't, nor does a commit that only moves version numbers.
- **No password from such a file reaches a record.** Values that look like credentials are taken out of a change before anything reads it, and key files, `.env` and Terraform state are never read.
- **Hunch says when it can't read a language.** For a Rust file it answered "0 dependent files", which it couldn't know. It now says the file isn't indexed, in the assistant's tools, `hunch structure`, `hunch impact`, `hunch check` and the pull request comment. `hunch index` lists the languages it can't read and how many files they have.
- **Dependents are found in more places.** In Go, calls between files of one package. In Python, names a package passes on from its `__init__.py`. In JavaScript and TypeScript, names that come through an index file or from another package of the same repository. Flask's `Flask` class went from 4 dependent files to 19.
- **A decision is said once a session.** Assistants often write files with a shell command, and Hunch then repeated the same decision for each file, under a long header, also when the prompt line had just said it. It now comes once, in a short form, and again only when it was reworded. A rule is still said for each file it covers.
- **What was found in a file is told when the assistant opens it.** Until now an open finding only arrived at the change to that same file, which is too late when the work happens in the file next to it. Files named with braces, as in `cat src/{app,store}.ts`, count as opened too.
- **Many saves at the same moment on a busy Windows machine no longer give up.** A finished save now keeps trying to free its lock for a second instead of a sixth of one, and those waiting get in its way less. A save that does give up says who holds the lock and for how long.
- **`hunch drift` and `hunch heal` find an outdated paragraph in every case.** A paragraph tied to a decision was missed when the decision that replaced it had no topic of its own. And a draft learned from a rename is no longer reported for naming the old file.
- **What Hunch learned from old commits is told in fewer words.** Sentences such as "the input does not state the reason" are left out, a draft nobody confirmed is shown more briefly, and one the prompt already brought isn't said again when its file is opened. `hunch_why` still has all of it.
- **Saving a rule costs no extra step in Claude Code.** When you correct your assistant or tell it a rule, it ends its answer with one line, `Hunch rule: ...`, and Hunch saves that when the answer is done. Before, every save took two more turns: finding the tool and calling it. The rule is a draft until a person signs it, as before, and if it can't be saved, the assistant is told why.
- **A choice you recorded isn't drafted a second time from its commit.** That already worked when the record named most of the commit's files. The README and tests that go along no longer count.
- **Tests count in every language.** After a passing PHPUnit, Pest, Maven, Gradle, RSpec, `dotnet test`, `cargo nextest` and others, Hunch still said nothing was verified, and firm mode refused to stop. One list of test commands now serves every check, also behind `docker compose exec`, `poetry run` and the like.
- **A failing test run is understood.** `hunch test` read only Node's output. With pytest, Go, PHPUnit and others it recorded a bug called "Test failure: pytest" with a guessed cause. It now records each failing test with its file and message, and a passing run closes it. Output it can't read records nothing, and it says so. Old records of that kind are no longer told.
- **"Deliberately removed from this file" is about this file.** A name removed anywhere in a commit was reported for every file in it, also when it still existed elsewhere. This applies to decisions captured from now on; older ones stay silent, because they don't say which file.
- **Tests are recognised by each language's own naming,** such as `OrderTest.php`, `PageTest.java` and `Shop.Tests/`. Shipped code in a folder called `test`, like `django/test/client.py`, no longer counts as a test.
- **A smaller, faster index for large projects.** An imported package was stored once for every function in the file; it is now stored once per file. On Laravel's framework the memory folder went from 392 to 92 MB, and indexing again takes less than half the time and a quarter of the memory.
- **A pasted error finds its past bug.** The files in a stack trace say where it broke, not what to work on, so they no longer raise the bar for records about other files.
- **Hunch's own files stay out of your commits on every branch.** Its ignore rules lived in the branch that has Hunch, so after `git checkout main` its database and caches showed up as new files, the next `git add -A` committed them, and switching back failed. They are now also ignored in the clone itself (`.git/info/exclude`), for all branches and worktrees. `hunch update` does this for repositories you already have, and takes such files out of git where they were committed.
- **Git hooks do nothing where Hunch isn't set up.** They ran on every branch, and with a machine-wide `core.hooksPath` in every repository on the machine. Now they stop at once, unless memory lives in a separate repository, where capturing goes on. `hunch init` says when your hooks folder is shared.
- **Hooks written in Python, Node or another language are left alone.** Hunch added shell lines to them, and every commit failed. `hunch init` now prints a wrapper to use instead, and `hunch update` repairs a hook that was broken this way.
- **A failing pre-commit check stops the commit again.** Hunch's lines, added below your own pre-commit check, replaced its result, so a failing `npm run lint` no longer blocked anything unless the hook had an explicit `exit`. `hunch update` fixes hooks you already have.
- **lefthook, husky and the pre-commit framework.** `lefthook install` wiped Hunch's lines, and memory silently stopped reaching commits. `hunch init` now prints lines for `lefthook.yml` instead, and if a hook ever loses them, your assistant tells you. With any of the three, a new repository no longer gets commits of Hunch's own while you add the lines.
- **Running `hunch init` again keeps your choices.** A strict commit guard stays strict, and `--no-auto-commit` stays in force. `--no-enforce-strict` and `--auto-commit` change them back.
- **`hunch init` writes only what you use, and says what it did.** With only Claude Code found, it no longer adds settings for five other assistants; `--all-assistants` does. It no longer claims "auto-commit on" when memory rides your next commit. If one settings file can't be edited, it sets up the rest and names what is missing.
- **Trying a command before `hunch init` no longer changes how Hunch commits.** After `hunch index` or `hunch firmness`, or an interrupted init, a new repository missed the quiet start, and Hunch made commits of its own on feature branches.
- **Hunch says when its hooks stayed behind.** In a project whose `.gitignore` covers `.claude/`, a new clone or worktree got Hunch's tools but not its hooks, so no memory arrived by itself and nobody was told. `hunch init` now warns about it, and in such a checkout the assistant asks you to run `hunch init` once.
- **The pull request check speaks only when something is wrong.** Hunch Guard commented on every pull request, mostly with rules that happened to cover a changed file. It now stays silent when there is nothing to do. When something is wrong, one short comment names what broke, where and why, and once it is fixed the comment says so. The full report is on the run's page. `hunch check --public-only --comment <file>` writes the same short text for any other CI system.
- **Hunch Guard waits until a draft is ready.** GitHub bills each run of a private repository as at least a full minute, so drafts no longer use any. `hunch update` brings both changes to a workflow you haven't edited; otherwise delete `.github/workflows/hunch-guard.yml` and run `hunch ci`.
- **Rules are said whole in the prompt line,** no longer cut at 80 characters.
- **A test's own helper and a function that only moved no longer count as deliberately removed.** This applies to decisions captured from now on.
- **No more `task verify` wrapper on Claude Code.** Agents were told to run every check through a long Hunch command, which also sent about 1,000 characters of JSON back to them and matched no permission rule you have for `npm test`. Hunch now records the checks an agent runs the normal way: it takes the exit status when nothing can hide it, the test runner's own summary when something does (`npm test | tail`), and nothing when neither is certain. The prompt line shrank by about two thirds. With 300 rules, cost per task fell from $0.138 to $0.122 (`bench/rules-ab`, one run per task), counting the "Rules are said once" change above. Codex reports no status for a command, so it keeps the wrapper, which now answers in one line (`--json` gives the full record).
- **A command still running in the background no longer counts as a success** for probes and checks.
- **Finished-task records stay out of your commits.** Hunch wrote a file to `.hunch/tasks/` for most prompts, and it ended up in your next commit. Those records now stay on your machine, hidden from git, and Hunch still uses them. A repository that already tracks them keeps doing so; to share them from a new one, set `"task_records": "shared"` in `.hunch/config.json`.
- **The background hook process uses less memory and leaves sooner.** Its own memory drops by about a fifth (50 to 39 MB per open worktree). It exits 30 seconds after a turn ends and after 2 quiet minutes during one; it used to wait 10 minutes.
- **Commands that only look cost less.** After `ls`, `cat`, `grep`, `git diff` and the like, the hooks no longer ask git three times what the command wrote. Anything that could write is still checked.
- **Hooks are faster in repositories with many rules.** The background process no longer reads every rule file again for each event, only the ones that changed. With 300 rules its own work per prompt fell from 64 to 37 ms, and per edit from 63 to 45 ms.
- **A record no longer disappears with a commit it only travelled in.** Hunch's records go into your next commit, which may be about something else. When that commit was reverted, reset away or left on a deleted branch, the record went with it. Hunch now keeps a copy of each record made in this clone inside Git's own folder, goes on telling it, and puts it into the next commit again. Removing or retiring a record on purpose stays final, and private records are never copied there.
- **A record stays with its branch.** What you decide on main waits for main instead of leaving with the next commit of a side branch, and a commit made with no branch checked out decides nothing for main. Cherry-picking one commit brings its own decision, not its neighbour's as if it were agreed.
- **One decision per change after a rebase.** A rebase, autosquash, amend, cherry-pick or `reset --soft` left the old decision in force next to a new one. The record now follows the change to its new commit, and `fixup!` commits get none. Hunch waits for a rebase to end and then runs once, instead of once per commit.
- **Branches from before Hunch stay untouched.** Records waiting for a commit no longer lie around there for `git add -A` to pick up, and `git worktree remove` no longer refuses because of one.
- **Smaller Git fixes.** Running `hunch repair-provenance` to look no longer raises a question the merge had already answered, `hunch drift` in a shallow clone no longer calls healthy commits missing, and `hunch doctor | head` no longer ends in an error.
- **Commits are faster.** The pre-commit hook starts Hunch once instead of twice when no memory is waiting to be committed (about 340 to 190 ms here). It applies once `hunch update` or `hunch init` refreshes the hook. Every other `hunch` command starts about 14 ms sooner.
- **A merged decision stops saying "not merged yet".** It stayed so for everyone when the branch had been rebased, amended or fast-forwarded, or when its worktree was removed before the squash merge was pulled.
- **Taking a record out of the memory repository stays done.** After such a force-push, a teammate's next save brought the record back. Hunch now stops and says what to do. A repository that was only set back to an older state is filled up again as before.
- **Withdrawing, retiring or demoting a policy, and linking an exception to one, needs a person,** like activating one.
- **Sign-off, review, lookups and wiki pages say where a record stands.** They name the branch it waits on, mark what is private or an unsigned draft, and leave out what was reverted. Sign-off also lists your own private records.
- **Shorter instructions.** The text Hunch adds to every session says each thing once.
- **New, off by default: the reason you gave in chat reaches the decision.** A commit shows what changed; why, and what you turned down, was usually only said. With `hunch switches chat_notes on`, Hunch keeps your chat messages on your machine, out of git, until your next commit. The assistant that already drafts that commit's decision then reads them too, in any language, and they are deleted. Known credential formats are removed first, and a private capture never sends them. A small commit with chat behind it now also gets such a draft. In a new test (`bench/chat-ab`) of twelve lessons that were only said in chat, four of them in Hebrew, the records kept 0 of 12 without it and 12 of 12 with it, one try each. Three of the twelve also held something they should not. Assistants given those records then repeated 0 of 12 mistakes, against 11 of 12 without memory and 11 of 12 with records from the commits alone, at $0.126 a task against $0.097 without memory.
- **Answer a sign-off in everyday words, typed or dictated.** After a plan you can say "keep the first, drop the second" or "תשאיר את הראשון ותמחק את השני". This works for decisions and for rules that only remind. If any word isn't understood, nothing is recorded. A blocking rule is asked once more on its own, for one tap or the exact word `apply`. "Undo that" right after takes it back. See [person-only actions](docs/person-actions.md#in-everyday-words).
- **Pick up where you left off.** When a new session starts work on a feature branch that already has commits, the assistant gets one short brief with your first message: what was decided on that branch, what was turned down, and what was still open. With `chat_notes` on, it also shows the last thing you said that isn't in a commit yet. It comes from records and git, with no model call, once per session and branch, and at most 2,400 characters. It stays quiet on the main and release branches, about the session's own work, and when nothing was recorded. If you use a private overlay, its records are included and marked private, and the assistant is told to keep them out of commits, PRs and public files. A session you share would show them: `hunch switches resume_private off` leaves them out, and `hunch switches resume off` turns the brief off.
- **Hunch asks you to sign far less.** Only blocking rules are listed as waiting for you, including ones an agent asked to make blocking. Unsigned reminders, imported ADRs and decisions work the same either way, so they moved to `hunch signoff --all`. Before, the request to block was dropped without a trace when an agent recorded a rule. Now it stays on the record, and Hunch raises it.
- **Every commit is captured again.** In repositories set up since 2.0, your next commit carries the records Hunch held. Hunch then skipped any commit that held one of its own files, so every second commit was never recorded. It now leaves its own files out and records the rest. A decision you recorded in chat that goes out with the commit that makes it isn't written a second time.
- **A code repository set up to publish no memory now publishes none.** After `hunch private --migrate`, a new record that wasn't marked private still landed in the public `.hunch/`. Git ignored it, so nobody else got it, and a rule's text could reach the committed `AGENTS.md`. Every new record now goes to the memory repository. `hunch doctor` names a repository an older version left that way, and the command that fixes it. Plain `hunch private` now says which records it still leaves in this repository.
- **A fix points back to the decision it corrected.** When a commit says it is a fix, Hunch looks up which commits wrote the lines it replaced and links their decisions. Opening that file then shows "Its code later needed a fix", so the next agent doesn't repeat it. It uses git only, with no model call. A fix that only adds lines can't be traced this way.
- **Corrections in any language.** Hunch recognised a correction by English phrases only. The assistant, which reads every language, is now told once per session, after its first edit, to save one that should hold next time.
- **A git command that times out no longer costs an extra 1.5 seconds in some containers.** Hunch waited for processes that were already dead because the container hadn't cleaned them up.
- **No more report card after every task.** Most prompts ended with a card of up to 17 lines that repeated the rules and closed with "contribution unverified". Hunch now stays silent unless something happened, and then says it in one line: a record was saved, an edit was stopped, a rule is broken, or a check still fails. The full card is one `hunch report` away, and `hunch task presentation full` brings it back.
- **A bug that comes back keeps its history.** When a test failed again after its fix, Hunch overwrote the bug and forgot the earlier fix. It is now marked as regressed, keeps its cause and the commit that fixed it, and raises a draft rule. A bug lookup also lists earlier fix commits, which never had a bug record of their own.
- **Picking up a branch includes what was decided before its first commit.**
- **Fix commits in other languages count.** `תיקון: …`, `исправлено …` or `corrige …` link back to the decision they corrected, like `fix: …`. A correction before the first edit is noticed in any language too.
- **A `hunch-why` comment is no longer taken as signed.** Anyone can write a comment, an assistant too, so the decision counts as recorded by an agent unless a person at the terminal confirmed it.
- **Drafts that hold no reason stay out of the way.** Hunch drafts a decision from each commit. When neither the commit, its comments, its pull request nor the chat said why, the draft only cost the assistant turns. It is now kept for `hunch why` and for links between records, but not shown unasked, and no model is called to write it. Older drafts are sorted out at the next `hunch index`.
- **Old decisions are easier to retire.** When the assistant records a decision and a live one covers the same file and subject, the reply asks whether the new one replaces it. Hunch never closes the old one by itself. A captured commit that replaces most of the code behind an earlier draft is noted on that draft.
- **A file's history no longer disappears during a session.** Refreshing `CLAUDE.md` removed the local history files until the next session start.
- **A revert counts wherever it was made.** A pull request undone with GitHub's Revert button left its decision looking current for everyone who pulled it. Hunch now reads reverts from git history, also of merges and squashed pull requests, and a revert that is itself undone brings the decision back.
- **Answers about an imported design follow your memory.** `hunch private --migrate` promised that nothing more is written to the code repository, but answers given to `hunch import-hld` questions were still saved there and committed. They now live with the rest of your memory, and `--migrate` moves the old ones; an approved design stays approved. `.hunch/locks.json` stays with the code because CI checks it: it holds file names, hashes, the approver and any note you typed. Two people answering the same design at once keep both sets of answers.
- **Memory kept outside the code repository says so.** The assistant that reads your private or team memory also writes the commit messages and pull requests. It is now told once per session to keep that text out of them, and every merge verdict and `hunch check --format markdown` report that shows such a record says it again. `--public-only` reports never contain any.
- **Working privately holds for everything.** `hunch edit`, `link`, `remove`, `supersede` and `challenge`, an imported design and its answers were still sent to the team, or written where your next commit carries them. New work now stays on your machine whichever command, tool or hook makes it. Changing a record everyone has is refused, with how to go on. `hunch work share <design file>` shares a design later.
- **Your private memory can't be the code repository.** `hunch private .` was accepted, and the records went out with the next push. Hunch now refuses a folder that is the code repository, holds it, or lies inside it without being ignored by Git, and never turns a folder you didn't name into a Git repository.
- **An older branch no longer puts memory back into the code repository.** After `hunch private --migrate`, new records saved on a branch from before that went into your code commits. Your clone now remembers where its memory lives. To go back on purpose, put `"memory": { "home": "repo" }` in `.hunch/config.json`.
- **The pull request check works when the team's memory lives elsewhere.** It failed every pull request, because CI can't read that memory. `--public-only` no longer needs it, and `hunch veto`, `index` and `drift` have the option too. The report and the pull request then say that the rules kept there were not checked.
- **A damaged record file never replaces the good one.** It used to be sent to the team with the next save. It is now left out, and `hunch status` and `hunch doctor` name the file and the command that restores it.
- **A deleted memory folder is easy to get back.** Hunch called it unsafe and recommended a command that crashed. It now says the folder is missing and which command brings it back; `hunch shared --trust` and the MCP server fetch the team's memory again. Plain `hunch private` and `hunch shared` work in a new repository.
- **Two people editing the same record no longer lose one edit.** The merge kept one version whole and reported success. Changes to different fields now both stand, including files each side added or removed. If both rewrote the same words, one text stands, the other is kept beside it, and Hunch asks once which one is right: `hunch edit <id> --keep-current`, or the text you want. A signed record keeps exactly the words that were signed.
- **"What do we remember" reads the memory in use.** `hunch status`, `hunch review` and `hunch adopt-drafts` now find its drafts too. With shared or moved-out memory, `hunch now`, `hunch stats` and `hunch_now` said there was nothing, and `CLAUDE.md` said Hunch "holds 0 decisions". They now read the memory where it lives, `hunch_escalations` too, and the committed docs say the memory is kept outside this repository, with nothing about its content. A private overlay beside a public store is counted, not listed.
- An unresolved topic no longer reads as settled: when two live decisions disagree, the edit hook and `hunch_context` list both as `UNRESOLVED`, and the closing "top priority" line says to ask the person instead of repeating one of them.
- **Memory still committed in the code repository is no longer stuck there.** After `hunch shared --repo` without `--migrate`, replacing an older decision was refused without a way out. Setup now says how many older records stay behind and which command moves them, and so does the refusal. `--migrate` also says that what was already committed stays in the git history.
- `--migrate` updates only the assistant files a repository already has, instead of adding Copilot and Windsurf files that made the next `hunch init` set up tools nobody uses. `hunch init` in a clone no longer changes a committed doc just to move its record counts.
- **Cloning a public repository without access to its memory is quiet.** Every edit, prompt and finished turn used to say that the memory was unavailable, and the MCP server failed to start. The assistant now hears it once per session, the server starts empty, and design locks still hold. After `hunch shared --trust`, Hunch says how many of your earlier commits are not in the memory and how to add them.
- **A record saved offline reaches the team by itself.** When the memory repository could not be reached, a new record waited on your machine until the next capture, and nothing said so. The next hook now tries again in the background, at most once a minute, and `hunch doctor` and `hunch status` say how much is waiting.
- After `hunch private --migrate`, a saved record is no longer called shared with "the whole team". When a colleague removes Hunch from a repository, the git hooks still in your clone stop repeating that at every commit; `hunch doctor` lists what is left.
- **Silent where nobody set Hunch up.** Hooks installed for all your projects also fired in repositories without Hunch: they left a `.hunch-cache/` folder that Git listed as new, and added a task line to each prompt. They now do nothing there.
- **One change, one record.** A squash merge could be recorded a second time next to the branch's own decisions, when two of Hunch's hooks ran at once or when whoever merged didn't have the author's records yet. A commit that `git pull --rebase` gave a new id was recorded twice too. Now the record follows the commit, and the extra draft gives way once the author's records arrive.
- **Generated docs no longer stay behind as changed files.** Where memory rides your own commits, recording something in the terminal also rewrote `CLAUDE.md`, `AGENTS.md` and the like, and your commit left them modified. They are now left alone. If a changed rule makes one outdated, Hunch says so, and `hunch grounding --refresh` rewrites it for you to commit.
- **Imported ADRs keep their dates and ask nobody.** `hunch import-adr` reads the `Date:` line that adr-tools writes, and skips empty and binary files by name. `hunch escalations` and `hunch status` no longer ask you to approve each one.
- `hunch export-adr` accepts a full path inside the repository and refuses one outside it.
- **Mistyped commands say so.** `hunch sync`, `compare`, `repair` and `policy prove` fail on a name that doesn't exist, options refuse a value that isn't a number, and `hunch test` records no bug when the command can't start. `hunch serve` answers a busy port or a missing config in one line.
- `hunch why`, `query` and `findings` mark private records, and `why` and `query` mark draft rules. `--json` of `workspaces snapshot` holds only JSON, and piped output has no colour codes (`NO_COLOR` works too).
- `hunch task` names a mistyped id or a bad `--limit` in one sentence instead of a JSON dump.
- **A commit is recorded even when you move on at once.** Hunch looked up the commit in the background, so `git commit && git checkout main`, or a few quick commits in a row, lost records without a word. The hook now notes the commit and its branch before it goes to the background. A commit it still missed is picked up by a later one, without a model. `hunch update` refreshes the hook.
- **Hunch's waiting records no longer stop a merge or a pull.** After switching branches, Hunch could write a record that another branch already carried, and git refused to merge over the untracked file. It no longer writes it twice, and a record made on one branch no longer goes into another branch's commit.
- **What was decided on a branch isn't told as the team's decision until it is merged.** Teammates see "on branch X, not merged yet", and what it would replace still holds for them. On your own branch your own decisions are told in full. After the branch is deleted without a merge they go quiet and can still be found. A reverted commit's decision is no longer current. Older records are told as before.
- **A squash merge no longer leaves questions.** Hunch asked a person to approve a new commit id for each decision on the branch, and recorded the squash commit as one more. It now settles this itself when the evidence is exact: the same diff, or a record that came in with the squash. A match by file names alone is still asked.
- **`git commit --amend` leaves one decision, not two.** The commit that adds Hunch to a repository is no longer recorded as a decision.
- **Windows and macOS: one folder with two spellings is one folder.** An editor may say `c:\shop` where Git says `C:/shop`. Hunch could then take your own worktree for somebody else's and warn you about your own changes, or ask again whether you trust the team's memory.
- **Offline team memory still opens when its path goes through a link,** as temporary folders on macOS do. Hunch took it for another repository and refused to start.
- **Windows: two processes saving at the same moment no longer block each other.** A lock could stay behind after a save, and the next one failed with "timed out acquiring".
- **A question brings the decisions about it.** One old bug that shared a word with your request was enough for the assistant's context lookup to return only bugs. It now returns the matching decisions, rules and findings too, leaves out weak matches, and shows nothing borrowed for a file that has no records.
- **Proposing something you already turned down brings the reason.** "Replace pg-boss with BullMQ" now reaches the assistant together with the decision that rejected BullMQ.
- **Going back to an earlier decision works.** Recording it again left the topic with no decision in force. It is now current again, and the history shows the way there and back.
- **Recording a decision again keeps what it rejected.** Options and consequences that were not repeated used to be erased.
- **Subagents in other worktrees no longer move your session.** A lookup for another directory switched the whole Hunch server there. It now applies to that one call.
- **One topic, one decision, however it is typed.** `session-store` and `Session_Store` are now the same topic, and two assistants saving at the same moment no longer both get it. If your memory already has such a pair, `hunch reconcile-topics` lists it.
- **Records keep usable file links.** Full paths are stored relative to the repository, and files outside it are left out. Replacing a decision that doesn't exist, or saving one without a title, is refused.
- **Lookups say when they don't know.** A decision file broken by a merge conflict is named instead of read as "never captured". A mistyped file has no "0 dependents", a folder shows the decisions of its files, files of another branch are not listed, and a long pasted log finds the past bug. Looking something up no longer creates folders in a project without Hunch.
- **Very large projects no longer need 10 GB of memory.** Setting up a project of 17,000 files (vscode) took 10 GB at its peak and now takes about 1 GB, with the same result.
- **One file Hunch can't read no longer stops the setup.** When every file of a language failed to parse, a template `setup.py` for example, `hunch init` ended without installing its hooks. It now names the language it left out and finishes. A graph you already have of that language is still kept.
- **A project whose code graph can't be stored gets everything else.** Setup says it once and installs the rest, `hunch doctor`, `hunch drift` and the lookups say that dependents are unknown instead of "0 dependents", and commits no longer repeat the whole work each time.
- **Files with many decisions show the right ones.** The edit hook, `hunch_why`, `hunch_context` and the history files listed them by their random id. What a person signed now comes first, then the newest. A list that was cut says how many more there are, and `hunch_why` has pages, so all of them can be read.
- **Lookups stay short in large projects.** Asking for the structure of a big folder returned up to 2.5 million characters. It now gives the subfolders with their sizes and the most connected files. Rules, timelines and other lookups stay under about 8,000 characters and say how to narrow down.
- **A busy index no longer holds up commits or loses decisions.** While another Hunch process held the index for long, a commit waited half a minute, went through unchecked, and its decision was not recorded. The check now waits two seconds and reads the rules from their files, and the decision is recorded.
- **Edits in huge generated files are quick again.** The hook took 19 seconds of computing for a file with 70,000 functions, and now about one.
- **Leftover files of interrupted writes are removed.** A killed `hunch index` could leave many megabytes in `.hunch/`. The next index run cleans that up.
- **`git commit --amend` leaves one decision, not two.** The commit that adds Hunch to a repository, updates it or moves its memory is no longer recorded as a decision, whichever assistants you use, and files Hunch refreshes along with your code don't count as part of a decision.
- **One pull request can no longer drop a signed rule and break it.** The check now also applies the blocking rules of the base branch. A change that removes, weakens or damages a rule and breaks it fails, and says to retire the rule in a change of its own. A change that only retires a rule still passes, and the comment names the rule. A rule file nobody can read fails the strict check. The same now holds for signed decisions and blocking policies. A decision may still be replaced together with its code when a person signed the new one.
- **A check that can't see the change fails.** In a shallow clone without a common history, `hunch check`, `hunch veto` and the merge verdict passed with "0 changed files". They now stop and say to fetch the full history. Files marked `-diff` in `.gitattributes` are read too.
- **Rules look at the code, not at the line.** Re-indenting a line, adding a comment to it, or naming a forbidden import in a comment, a multi-line string or a README no longer blocks. Moving forbidden code into a rule's scope, or taking away the comment marks around it, now does.
- **Writing and committing in one shell command is checked too.** Only uncommitted lines were compared, so `… && git commit` got past the guard.
- **Rules that can't work are refused when you add them,** with what to write instead: an empty statement, no scope, `!excluded` folders, a broken pattern. `src/{api,web}/**` now works. `--forbid-dep` says when it can't read a language's imports.
- **`hunch conform --add` and `hunch policy accept` need a person to sign.** Without one, `conform --add` records a draft that fails nothing, and `policy accept` is refused. `hunch policy retire` now also drops a candidate you don't want.
- **Shorter check reports.** At most ten files per rule, always within GitHub's comment limit, with drafts marked. A failing check no longer says it isn't blocking, and an unknown `--format` is refused.
- **Bringing back what you turned down is noticed.** Hunch promised this and rarely did it: in a test with 133 such changes it saw 8, and it raised 10 false alarms on 98 innocent ones. It now reads what the rejected option names (a library, a container image, a CI action, a Terraform or Kubernetes resource, a command, a way of writing) and recognises it in the imports, package files and configuration of all common languages. A package counts in the whole repository, a way of writing in the part the decision is about. Comments, texts, documents, paths, lock files, removed code and what was there before never count.
- **It is said before the change, once.** The assistant hears it in one line at the edit, or before a shell command that installs or writes it: what was turned down and why, who decided it and when, what was chosen, and how to go on if it is meant. It blocks only what a person confirmed.
- **Hunch says what it can't check.** Recording a decision, signing one and `hunch veto backfill` tell for each rejected option what is watched, or that it can't be checked automatically. The assistant can name it when it records the decision (`comeback`).
- **Accepting a decision blocks only what you were shown.** `hunch review --accept` lists what would be blocked before it asks. Accepting many at once, or a plain "apply" in a sign-off, leaves warnings; "apply as blocking" makes them block. What you confirmed before stays as it was.
- **An imported ADR no longer lists the chosen option as rejected** when the document quotes, links, numbers or shortens it. When it doesn't say which option was chosen, Hunch says so and records none as rejected.
- **Every answer says how a decision stands.** `hunch why` and search showed a decision from an unmerged branch as accepted, and two live decisions on one topic both as "Decided" when the assistant opened a file. Lookups, search, context, the recent list, hooks and Claude Code's history files now all say the same: replaced by which decision, unresolved, not merged yet (which branch, whose), never merged, or reverted.
- **News from a teammate corrects what your assistant already read.** The history files were written at session start, before the first pull, and kept an old decision all session. They are now rewritten when news arrives, and an assistant that had read the old line is told once what changed.
- **Reverting a pull request also takes back what was decided in talk during that work.** Only the decisions captured from its commits were taken back. This works for squash and merge commits. Undoing another part of the work leaves the decision alone, undoing the revert brings it back, and where Git can't tell, Hunch says to check.
- **A replaced history of the team's memory repository is no longer silent.** After a force-push, nobody sent or received anything, and `sync` said only that it "did not complete". `sync`, `status`, `doctor` and one line per session now give the reason and the commands to go on without losing what still waits on your machine. Hunch never force-pushes. `hunch shared --sync` now exits with 1 when nothing could be sent.
- **`hunch new` says when a record could not be sent.** Offline it said only "added".
- **`hunch doctor` is quicker on large projects.** It read the whole repository to see whether the parser works; one file per language is enough.
- **Small things.** With the pre-commit framework, Hunch's warnings were hidden because the hook passes; the printed lines now show them (add `verbose: true` to the ones you have). `hunch report` and `hunch served` leave no folder behind in a repository without Hunch. A captured commit says "new import(s)" where it called a built-in module a new dependency. `hunch now` no longer reports on task ranking before anything was measured.

Run `hunch update` in each repository to get the new wording and hooks.
- **Every assistant gets its memory during the work, not only Claude Code.** Codex edits brought nothing, because Codex hands over its patch in another field than Hunch read. Cursor, Copilot, Antigravity and Devin each take text at other moments than Hunch used, so much of it was dropped on the way. A file's rules, decisions and past bugs now arrive at the edit where the assistant can take them there, and otherwise with the next step it does read. `hunch integrations check` says for each assistant how memory arrives. Run `hunch init` once to get the new hooks.
- **Devin gets its own hooks.** Hunch writes them to `.devin/hooks.v1.json` and leaves your own hooks there alone.
- **The same text isn't repeated within a session.** The decision that fits your prompt came again with every message, and a file's notes with every new prompt. The assistant now gets each once, and again when it changed, after a compaction, or in a new subagent.
- **Only a check that passed counts as a check.** After an edit, `cat test.ts`, `git add`, `git diff` or a test still running in the background was enough for Hunch to call the change verified. It now waits for a check that ran, finished and passed; one in the background counts once its result is seen. Files that were checked before are no longer listed again.
- **An edit is told its own file's past bugs only,** not those of a file whose path shares a word with it.
- **Hunch no longer writes findings about itself into your memory.** A finding titled "Task ranking evaluation verdict changed" was Hunch measuring its own search. Existing ones stay on disk, but are not shown or checked any more; you can delete them.
- **A damaged local file no longer switches off task reports for good.** Hunch sets it aside and starts a new one.
- **A shorter tool list for your assistant.** The list a host loads into every session is about 3,500 tokens, down from about 8,400 (3,700 in a repository with policies). Descriptions are shorter, and titles, output schemas and value limits are left out. `hunch_report`, `hunch_now`, `hunch_policy_plan` and `hunch_policy_upgrade_correction` still answer by name but are no longer listed; `hunch_hld` and `hunch_review_imported_adr` are listed only while something waits for your answer. Where your host calls only listed tools, the commands `hunch report`, `hunch now`, `hunch policy plan` and `hunch import-hld` do the same. `HUNCH_MCP_TOOLS=all` lists everything.
- **`hunch --help` is shorter.** 22 commands that git, CI or a printed message runs, such as `merge-driver` or `repair-provenance`, are no longer in the list. They work as before, and `hunch help --all` lists them.
- **New documentation, one page per feature.** What each part does, how to use it and what its limits are, with a start page, all settings, and a [reference](docs/reference.md) of every command that is written from the code.
- **Your own list of words that must not be published stays on your machine.** `.hunch/publication.local.json` was not ignored by git, so the next `git add -A` would have published the words.
- **`hunch shared` in a teammate's clone points to `hunch shared --trust`.** Without it, Hunch made an empty store of its own, and every later command failed. Connecting a shared memory now also updates `CLAUDE.md` and `AGENTS.md` at once, so they no longer change on every teammate's machine.
- **`hunch verify` no longer runs every test because Hunch saved a record.** When it finds no test files, it says which setting names them.
- **`hunch conform` no longer ends with "satisfies every invariant" below a broken draft.** `hunch conform --add` says at once when the code doesn't match, or doesn't have that name.
- **A recorded test failure no longer holds the folder your project is in.**
- **`hunch status` lists what waits for your signature, and `hunch why <topic>` finds a topic's current decision.**
- **The reason you give with `hunch remove`, `retire-constraint`, `edit`, `link` or `restore` stays on the record.** It was lost when memory rides your own commits.
- **A branch merged by fast-forward counts as merged,** and `hunch workspaces prune` offers it.
- **`hunch doctor` no longer says "no assistant CLI found" when you chose to work without one.**

### Removed

These were hardly useful, and every install carried them. A removed command says so for this one version. Your stored records and settings still load.

- **`hunch ui`,** the memory page in the browser. Use `hunch query`, `hunch why` and `hunch review`, or the VS Code extension.
- **`hunch shortlist` and `hunch evidence-map`,** two experiments, with their assistant tools `hunch_shortlist` and `hunch_evidence_map`.
- **The "Fix not carried to this function" warning.** It told the assistant to carry a fix over to a similar function. Of 119 such warnings in 21 projects, at most four were right. `HUNCH_SIBLING_WARM` no longer does anything.

## 2.1.0 — 2026-12-24

Many agents, many worktrees, fewer steps.

- **Several agents can share one checkout.** They used to rebuild the same index at the same time, and one could fail with "database is locked". Now one rebuilds, the others wait for it and use the result, and a refresh replaces only the kinds of record that changed.
- **Several agents can share one server from different worktrees.** A call for another worktree was refused while any other call was running. Now it waits its turn, up to 20 seconds.
- **`hunch branches`, `hunch workspaces` and `hunch_workspaces` no longer slow down on unmerged branches.** To see whether a branch was squash-merged they read the diffs of the last 2,000 commits. They now read only commits made after the branch left the default branch that touch a file it changed. Worktrees are checked side by side, once instead of twice.
- **Unchanged files are parsed once.** `hunch index`, `hunch doctor`, policy and conformance checks keep the parser's answer for each file in `.hunch-cache/parse.db`, shared by a repository's worktrees. Change proofs never use it. `HUNCH_PARSE_CACHE=0` turns it off.
- **A shorter tool list.** Tools that answer one question are now views of one tool: `hunch_why` (`current`, `timeline`, `bugs`), `hunch_blast_radius` (`dependents`, `to`), `hunch_merge_verdict` (`impact`, `conformance`) and `hunch_policy`. The old names still answer when called, but are no longer listed; `HUNCH_MCP_TOOLS=all` lists them. Some hosts can only call listed tools, so run `hunch update` in each repository to refresh its instruction files.
- **One call to start.** `hunch_context` takes a `title` when no task is open: it starts the task and returns its ID with the context.
- **Readable argument errors.** A call with wrong arguments now gets a short line saying what to fix, not a protocol error.
- **`hunch update` updates everything.** It upgraded Hunch and the assistant settings, and left the rest of the repository on the old version. It now also moves the exact Hunch version in `.github/workflows`, refreshes the slash commands and this clone's git hooks, and replaces Claude Code's slow `npx` hook command with the fast launcher, adding the launcher file. A guard workflow nobody edited becomes the current one; in an edited workflow only the version changes. It adds nothing you had not set up, and leaves your own commands, hooks and settings alone. The result is one line instead of a table; `hunch integrations check` still prints the table.
- **A red Hunch Guard says why.** `hunch check` names the file and the added line that break a rule, instead of every changed file the rule covers. The pull request comment lists rules that are broken apart from rules that only cover a file you changed, and the guard prints the report in the run's log and summary.
- **The guard stops outdated runs.** A new push to a pull request cancels the check of the previous one.

## 2.0.3 — 2026-12-24

- **`hunch update` no longer fails in a repository without Hunch.** It upgraded the global Hunch, then ended with "No repository integrations found" and a non-zero exit. Now it succeeds, and says that the repository is not set up and that `hunch init` adds it. `hunch integrations repair-pins` does the same. `hunch integrations check` still fails there, because CI relies on it.

## 2.0.2 — 2026-12-23

- **`hunch update` notices pnpm, Yarn and Bun global installs.** It no longer runs `npm install --global` for a copy npm does not own; it prints the upgrade command for the manager that does, and continues. This applies with `--global` too.
- **`hunch update` upgrades a global Hunch and checks the result.** When the running CLI is an npm global install, update now also runs `npm install --global` for the target version, then verifies the global version matches and fails (non-zero) if not. npm failures already stop the update; they are now covered by tests.
- **`hunch integrations repair-pins` also replaces an older Claude hook command in place.** It swaps only the older bootstrap command string in `.claude/settings.json` for the current one at the same pin, so the "older hook command" note clears. Events, matchers, timeouts, disabled hooks and comments are untouched; a disabled hook stays disabled. The legacy `.hunch/` launcher still needs `hunch init`.

## 2.0.1 — 2026-12-23

- **Signing a rule updates its public copy too.** A rule can live in both the private overlay and the public repository, and CI reads the public copy. A sign-off changed only the private one and didn't say so, so CI kept checking the old rule. When both copies say the same thing, one answer now changes both, "undo sign-off" restores both, and the question says beforehand that the words become public. When they differ, the public copy is left alone, so private wording never reaches a public file, and Hunch says so.
- **Terminal commands say when the public copy stays behind.** `hunch edit`, `hunch retire-constraint`, `hunch challenge` and the other rule commands write the private copy. They now name a public copy that was not changed.

## 2.0.0 — 2026-12-23

Memory agents can trust and that holds up under pressure. Hunch is a friend that stays out of your git history, a guide that thinks decisions through with you, and an enforcer that blocks only what breaks a rule you signed.

Several of these changes apply ideas from Stanford CS329Z, "Engineering AI Agents" (Autumn 2026): untrusted record text, compaction, long-context recall, contextual retrieval and multi-agent awareness.

### Breaking / behavior changes

- **`hunch auto-review --apply` needs a person.** Unattended automation that runs it now exits 4 and changes nothing when the plan has changes to apply. Run it in a terminal, or supply a person token (`hunch person-token init`). Dry runs are unaffected.
- **Strict stops only a change that breaks a rule.** Touching a file a blocking rule covers no longer denies an edit at `hunch firmness strict`, and no longer fails `hunch check --strict` in a commit or CI. A file near one doesn't deny an edit either. The rule is listed, and the change passes. The pre-edit hook also requires a person's signature now; a rule trusted only for its high confidence can still fail `hunch check --strict`, but it no longer denies an edit.
- **Rules written as plain sentences stop failing CI until they get a content check.** A content check says what breaks the rule: an imported dependency, a symbol, or a line pattern. `hunch check` marks blocking rules without one "check it yourself: no content check". To add one:
  - Bring the rule up in a sign-off session, signed or not, and say what breaking it looks like.
  - Or record it again in a terminal with the same statement and `--forbid-dep`, `--forbid-symbol` or `--match`: `hunch record-constraint "<statement>" --scope <globs> --severity blocking --forbid-dep <pkg>`. Pass the scope, severity and rationale again, because this replaces them. Or dispute it with `hunch challenge <id> --reason "needs a content check"`, which puts it back in the sign-off queue.
- **New repositories start with different defaults.** The first `hunch init` in a git repository writes `"auto_commit": "next-commit"` and `"index": "local"` to `.hunch/config.json`. With `--no-enforce` there is no pre-commit hook to carry memory, so `auto_commit` is left unset. Running `hunch init` again in an existing repository changes neither setting.
- **Default auto-commit holds on more branches.** With `auto_commit` absent or `true`, Hunch no longer commits on `main`, `master`, `prod`, `production`, `live`, `stage`, `staging`, `preprod`, `pre-production`, `uat`, `release/*`, `releases/*`, `deploy/*` or `hotfix/*`, or on a detached HEAD. To commit on such a branch, list it in `auto_commit.branches`. That list replaces the default, so name every branch you want commits on. The existing per-machine opt-in still covers the default branch only.
- **Delivered grounding text changed shape.** Memory from the pre-edit hook, `hunch_context` and `hunch context` now carries a framing line, wraps record text in «…», and can end with a line that repeats the top record. If you parse that text, update your parser.
- **Decision and bug search text changed, so their vector hashes changed.** The next reindex drops the stored vectors of affected records. The first `hunch embed` after that embeds them again. If you don't use embeddings there is nothing to do.
- **Re-run `hunch init` once per clone.** `hunch update` does not install the new Claude Code hook matchers for `AskUserQuestion` or the `/signoff` command. Until you re-run `hunch init`, a menu choice is not read as an answer; a chat reply still is. If your pre-commit guard is strict, pass `--enforce-strict` again, because a plain `hunch init` rebuilds it as advisory.
- **To adopt quiet mode in an existing repository:**
  1. Run `hunch quiet` to see what Hunch adds to your history.
  2. Run `hunch quiet --apply` to use the way of committing it suggests, or add `--style milestones` or `--style next-commit` to choose yourself. It stages the untracking of the code graph and does not commit. The files stay on disk.
  3. Review, then commit `.gitignore`, `.hunch/config.json` and the staged removal together.
  4. Teammates pull, then run `hunch init` once per clone. With `next-commit` this installs the pre-commit hook that carries memory.
  5. Open branches that still change the graph conflict on it one last time. Keep the deletion (`git rm --cached`).
- **Not breaking:** the new sibling-worktree overlap warning is on by default. `HUNCH_WORKTREE_OVERLAP=0` turns it off.

### Out of your way (git)

- **Quiet git.** In a new repository Hunch makes no commits of its own. Memory rides your next commit, and the derived code graph (`.hunch/symbols`, `.hunch/edges`) is gitignored and rebuilt in each clone, so branches no longer conflict on it (#740). The git hooks refresh the local graph, and `hunch check` builds it when it is missing, as in CI.
- **One memory commit per milestone (`"auto_commit": "milestones"`).** Hunch holds memory while work is going on and makes one commit when an operation is finished: a task closed with nothing failing (`hunch_task` finish or `hunch task finish`), a turn the host closed after its checks passed, or `hunch milestone [label]`. It waits, and says why, while tracked files outside `.hunch/` have uncommitted changes, anything is staged, a merge or rebase is in progress, or HEAD is detached. It also waits on the default branch, on a deployment branch and in CI. It never pushes and commits only files in `.hunch/`. `{ "milestones": ["main", "!qa"] }` allows a branch that is normally held and excludes another. Hunch versions before this one don't know the value and make no commits.
- **`hunch quiet` helps you choose.** People work differently: through pull requests, straight on the main branch, alone or in a team. `hunch quiet` shows what Hunch adds to your history, reads how changes landed, and suggests `milestones` or `next-commit` with its reason. Nothing changes until you run `hunch quiet --apply`. `--style` picks one yourself. Without `--style`, an existing `auto_commit` choice is kept, except `true`, which is the default. `--apply` also takes the derived code graph out of git, keeps a strict pre-commit guard strict, and refuses a config it cannot parse. If the graph holds relationships a person reviewed, it stays committed, because they exist nowhere else. `hunch doctor` points here when it applies.
- **No commits on deployment branches or a detached HEAD.** Under the default policy, a capture commit no longer lands on these. The branch names are listed under "Breaking / behavior changes". State-contract writes and a hand-typed `hunch sync --commit` are outside this policy, as before. The record stays in `.hunch/` for you to commit, and the notice says why.
- **No commits from a copied worktree.** A worktree folder copied with `cp -r` shares its HEAD with the original, so a commit in the copy landed on the original's branch. Hunch now refuses to commit there and says so.
- **Better graph merges.** For repositories that still commit the graph, the merge driver now merges a symbol field by field. Before, it kept one whole record, so a new call on one branch was lost when both branches touched the file. Added and removed calls from both sides are now kept (#740).

### Faster and lighter

Measured with the built CLI on a repository with about 1,200 decisions; times vary by machine.

- **Commits no longer wait on Hunch.** `hunch check --staged --strict` took 36 s and now takes 0.4 s: it asks git only about the rules and rejected approaches it reports on, not about every file any record names. The post-commit sync took 24 s and now takes 0.3 s: it re-indexes only when a rule could compile into a policy.
- **Quicker edit hook and lookups.** The strict pre-edit hook went from 2.7 s to 0.6 s, `hunch why` from 5.7 s to 0.8 s, `hunch context` from 2.3 s to 0.8 s. The search index is rebuilt only when a record file changed, including by hand.
- **Two machines no longer rewrite each other's files.** Correction evidence stores a repository label derived from git remotes. When two machines derived different labels, every commit rewrote all of it. A label difference alone no longer writes anything.
- **Agent docs stay put.** `CLAUDE.md` and the other generated docs are no longer rewritten just because a record count moved a little (up to a tenth). A changed rule is still written at once, and `hunch grounding --refresh` still writes exact counts.
- **Smaller tool definitions.** The MCP tool list that hosts may load into every session is about 1,400 tokens shorter. `hunch_context` advertises its output by the fields a caller keys on; the full shape is still validated.
- **Fewer turns and tokens per edit.** A signed rule reaches the agent once and in full; before, it came twice, once cut off, which cost a lookup. Per-line boilerplate, untitled task history and dependents inside the edited file are gone. The first-prompt reminder no longer tells agents to look up what the edit hook delivers anyway.

### Trust boundary

- **Security: `hunch auto-review --apply` is person-only.** Applying a plan accepts drafts as `human_confirmed` and arms their rejected-alternative tripwires as blocking, so it now needs a person (an interactive terminal or a person token), exactly like `hunch review --accept-verified` and `--reject-duplicates`. Without one it exits 4 before any change. A dry run (no `--apply`) and an `--apply` whose plan changes nothing still run anywhere. Before this, an agent with shell access, or drafts synthesized from untrusted commit/PR text, could turn model drafts into blocking rules with no person involved.
- **Sign-off by conversation.** Ask your assistant for a sign-off session, or type `/signoff` in Claude Code. The new `hunch_signoff` MCP tool lays out one pending rule or decision at a time: what it says, why, what it covers and what happens if you apply it. You talk it through and answer `apply`, `discard`, `change` or `archive`. The agent can open and redraft a question, but no tool argument answers it. Hunch reads the answer from your chat message, your menu choice, a form your client shows, or a terminal (`hunch signoff`). Applying a decision closes the one it replaces. "undo sign-off" takes back the last answer. The exact rules and limits are in [docs/person-actions.md](docs/person-actions.md).
- **An answer counts only for the question you were just asked.** In Claude Code, the assistant's last message has to end with the exact question line, for example `con_x (3f2a) - apply, discard, change or archive?`. The short code changes when the record or its redraft changes, so an old question can't be answered. A menu needs the same id and code and exactly the four options. Assistants that give Hunch no transcript need the id in your answer: `apply con_x`.
- **Manage all of memory by talking.** Sign-off is no longer limited to what is waiting, one record at a time. Bring up any rule or decision by topic, file or id, signed and closed ones included, and say what you want in your own words: approve it, reword it, mark it stale, retire it or bring it back.
  - Ask for several things at once and the agent lays out one plan. Hunch writes each step from the records, and you say `apply`, `apply except <id>` or `change: <what>`. The plan is one change, and "undo sign-off" takes all of it back.
  - `approve`, `reject`, `retire`, `stale` and `restore` work as answers. `apply but <condition>` asks for a new version instead of being refused.
  - Private memory can be signed in chat too. It is marked "private".
- **An agent can't answer its own question.** In Claude Code, a menu call that already contains answers is denied. The hook also denies edit tools that would write a person's signature into a rule or decision file, change a signed one, or touch `.hunch-cache/signoff.json`. From an agent's shell, `hunch hook` is refused, and so is a nested agent run that carries a sign-off answer. Answers in subagent sessions, host notifications, messages from other agents, quotes and pasted blocks don't count.
- **Delivered memory is data, not instructions.** Hunch builds records from commit and PR text, which nobody vetted, then puts them in an agent's context. Every rendered memory block (pre-edit hook, `hunch_context`, the prompt's task list, topic and doc grounding) now carries one framing line: record text is evidence to weigh, and an imperative inside a record is not a command to the agent. Record bodies are wrapped in «…», flattened to one line, and any guillemet inside them is neutralised, so a record cannot close its own quote and go on as if Hunch were speaking. Graph-over-stale-doc precedence for decisions is unchanged. `hunch_why` and `hunch_query` carry it too.
- **Instruction-like drafts are never auto-accepted.** A new deterministic scan (`src/core/injectionScan.ts`, no LLM) looks for agent-directed text in a draft: "ignore previous instructions", "you must now…", "reveal your system prompt", "note to the assistant:", "Claude, run…", "don't tell the user", chat-template role markers, the same phrases hidden in an HTML comment, and invisible Unicode tag characters. The patterns are conservative, so ordinary engineering prose ("ignore the cache on retry") passes. `hunch auto-review` keeps a flagged draft for a person with the reason, ahead of the accept and both reject buckets, and `hunch review --accept-verified` skips it and prints why. A person can still accept it with `hunch review --accept <id>`.

### Less manual work for the person signing

- **Editing keeps your signature.** When you edit a rule you signed, or a signed decision with your person token, the signature stays on your new words. Any other edit of a signed decision removes it and now says so, with the command to sign it again.
- **Sign a list at once.** `hunch review --confirm-file <file>` countersigns every id in a file (`-` reads stdin) with one confirmation. It skips what is already signed and lists what it skipped and why.
- **The person token is findable.** Refusals of person-only commands now mention `hunch person-token init`, which saves typing each id.
- **Fewer "already defined" notes.** The duplicate-name note in `hunch check` ignores names declared inside a function and anything in test files.

### Blocks only real breaks

- **Strict stops real breaks.** At strict firmness the pre-edit hook denies an edit when its added lines match the content check of a blocking rule a person signed, or bring back an approach a signed decision rejected. A signed blocking rule without a content check is shown to the agent instead, once per session for each file, and the edit goes through. Blast radius no longer denies an edit. Locked design files stay protected. `hunch check --strict` fails on a blocking rule only when the change breaks its content check, or when the diff is incomplete and the check can't be evaluated. Its gates for confirmed rejected approaches, regressions and policies are unchanged.
- **Content checks see more, and blame less.** Import checks now also see `export … from` and `import()`. An edit is judged by the whole lines the resulting file gains, so changing one word inside an import is caught, and a line the file already had is not blamed on this edit.
- **Stop and probe gates remind once per turn.** The "run your checks" stop gate and the pre-edit evidence gate each block at most once per turn, down from twice. The separate strict check for a broken rule or a rejected approach written through the shell still holds the turn up to twice.
- **Questions no longer hold up work.** Open escalations are now worded as something to raise when the work depends on them, not as a reason to stop.
- **The strict edit gate breaks repeated-block loops.** When the same rule blocks an edit to the same file 3 times in a row in one session, the deny text changes: it says this is the Nth identical block, quotes the rule and what in the edit matched it, and points to the ways out (change approach, or ask the user, since only a person can retire or replace a rule). The edit is still denied. A block by a different rule or on a different file starts a new count. The count lives in the hook's existing per-session state.

### Survives compaction and long context

- **Blocking rules survive context compaction.** A compaction summary can drop an instruction the agent was given ("confirm before acting"), after which the agent acts as if it never existed. On `SessionStart` with source `compact` or `clear`, the hook now re-states the repo's in-force blocking rules (active, and passing the same gate that lets a rule fail a commit: blocking severity plus human-confirmed or high confidence), one line each with its id in the CLAUDE.md "Top invariants" format, capped at 8. Rules scoped to files this session edited come first. `PreCompact` still only resets the delivery dedup, since its output never reaches the model. Blocking rules in a private overlay are counted, not quoted or named; their text arrives when the agent edits a file they cover. With no blocking rule nothing is added; `startup` and `resume` are unchanged.
- **Grounding ends by repeating its top record ("lost in the middle").** Models use the start and end of a long context far more than its middle. Ranked memory delivered by the pre-edit hook, `hunch_context` and `hunch context` already leads with the highest-priority record (blocking constraints first, then by rank); a payload with three or more items now also ends with one line, `↩ Top priority (repeated from first item): <id> — «<one-line statement>»`. It names the record's id and title or statement, never its full body, spends only budget that is left, and is left out of the hook's dedupe identity because it depends on order. Ranking and the existing item caps are unchanged.

### Retrieval and signals

- **Contextual search text for decisions and bugs.** A decision's search text (the FTS row, which is also the text that gets embedded) now ends with a short context block: its topic, related component names, related file paths (up to 12), and the alternatives it rejected. A bug's text adds its affected files (up to 12). So `hunch query "why not memcached"`, a topic key, or a file name now finds a decision even when its own prose never uses that word. This needs no LLM. Decisions with none of these fields index exactly as before. The FTS index rebuilds on every reindex, and changed text changes the content hash, so stored vectors for changed decisions are pruned on the next reindex and re-embedded by `hunch embed`. Nothing to migrate.
- **MCP tools never return a blank answer.** An empty observation is itself read as a signal, so an agent guesses at what it means. `hunch_now` on an empty graph, `hunch_workspaces` with filters that match nothing, and `hunch_structure` on an unindexed repo now say so in one sentence naming what was searched (structured output is unchanged). Every `hunch_*` tool also gets a backstop: a result whose text is empty or whitespace-only is replaced by "`<tool>` found nothing for `<input>` — no results." The pre-edit hook still emits nothing on a miss.

### Multi-agent awareness

- **Sibling-worktree overlap warning.** When the file an agent is about to edit already has uncommitted changes in another worktree of the same repository on this machine, the pre-edit hook adds one advisory line naming that worktree's path and branch (never a deny; once per session per file; silent on a miss). Read live from local git only (`git worktree list` plus one `git status --porcelain` per sibling, run concurrently, 1.5 s timeout each, 2000-path cap, at most 32 worktrees), cached for 10 s in the hook cache directory, and skipped with no git call at all when the repository has a single worktree. Exact file match only: a shared directory is where parallel work normally happens. Kill switch: `HUNCH_WORKTREE_OVERLAP=0`.
- **`hunch workspaces` / `hunch_workspaces` show per-worktree changes.** With more than one worktree on this machine, the inventory gains a CHANGED column (uncommitted file count, `(here)` for the current worktree, `(N overlap)` for files also changed in the current one) and a note per overlapping worktree naming up to five shared files. A branch checked out in two worktrees (`git worktree add --force`) is flagged. `--json` and the MCP structured result carry `local_changes` and `same_branch`. Live only; never written into a workspace record.

## 1.63.0 — 2026-12-08

- **`"auto_commit": "next-commit"` (#729).** An opt-in team mode in `.hunch/config.json`: Hunch never creates a commit of its own (hooks, MCP, `hunch serve` and state writes included), on any branch. It holds every dirty public `.hunch/` file (modified or new) in the clone-local `.hunch-cache/held-captures.json` with the hash of its bytes, and the pre-commit hook (`hunch fold-held`) stages exactly those into your next commit, so a review or CI gate keyed on the pushed file set sees no separate `hunch: capture` commit. The fold is all or nothing and never blocks a commit: it stages nothing if a held file changed since capture, if you staged different content for it, during a merge/rebase/cherry-pick/revert, or for a partial commit (`git commit <paths>`). Like the default commit path, it never folds a deletion of a tracked `.hunch/` file (it prints one line with the count; restore the files or commit the deletion yourself), nor a file that is gitignored since it was held, and it stages with the same line-ending handling as the default path. Held names are literal paths (no glob or `:/` magic) and non-ASCII names are recorded exactly. A commit that fails after the fold leaves the fold's staging in place and the next fold re-stages the current bytes over it. `git commit --amend` does fold (it is still your commit). In this mode hooks (the post-merge `grounding --refresh` included), MCP and `hunch serve` never refresh grounding docs (CLAUDE.md, AGENTS.md, ...), even with a per-machine `autoCommit: false`, and the fold never stages them; commands you type by hand (`hunch sync`, `hunch grounding --refresh`, `hunch update`) may refresh them on disk, and a hand-typed `hunch sync --commit` still commits. The fold line in the pre-commit hook is guarded by a shell check of `.hunch/config.json`, so no extra process runs in any other mode. Re-run `hunch init` (or reinstall hooks) to add it to an existing pre-commit hook; `hunch doctor` and `hunch status` warn when this mode is on and the hook lacks it; pass `--enforce-strict` again if your guard is strict, since a bare `hunch init` rebuilds the block as advisory (as before). The held-list lock claims a stale lock atomically and treats a lock past 10 minutes as stale when its owner cannot be proven alive. The default mode and `true`, `false` and `{ "branches": [...] }` behave as before.

## 1.62.5 — 2026-12-08

- **Rule replace is crash-safe.** `hunch replace` activates the new rule before retiring the old one and records a `replaces` marker, so a crash never leaves zero rules enforced; `hunch doctor` reports a pending replace with a finish command (#702, #726).
- **Rule-check log rotation is race-safe.** Concurrent hooks no longer lose or duplicate log lines while the log rotates (#705, #726).
- **Printed commands escape unsafe ids.** Copy-paste hints quote ids and escape control and bidi characters (#726).
- **Linked worktrees no longer rewrite tracked grounding docs.** In a linked git worktree where `.hunch/` is gitignored, the automatic grounding refresh rewrote CLAUDE.md, AGENTS.md and the other instruction docs from the worktree's tiny local graph. It now skips them there, and `hunch grounding --refresh` prints a note saying it skipped; `hunch init` and migrate still regenerate explicitly. A Hunch root in a subdirectory of the main checkout still refreshes (#727).
- **Capture commits no longer rewrite grounding doc line endings (#730).** With `core.autocrlf=true`, CLAUDE.md/AGENTS.md were committed with their CRLF working bytes; they now stage with the repo's own EOL settings.
- **Codex TOML and slash-command writers keep the file's line endings (#731).** CRLF stays CRLF, LF stays LF, new files are LF.

## 1.62.4 — 2026-12-07

- **`hunch why <file>` is much faster on large repos.** It, and the status/drift staleness check, prefetch last-change dates concurrently with the exact per-file git command, taking about 196 s down to about 17 s on a 9.7k-doc repo with identical output (#723).
- **A 0-byte merge tombstone is reported as deleted-by-merge.** It is no longer reported as unreadable (#703, #724).
- **The capture-tests summary counts promoted rules and drafts correctly.** (#704, #724)

## 1.62.3 — 2026-12-03

- **Prompt-list records are no longer inferred as applied.** Records shown only in the prompt memory list no longer get an inferred application, so `with_inferred` never exceeds `with_delivery` (#721).
- **Stop uses the host's last assistant message when given.** The inferred-application check reads the final text the host supplies instead of re-parsing it from the transcript (#721).
- **Edits made by subagents count toward inferred applications.** A record whose scope a subagent edited is now inferred as applied (#721).
- **A cited id must stand alone.** An id inside a longer identifier no longer counts as cited (no prefix match) (#721).
- **Host tags with attributes are stripped from prompts.** Blocks such as `<agent-message from=...>` no longer drive selection or read as the human's words (#721).
- **A relay continuation inherits the selection.** With no `continues` link, a `relay:` prompt now inherits the selection when exactly one recent selection exists for the same repo (#721).
- **Subagent briefs put the task's selected records first.** (#721)
- **Stop is cheaper when nothing was delivered.** It skips the team store and the transcript read, and subagent transcripts are read with a 2MB cap (#721).
- **Python `# type:` lines inside a docstring count as changes.** Limit: only when the docstring opener is part of the diff (#721).
- **Sibling-fix lessons are covered end to end.** A new test runs them through `computeLessons` (#721).

## 1.62.2 — 2026-12-03

- **Prompts with no task content select nothing.** A one-word prompt such as "ok", "status" or "continue" no longer pulls records into the task selection; a prompt needs at least two content words unless it names a path or a distinctive identifier. Relay continuations, compaction summaries, interrupts and subagent hand-back prompts also select nothing of their own and keep the selection of the task they continue. Text inside a bare `<agent-message>…</agent-message>` block (no attributes on the open tag) is treated like other host text: it is not read as the human's correction and does not drive selection (#719).
- **Applications are inferred from what the task did.** At Stop, Hunch infers an application claim (`host-inferred`) for a record delivered in the task when the task edited a file in that record's scope, or when the final assistant message cites the record's id (Claude Code transcript). An edit never counts for a constraint scoped only to the whole repo. The task report shows a new "application inferred by host" line (#719).
- **`hunch_check_constraints` counts as a consult.** Constraint ids listed in a `hunch_check_constraints` result are recorded as consulted, like `hunch_why`, except repo-wide-only constraints; the inferred claim says which tool consulted the record. Claude Code PostToolUse hooks now match `mcp__hunch__hunch_check_constraints`; re-run `hunch init` to install them (#719).
- **Lesson history counts only real deliveries.** The lesson-history query now reads only delivery and save events (#719).
- **A Python type-comment change is not a sibling fix to carry.** In `.py`/`.pyi` files, a sibling commit whose only change is to whole-line `# type:` comments no longer counts as divergence, so Hunch stops warning "Fix not carried to this function" for it. Every other line, and every commit subject, is judged as before. Cached sibling lessons are recomputed once (#718).

## 1.62.1 — 2026-12-02

- **Delivery envelopes now accept ranking policy `hunch.delivery-profile/2` on read.** Hunch still writes `/1`; a later release switches to `/2` once installed readers accept it, so mixed Hunch versions sharing one checkout keep reading each other's task reports.
- **The architect profile keeps its cross-kind order.** For architect delivery, an exact-file constraint still ranks first among constraints of its severity, but it now takes the slot of another constraint instead of moving past relationships or other kinds. Builder and reviewer are unchanged.
- **Task selection uses the same constraint score as delivery.** When path hits and term score tie, a constraint scoped to a file named in the prompt now wins over a broad-glob constraint of the same severity.

## 1.62.0 — 2026-12-01

- **A cold or failing npx download no longer blocks every tool call.** When the hook's pinned npx fallback cannot run Hunch (the download fails or times out, or npx exits non-zero), hosts that fail closed on a non-zero hook exit (Claude Code Code Mode) blocked every tool call with no Hunch message. Now that call runs without Hunch checks and says so on stderr and as a system message in Claude Code, with the fix (run `npx @davesheffer/hunch@<version> init` or install that version to warm the cache). A deliberate deny (exit 2) still passes through, and `HUNCH_HOOK_NPX_TIMEOUT_MS` optionally caps the npx fallback (unset: no cap). Re-running `hunch init` installs the new hook command, and `hunch doctor` now notes older hook commands and tells you to do so (#680).
- **The person token is stripped in every spelling inside the CLI too.** `takePersonToken` now removes every case-insensitive spelling of `HUNCH_PERSON_TOKEN` from the process environment (it still reads the token from `HUNCH_PERSON_TOKEN`), as `hunch ui` already did for its children. In the matrix release tooling, `hasPersonToken(undefined)` now checks `process.env` (what `run()` inherits) instead of reporting no token, and a test pins the anonymous lane's use of it.
- **Dependency update for a security advisory.** `cross-spawn` is now 7.1.2, which fixes GHSA-ghv9-86vm-4v8m (command injection on Windows when spawning batch files) (#711).
- **Records shown in the prompt now count as delivered.** The memory list the prompt hook prints is recorded as a `(prompt)` delivery with served receipts, so those records show up in usage metrics and an agent can claim them. Records the confidence gate abstains from stay hidden; records with stale provenance still print but cannot be claimed. `(prompt)` deliveries are left out of grounding everywhere (lessons, task card, conformance, summary, activity, ranking, unknowns, HTML and public export, lesson history). (#712)
- **Prompts about Hunch itself no longer select unrelated records.** The word "hunch" is dropped from task selection unless enough live records carry it, and in a prompt that names Hunch the words decision, constraint, findings and invariant are dropped on the same terms; elsewhere they stay task words, and the verb "find" is never dropped. A prompt made only of such words selects nothing. When the prompt selection covers none of an edited file's records, edit-time grounding for that file is no longer filtered by it. (#712)
- **Opening a record with `hunch_why` counts as using it.** Hunch records each `hunch_why` call and, when the record was delivered earlier in the task, infers an application claim with the new attribution value `host-inferred` on close, settle and MCP finish. Claude Code and Codex PostToolUse hooks now match `mcp__hunch__hunch_why`; re-run `hunch init` to install them. `hunch_task` finish also accepts bare `{record_id, action}` claims; a bare claim for a record not delivered in the task is skipped and listed on the card instead of failing finish. Task reports skip unknown ledger event kinds instead of failing, and the shell-baseline refresh is skipped for `mcp__hunch__*` tools. (#712)
- **A constraint scoped to the exact file ranks first.** When a constraint's scope names the target file exactly (a literal path, no wildcard or trailing `/`), it now ranks above constraints that reach the file only through a broad glob or directory, within the same severity. A same-name file elsewhere in the tree gets no boost, broad scopes get no penalty, and blocking constraints are still always delivered. (#713)

## 1.61.0 — 2026-11-26

- **Rules have a lifecycle: Draft, Active, Challenged, Retired.** A person approves a Draft with `hunch review --confirm <id>`; Draft rules warn but never block. Any agent can challenge a rule (`hunch_challenge` over MCP, or `hunch challenge <id> --reason`); a challenged rule keeps blocking until a person clears it (`hunch challenge clear <id> --reason`), replaces it (`hunch replace <old> --with <new> --reason`) or retires it (`hunch remove <id> --reason`). Challenging an already challenged rule is refused and keeps the first challenge. Rules link to their `source_session` (hook `session_id`) and `source_run` (`HUNCH_RUN_ID`). Rule checks are logged to the git-ignored `.hunch/local/rule-checks.jsonl`, which never leaves the machine and holds no code or prompt contents. New: `hunch rules --json`, `hunch rule show <id> --json`. See [docs/rule-lifecycle.md](docs/rule-lifecycle.md). (#701)
- **Person-only rule actions are enforced by the CLI.** Approving, rejecting, clearing a challenge, replacing, retiring, restoring, editing or re-linking a rule, and the import, duplicate and derived-rule review actions, now need a person. A person proves themselves either at an interactive terminal (stdin and stdout both a TTY), by typing the rule id when asked, or with a registered `HUNCH_PERSON_TOKEN`. Otherwise the command exits with code 4 ("person required") before writing anything. Run `hunch person-token init` once in your own terminal to create a token (`--rotate` replaces it). It prints the token once and stores only its sha256 in `~/.hunch/person-token.json`, read from the operating-system account home only, so `HOME`, `USERPROFILE` and `HUNCH_HOME` are ignored. A token that is set but does not check out is refused, with no fallback to a terminal prompt, and the CLI removes the variable from its environment so the programs it spawns never inherit it. This is a guard against agents acting by mistake with normal tools, not a defence against a hostile program running as the same user. See [docs/person-actions.md](docs/person-actions.md). (#701)
- **Without a person, new rules land as Drafts.** `hunch_record_correction`, `hunch new constraint`, `hunch derive-rules`, `hunch capture-comments`, `hunch record-constraint` for a new id, `hunch test` promoted guards and `hunch review-memory capture --apply` (including automatic review memory) write a `draft` with `agent_recorded` provenance unless a person is verified. A Draft warns on matching edits and never blocks, also under `hunch check --strict`, until a person confirms it. `hunch test` and review-memory never prompt, so only a person token counts there. (#701)
- **MCP can no longer retire or reactivate a rule.** `hunch_record_correction` with `supersedes` now opens a challenge ("superseded by <new id>") on each old rule instead of retiring it, and the old rule stays enforced until a person runs `hunch replace`. Re-recording an active or challenged rule is refused (use `hunch_challenge`), and re-recording a retired rule brings it back as a Draft. `hunch_review_imported_adr` needs the human's confirmation to decline an ADR as well as to approve it; otherwise nothing is written and the agent is told to have the person run `hunch review --decline-import <id>`. On the constraints facet, `nuryel_write` keeps an existing rule's status, challenge, `retired_from` and source fields, and always creates a new rule as a Draft. (#701)
- **Retiring a rule remembers its status.** `hunch remove`, `retire-constraint` and `replace` record `retired_from`, so `hunch restore` returns a Draft to Draft and an Active rule to Active. A person re-recording a draft or retired rule with `hunch record-constraint` keeps that status and says so. (#701)
- **`hunch ui` never holds the person token.** Its spawned CLI runs without `HUNCH_PERSON_TOKEN`, so a person-only action from the page is refused and the page shows the exact command to run in your own terminal. (#701)
- **Public data-format change: schema v4.** The rule `status` enum gains `"draft"`, rules gain lifecycle fields, and `schema_version` becomes 4. The migration keeps every existing rule Active. The first write of a Draft raises the manifest to v4; an older build warns that the store is newer and skips the v4-only records it cannot parse, so mixed-version teams should upgrade together. Code that reads `.hunch/` JSON and switches on `status` must accept `"draft"`. (#701)

## 1.60.0 — 2026-11-23

- **Antigravity's Stop hook gets 30 s instead of 15 s.** Hunch wires no post-tool event for Antigravity, so its Stop gate judges every file that differs from HEAD: the changed-file list, then the Veto and the invariant check, each with its own git budget. On slow git that can pass 15 s, and Antigravity then killed the hook, which gave no verdict and lost its Stop bookkeeping. `hunch init` now writes `timeout: 30` for the Stop handler, Antigravity's documented default; PreInvocation and PreToolUse keep 15 s. `hunch update` does not rewrite hook entries: an existing install picks this up by re-running `hunch init`, which replaces only Hunch's own entries. (#688)
- **An imported ADR's approval no longer depends on line endings.** `hunch import-adr` hashed the file's raw bytes, so the same unchanged ADR got a different source hash on a Windows `core.autocrlf` checkout (CRLF) than on Linux, macOS or CI (LF), and re-importing on the other side dropped its approval back to pending review. The importer now reads and hashes the ADR with line endings normalized and a leading UTF-8 byte-order mark removed, so a CRLF, CR-only or BOM copy maps to the same decision and the same hashes as the LF file. Approvals made from LF checkouts without a BOM stay valid; one made from a CRLF checkout or a BOM-prefixed file shows as changed once and needs re-approval. (#673, #689)
- **A deny now warns that a scripted batch may be partly applied.** In a Code Mode script or another multi-call script, a denied write reaches the script as that one call's exception, and the script can carry on, so the writes before and after it land. Every pre-edit deny reason now ends with a note to review or revert the batch's other writes before continuing. (#676, #690)
- **Quoted text no longer reads as a correction.** The prompt hook suggested `hunch_record_correction` when a prompt merely quoted a correction phrase, such as `echo "No, that's wrong. Never do X again."` in a command to run. Correction detection now ignores text inside fenced code blocks, inline code, double-quoted strings, `>` blockquote lines and `<pasted_content>` blocks, and reacts only to the human's own words. Single-quoted text still counts, since a single quote is also an apostrophe. Curly apostrophes (`don’t`, `that’s`) are now recognized in correction cues. (#677, #692)
- **A commit that only refreshes Hunch's grounding docs is no longer captured as a decision.** Committing just the regenerated `HUNCH:START…END` stats block in `CLAUDE.md`, `AGENTS.md` or `.github/copilot-instructions.md`, or the generated `.cursor/rules/hunch.mdc` and `.windsurf/rules/hunch.md`, made the post-commit hook record a decision about Hunch's own stats line, which then bumped the count it described and triggered a follow-up capture commit. `hunch sync` now skips a commit whose every changed file is one of these and whose text outside the managed block is unchanged (line endings and a byte-order mark aside). A human edit to the authored part of `AGENTS.md`, or a grounding refresh committed alongside other files, is still captured; text inside the managed block and the two rules files counts as generated, since Hunch overwrites it. A Hunch root in a monorepo subdirectory is recognised, and the check runs no git command unless every changed path is a grounding doc. (#658, #693)
- **The Stop VERIFY gate fired again after a passing check.** It now credits a passing node check with flags before `-e` or `--test` (such as `--experimental-strip-types` or `--import tsx`) and any passing check run through `hunch task verify <id> -- <command>`. This closes one way a passing check could leave the gate firing (#679, #696)
- **Docs stamped by a pre-release build no longer read as "written by a newer Hunch".** The published renderer stamped grounding blocks with template 2, but pre-release builds had stamped template 7 (CLAUDE.md) and 4 (AGENTS.md, Copilot, Cursor, Windsurf), so the latest release reported those docs as newer, froze their prose and told you to upgrade Hunch, which no published version could satisfy. The template is now 8, above every pre-release stamp, so those docs count as older and are re-rendered on the next `hunch grounding --refresh` or sync; release docs re-render with the same prose. Text outside the managed block is kept as written. The "newer Hunch" message now also names `hunch grounding --refresh --force` as the way out on the latest release. (#659, #698)

## 1.59.0 — 2026-11-23

- **Generated slash commands stay out of the model's skill listing.** The `/capture`, `/heal` and other commands `hunch init` writes to `.claude/commands` were listed to the model as skills on every turn, about 276 prompt tokens that agents never used in 20 bench sessions. Each template now carries `disable-model-invocation: true`, so the commands still work when a human types them, and a measured first call fell from 19550 to 19286 tokens. `/heal` and the capture refusal messages now name `hunch_capture_decision` directly. Existing installs pick up the change on `hunch init`; a command file without the `hunch:generated` marker stays user-owned. (#684)
- **`hunch_check_constraints` accepts a path list.** A scope such as `"a.ts, b.ts"` was matched as one literal path, so the tool answered "No constraints" even when a blocking rule covered `a.ts`. The scope is now also split on commas and line breaks, while the whole string is still tried, so a path containing a comma matches as before. Results are de-duplicated and sorted blocking, warning, advisory. (#684)
- **A shell command is no longer blamed for another session's edits.** With two sessions in one checkout, a file the other session changed through its Edit or Write tool while this session's shell command ran was grounded as "this shell command wrote" it. Each session's successful edit-tool writes now leave a short-lived claim of the file's fingerprint in a per-repository claims file next to the shell baselines. A written file whose current fingerprint is another session's or subagent's claim is left out of that grounding; a file changed again after the claim is grounded as before. Enforcement is unchanged: the shell Veto, the invariant check and the Stop gate still judge every file that changed, because the command may have written the file before the other edit landed. Shell results never claim. (#686)
- Tests now cover the Stop gate blocking a shell-written forbidden import, on Claude Code and in Antigravity's tree mode. (#687)
- Tests now pin that correction detection reads only what a human typed: command and tool output (Bash, PowerShell, Read), a background shell's completion event, and background output that arrives late as a host notification (`<task-notification>`, `<system-reminder>`, local command output) never raise the correction nudge, even when the output reads "No, that's wrong. Never do X again." (#678)

## 1.58.0 — 2026-11-21

- **`hunch switches` says when the loop switch is inactive.** With `HUNCH_PIPELINE=0`, `loop on` now reads `inactive: HUNCH_PIPELINE=0 disables the pipeline`, since no loop text is delivered then. A daemon test pins the default loop-off SessionStart: served by the daemon, it matches the in-process output and carries no loop text. (#682)
- **The SessionStart operating loop is now opt-in.** Hunch used to add its six-step operating loop (scope, evidence, change, verify, attack, report) to every session start. In a paired agent benchmark on the bench VM (5 SWE-bench pairs x 2 reps, daemon, lean grounding and quiet hooks on), that text roughly doubled the agent's test runs and turns: without it, cost per session fell from $0.219 to $0.157 and wall time from 54 to 35 s, with first-task accuracy within run-to-run spread. The new `loop` switch turns it back on: `HUNCH_LOOP=1`, `hooks.loop: true` in `.hunch/config.json`, or `hunch switches loop on`. Failure capture, verify obligations and the rest of the pipeline are unchanged, and `HUNCH_PIPELINE=0` still disables everything. `hunch footprint` counts the loop only when it is on. (#682)
- **Import a high-level design, close its gaps with the human, and export one standard HLD.** `hunch import-hld <file>` reads a Markdown design with Mermaid diagrams, a bare `.mmd` file, or a draw.io diagram (plain or compressed), with no LLM. It finds the components and connections and turns every gap into a question: a component the text never explains, a connection with no protocol, a concern the design never addresses (goals, data, non-functional requirements, failure handling, security, rejected alternatives), a box that matches nothing in the code, and code components the design leaves out. The draft lives in `.hunch/hld/`, and the source document is never rewritten. Your coding assistant asks the questions one at a time through the new `hunch_hld` MCP tool and records the human's answers. It is told never to answer them itself, and you can also answer with `hunch hld-answer`. Re-importing an edited design keeps the answers that still apply. `hunch hld-approve <file> --reviewed-by <name>` approves a fully answered draft in an interactive terminal only, and locks both the source and its answers. `hunch export-hld [file]` (default `docs/hld/HLD.md`) writes one standard HLD from the public graph: components with a Mermaid dependency diagram, decisions in force with what they rejected, constraints, and approved designs with their clarifications. The output is deterministic and carries a `hunch:generated` marker with its body hash. `export-hld --check` fails CI when the file is missing, behind the graph, or edited by hand, and a hand-edited file is only overwritten with `--force`. `hunch hld` lists drafts and shows one draft's questions. (#663)
- **Approved HLDs and diagrams can be locked.** `hunch lock <file> --reviewed-by <name>` records the file's exact sha256 bytes in a committed `.hunch/locks.json` (kinds: `hld`, `diagram`, `adr`, `doc`). From then on the agent hooks hold the file immutable, in every firmness except off. An Edit, Write or MultiEdit on a locked file, or on the registry itself, is denied before it runs. A shell command that changed a locked file is blocked right after it runs, and the Stop hook holds the turn open while any locked file differs from its approved bytes or a committed lock has been removed (at most twice per turn). The reasons tell the agent to restore the file and ask a human; they never name a way around the lock. `lock` and `unlock` need an interactive terminal, so an agent's shell cannot approve its own change. Re-running `lock` on an edited file re-approves its new contents. `hunch locks` lists the locks, and `hunch locks --check` exits non-zero on a modified, missing or removed lock, for CI or a pre-commit hook. Every block is written to `.hunch/events.log`. (#662)
- **The Veto Guard now covers files written through the shell.** The live Veto tested only the text an Edit, Write or MultiEdit proposed, so an agent that wrote the same rejected approach with a heredoc, `sed -i`, a `python -c` script or PowerShell met no guard. nuryel-bench found it on Windows: under strict firmness and a human-confirmed tripwire, 2 of 27 runs wrote `localStorage` through the shell unblocked. In strict mode, after a Bash or PowerShell command the PostToolUse hook now compares each file the command wrote with its HEAD version and runs the same Veto over those lines. Claude Code gets `decision: "block"` with the decision's reason and an instruction to revert; hosts without a post-tool block get the reason as context. The Stop hook re-checks only the files this session wrote through the shell (their lines measured against HEAD); on a host with no post-tool event (Antigravity) it judges every file that differs from HEAD instead (every indexed file when there is no commit yet), and holds the turn open at most twice per turn, on a counter of its own so it never spends the VERIFY gate's blocks. Only lines the file gained count: its lines less the HEAD version's lines, compared trimmed, so a file that already held the pattern, a moved or re-indented line, or a CRLF/LF change is not a violation. A file new to HEAD counts in full unless it is an exact move: its git blob id (as git would store it, line-ending and working-tree-encoding filters applied) equals a deleted file's, or its decoded lines equal one deleted file's (line endings and text encoding aside, not trimmed), that deleted file lying in the scope of every blocking tripwire covering the new path (each deleted file excuses one new file at most; content comparison is bounded to 200 deleted files and 16 MB); a file new to HEAD is read whole as text even with a NUL byte, and skipped past 8 MB. UTF-16 and UTF-8 byte-order marks are honored, and a tracked file stored as text in HEAD but NUL-laden on disk (BOM-less UTF-16 working-tree-encoding) is decoded as UTF-16. A file that is not plain UTF-8 (a UTF-16 byte-order mark, BOM-less UTF-16, or a NUL byte) is judged after every UTF-8 file by git's own per-file diff when git diffs it as text (working-tree-encoding, a `diff` attribute), otherwise by its decoded reading, and by the decoded reading alone once the budget is spent; other binary files, and Git LFS pointers on both sides, are skipped. The check returns before running git when no human-confirmed tripwire exists or no written file is in a tripwire's scope, reads HEAD through `git cat-file --batch` in batches of up to 8 MB of working files, smallest first (at most three git calls per batch, one of them the single `git diff --raw` deleted-list call per check, plus one `git hash-object` call per batch of new files when deletions exist and one `git rev-parse` per check for the root's path within the repository, one size probe per 50 files and the per-file confirms below), and is bounded by a 5 s budget on the git work (size caps bound the line work; the decision load is not counted), after which unjudged files fail open. Judging is two-step: a cheap screen over every line whose text occurs more often than in HEAD, and, only when the screen hits, a confirm with git's own per-file `git diff` measure (given at least 3 s); a non-UTF-8 file's `git diff` runs only within what is left of the budget. Where git cannot answer or cannot measure the file as text (an untracked file, a "Binary files differ" diff such as UTF-16 with a byte-order mark, a path removed from the index but still on disk), the screen's hit stands. Each hit is written to `.hunch/events.log` once per file and turn, and only on hosts the block reaches. Advisory and firm modes are unchanged. (#661)
- **Shell writes are checked against blocking invariants too.** A content-matched blocking constraint (forbidden dependencies, symbols or patterns, such as "never use lodash") was enforced only on Edit, Write and MultiEdit, so `cat >`, `sed -i` or PowerShell could add a forbidden import unchecked. The same shell-write check now judges these constraints on the lines each written file gained against HEAD, with the Veto's screen, confirm, bounds and Stop re-check. A file is read only when such a constraint covers it, and git runs only when its whole text breaks one. In strict mode Claude Code gets `decision: "block"` naming the invariant; in other modes, and on hosts without a post-tool block, the violation arrives as context. A file staged as a rename (`git mv`) and then edited is measured against its rename source, for the Veto as well, so a line the source already had is not blamed on the move. For invariants, a moved file is judged per rule: a rule that already covered the source judges only what the file gained, and a rule that covers only the new path judges the moved text in full. A file moved in from outside the Hunch root counts as new. When git cannot say in time whether a new file is a staged rename, the file is left unjudged rather than blamed in full. Per-file confirm diffs use literal pathspecs, so a glob-named path such as `[id].ts` no longer matches its siblings. (#681)

## 1.57.1 — 2026-11-19

- **`hunch check --staged` is fast again on large staged sets.** The staged path read every staged blob with its own `git cat-file` process, so a commit staging a few hundred files spent minutes in the pre-commit check. Staged blobs are now read in batches, as commit and base checks already were: 258 staged files take 4 git processes instead of one per file, and a measured staged check fell from 154 s to 10 s with identical output. A staged blob git cannot read is reported as `blob could not be read`, and a batch that fails falls back to reading each file on its own (#666).

## 1.57.0 — 2026-11-19

- **`hunch sync --range a..b` captures commits that landed without a hook.** Server-side merges, merge queues and the GitHub web UI land commits that never ran a local post-commit hook, so their decisions were never captured. `hunch sync --range <a..b> [--max n] [--synthesize] [--force]` captures every non-merge commit in the range, oldest first. Drafts are deterministic and local by default; `--synthesize` uses the configured subscription provider as plain sync does, and prints `⚠ heuristic draft instead: <reason>` under a commit whose draft fell back (#660). `--max` defaults to 20 (capped at 500) and keeps the newest commits, reporting how many older ones it left out. A commit that a decision in either memory home already names is skipped, even with `--force`, and an unowned commit whose patch-id matches a decision on an unrelated commit is skipped as a cherry-picked duplicate. A malformed or empty range exits 1 without creating `.hunch/`. Range mode only captures: it does not heal renames inside the range (run `hunch repair --apply` for that), and a decision stored with a commit abbreviated to fewer than 7 characters is not recognized as owning it. Plain `hunch sync [sha]` is unchanged (#656).
- **Rebased and garbage-collected commits stay repairable.** `hunch sync` now records the commit's `git patch-id --stable` in the decision's provenance evidence, with no schema change (shallow clones record none). When a merge queue or rebase rewrites the commit and the original object is gone, `hunch repair-provenance` can still match the new commit through that recorded patch-id; it never falls back to the file-overlap guess for a commit that is missing. The diff options behind the patch-id are pinned so machines compute the same id. Repairs stay human-gated with `--apply --expect` (#650).
- **Grounding docs keep their line endings.** On a `core.autocrlf=true` checkout (the Windows default), every hook refresh rewrote `AGENTS.md`, `CLAUDE.md` and the Copilot, Cursor and Windsurf rule files with mixed line endings, leaving them modified with an empty `git diff`, and `hunch grounding` reported them stale. The generated block now takes the file's own line ending, text outside the markers is kept byte for byte, an unchanged file is not rewritten, and the staleness check ignores line endings (#651).
- **Safer hook-launcher maintenance.** `hunch integrations repair-pins` is all-or-nothing: if a write fails, files already rewritten in that run are restored, so settings and the launcher never end up on different pins. A launcher reached through a symlink is never rewritten (#652). Hunch now owns `.claude/hunch-hook-launch.cjs` only when its marker opens the header comment on line 1 or 2, so a launcher you took over by deleting the header is no longer rewritten or removed by `init`, `repair-pins` or `uninstall`, even if it still quotes the marker; `hunch doctor` reports that state (#653).
- **Held records fold into the state commit.** When a capture lands between the hold-back decision and a state-contract commit, the held files and refreshed grounding docs are folded into that same commit instead of a follow-up commit, so HEAD never names a record it lacks. The fold runs only while the commit is unpublished and still HEAD; otherwise the follow-up commit runs as before, now with the docs (#654).
- **`hunch import-adr` reads MADR 2 header-bullet status.** ADRs that write their status as a header bullet (`- Status: accepted`), as MADR 2.x and many hand-written ADRs do, now import as accepted and can be approved with `hunch review --approve-import`, instead of staying proposed (#664, #665).
- **Traced test runs record the CLI flags and environment variables the suite exercises.** Under `HUNCH_TEST_TRACE`, CI traces all four test shards and reports the merged trace; it does not gate yet (#655).

## 1.56.0 — 2026-11-15

- **Claude Code hooks no longer start npx on every call.** Each agent hook used to run `npx -y @davesheffer/hunch@<pin> hook`, which costs 2–4 s per call even with the package cached. `hunch init` now writes a small marker-owned launcher, `.claude/hunch-hook-launch.cjs`, and the hook command is a `node -e` bootstrap that runs it. The launcher runs an installed CLI of exactly the pinned version in-process (about 0.5 s per hook call, measured on Windows) and otherwise falls back to the same pinned npx command, so a clone without the launcher is slower, never broken. Commit the launcher so other clones and worktrees get the fast path. `hunch doctor` reports a missing, markerless, legacy or stale launcher, `repair-pins` regenerates it, and `uninstall` removes only a marker-owned one. Upgrading: re-run `hunch init` to switch existing hooks over (#646).
- **The Stop hook does less git work.** The synchronous Stop-hook flush cut its git spawns (a 200-commit trailer scan among them) and stopped recomputing the full source snapshot for the card. The record write and its commit stay synchronous, as before. Measured on Windows: Stop hook about 19% faster, piped `git commit` with post-commit sync about 32% faster (#647).
- **State-contract writes keep held captures out of their commits.** A state write (`nuryel_write`, `nuryel_capture`, `nuryel_capture_batch`, `hunch serve`) committed with `git add -- .` and swept in public captures that the `auto_commit` policy had held on that branch. Holds are now recorded in a clone-local `.hunch-cache/held-captures.json`, and a state write leaves a held file out only when it is provably still the held, unreferenced capture; any doubt commits everything as 1.55.1 did (#642, #648).

## 1.55.1 — 2026-11-14

- **A misspelled `auto_commit` key no longer applies the default silently.** A top-level key in `.hunch/config.json` that misspells `auto_commit` (`autoCommit`, `auto-commit`, `AUTO_COMMIT`, `auto_commits`) used to read as absent, so the default policy applied and memory kept committing on feature branches. Hunch now treats it as an unreadable setting and holds every public auto-commit, and the notice names the key and points the per-machine `autoCommit` on/off switch at `.hunch/local.json`. Upgrading: if your committed `.hunch/config.json` carries a stray `autoCommit` key, public auto-commits stop until you rename it to `auto_commit` or move it to `.hunch/local.json`; `hunch doctor` names it. `hunch doctor` now shows the `auto_commit` policy when it is `false` or a branch list, and warns when the value is invalid; it stays silent at the default (#643).
- **`--reason` warnings name the real hold.** `hunch retire-constraint`, `edit`, `link`, `remove` and `restore` with `--reason` said the commit "was held on the default branch" whenever the auto-commit policy held it, even when the hold came from `"auto_commit": false`, a branch list or an invalid value. The warning now says the policy held the commit and leaves the reason to the `not auto-committed` note printed with it (#643).

## 1.55.0 — 2026-11-13

- **Opt-in spec-sync keeps specs, code and tests in step.** The new `hunch spec-sync on|off|add|check` is configured by `.hunch/spec-sync.json`, and nothing runs until a repository turns it on. `add <spec>` registers a spec, taking its prefix from the spec's clause ids and proposing `code` and `tests` globs from the paths it names. `check` reads clause markers such as `[ID-1.2]` (at line start; markers in code spans, fenced code and HTML comments are ignored) and compares each registered spec with the code and tests its globs match and with optional JUnit reports, against the diff from a base ref. It exits 0 when clean, 1 on findings and 2 on a usage or config error. A JUnit report counts only if it is newer than every matched file and every deletion of one. Deletions are dated from HEAD's reflog, and a deletion that cannot be dated makes the report stale instead of passing. A stale report blocks only under `--require-junit` (#635, #636). The spec-sync tests also run on the macOS and Windows CI legs (#639).
- **A team can choose which branches Hunch auto-commits public memory onto.** The new `auto_commit` key in the committed `.hunch/config.json` takes three forms: absent or `true` keeps today's behavior (commit on every branch except the default one), `false` never auto-commits, and `{ "branches": ["hunch/ledger"] }` auto-commits only on exactly those branches (an empty list holds everywhere). This stops fresh worktrees, clones and containers from adding `hunch: capture` and `hunch: task` commits to feature branches that then land in pull requests. A held record stays in `.hunch/` for you to commit, and the notice now names the real reason. If the config cannot be read or the value is malformed, Hunch does not commit. The per-machine `autoCommitDefaultBranch` in `.hunch/local.json` and `HUNCH_AUTO_COMMIT_DEFAULT_BRANCH=1` apply only when the key is absent or `true`. Private overlay commits and state-contract writes (`nuryel_write`, `hunch serve`) are not affected. A hand-typed `hunch sync --commit` is an explicit request and still commits on any branch; the post-commit hook's own `--commit` follows the policy. Hunch 1.54 and older ignore the key (#640).
- **`hunch repair-provenance` says what actually happened.** Re-running a reviewed `--apply --only <id> --expect <hash>` after the entry was already applied, dropped or pruned now says it is no longer in the repair queue, instead of reporting a stale review; it still exits 1 and changes nothing (#637). The repair commit's subject names a range only when `--range` was given and reads `(reviewed queue)` otherwise, and `hunch heal` points an unresolvable commit at the recovery through `git fetch origin refs/pull/<number>/head` and `hunch repair-provenance --range` (#638).

## 1.54.0 — 2026-11-13

- **Lean grounding, quiet empty hooks and the hook daemon are now on by default.** Each switch resolves from its environment variable (`HUNCH_LEAN_GROUNDING`, `HUNCH_QUIET_EMPTY`, `HUNCH_HOOK_DAEMON`; `1/true/on` or `0/false/off`), then from `hooks.lean_grounding`, `hooks.quiet_empty` and `hooks.daemon` in the committed `.hunch/config.json`, then defaults to on. `lean_grounding: "preserve"` keeps the 1.53 behavior. The lean default applies to new grounding blocks only: an existing full block keeps its form, because migrating it automatically conflicts in the merge driver and Hunch 1.52 shares the template stamp. Run `hunch switches lean_grounding on` and `hunch grounding --refresh` to migrate. The new `hunch switches [name] [on|off|default]` shows each switch with its source and sets or resets it; it rewrites only the `hooks` key and reports unrecognized values, misspelled keys and an unparseable config. `hunch footprint` now measures the grounding variant the repository actually keeps, and a config file changed within the last 2 seconds is re-read instead of served from cache (#632). In a paired agent benchmark on the bench VM (5 SWE-bench pairs x 2 reps), the defaults took hook time per session from 56 to 35 s and cost per session from $2.14 to $1.87; the first task resolved 8/10 against 10/10 and the follow-up 4/10 against 2/10, within this benchmark's run-to-run spread.
- **A quiet SessionStart still carries the operating loop.** With quiet empty hooks on and nothing retrieved, SessionStart drops the orientation text but keeps the scope, evidence, change, verify, attack and report loop and the execution obligations (#631).
- **Semantic search finds a globally installed transformers.js.** Following `hunch doctor`'s advice (`npm i -g @huggingface/transformers`) left semantic search off when Hunch ran through npx or from a project install, since it only resolved modules from its own location. It now falls back to npm's global `node_modules` (#630).


## 1.53.1 — 2026-11-12

- **The opt-in hook daemon (`HUNCH_HOOK_DAEMON=1`) is harder to break or confuse.** With the daemon off, behavior is unchanged. On macOS and Linux, a daemon that lost its socket path no longer deletes its successor's socket on exit: it binds a private name, renames it into place and removes the path only while it still owns it. On Windows, a replaced pipe secret no longer leaves two daemons fighting over the token file. Hooks that arrive while the daemon is busy run in-process at once instead of waiting out the handshake, and a marker left by a killed daemon can no longer hold hooks off. A connection without the token is dropped, and the opening message is capped at 1 KB and 500 ms. The frame reader now counts bytes, not UTF-16 units, in one linear pass. A relative `NODE_OPTIONS` preload such as `--require ./x` no longer keeps the daemon from starting. A hook lost after the daemon accepted it is still reported on stderr and never re-run, since running it twice could repeat its side effects (#628).

## 1.53.0 — 2026-11-11

- **Three opt-in switches cut hook and prompt overhead.** All are off by default; with them unset, behavior and output match 1.52. `HUNCH_HOOK_DAEMON=1` runs hooks in one warm process per user, repository and build, so a hook skips node's boot and the bundle load. Any problem reaching the daemon falls back to the in-process path, and a missing daemon is started in the background after the hook finishes. `HUNCH_QUIET_EMPTY=1` keeps hooks silent when retrieval finds nothing. `HUNCH_LEAN_GROUNDING=1` writes a compact Hunch section and compact MCP instructions; the block is stamped `lean`, so regeneration on a machine without the flag keeps it lean and `hunch grounding` still judges it fresh (#619). In a paired agent benchmark on the bench VM (5 SWE-bench pairs x 2 reps), all three together took hook time per session from 53 to 26 s and cost per session from $2.10 to $1.62, with the follow-up task resolved at the same rate (3/10).
- **The hook daemon no longer holds the repository open, and never drops a hook it did not run.** The daemon starts in and idles in its own endpoint directory, so on Windows an idle daemon no longer makes renaming or removing the repository fail with `EBUSY`. A request that misses its start signal is answered "not run", and the client runs the hook in-process instead of skipping it, a strict deny included. A request's `TEMP` now applies inside the daemon, and a relative `TMPDIR`, `LOCALAPPDATA` or `HUNCH_HOOK_DAEMON_LOG` no longer splits the client and daemon onto different endpoints (#625).
- **Deliberate saves in the background.** Each decision is queued and the next card shows at once, instead of the page waiting on every write. A status strip lists waiting, running, done and failed saves, Undo queues the inverse steps, and leaving the page with saves pending asks first (#617).
- **Faster private-overlay flushes.** The safety walk no longer resolves every entry's real path and is not repeated where the tree was just proven safe: on a 7.4k-entry overlay on Windows, the walk went from 1.5–2.2 s to 0.19–0.27 s and an end-to-end `remove` from 118–143 s to 54–67 s (#618). A flush now force-adds only the overlay records git reports as changed instead of the whole allowlist, and falls back to the full allowlist on any git error, stderr output or timeout (#620).
- **The VS Code extension's tests run in the root suite again.** The nested run inherited `NODE_TEST_CONTEXT`, skipped every file as recursive and exited 0, so the extension's 33 tests never ran in the release gate. The bridge now requires a non-zero pass count and no skip message (#623).

## 1.52.0 — 2026-11-09

- **`hunch ui` is a local web UI for your repository's memory.** It serves on loopback with a keyed link and opens the browser: browse and search records, edit, link, remove and restore them, add new memory, confirm memory as yours with Undo, and see the history of changes. The UI never edits `.hunch/` directly; every write goes through a CLI verb. The verbs it runs are new commands: `hunch new` (never overwrites an existing or unreadable record), `hunch edit`, `hunch link`, `hunch remove` and `hunch restore` (#597). The server loads only when `hunch ui` runs, so it stays out of the hook startup path (#609).
- **Deliberate proposes what deserves a person's judgment.** Review cards cover conflicts, stale links, duplicates and weak memory, ranked by how many components a change could reach, and open findings, unlinked memory and unconfirmed memory sit on the same page as tabs (the separate Needs you page is gone). It runs no assistant, and only a person's click changes memory. `hunch remove --superseded-by <dec_id>` closes a replacement the newer decision already claims, and `restore --clear-superseded-by` undoes it (#600, #612). Deliberate now reopens the card you left, cards no longer print raw provenance tokens (#613), and a clicked empty tab stays put instead of jumping to another (#615).
- **Grill and the decision board let an assistant challenge a record from checked evidence.** "Grill me on this" asks one question at a time, up to five, then suggests keep, fix wording, remove or replace. The decision board explains a decision with what it rejected, and a thought-through question shows exactly what would be sent before anything is spent. Both use only a subscription assistant with its tools off. Code is read from git blobs at HEAD, secret-looking files and credential lines are withheld and named on screen, and a reply is dropped if it cites evidence that was not sent. Only a person's click writes memory (#601, #603). Ask is folded into the board, and its button on a memory becomes Think this through (#607).
- **Elixir files are indexed with symbol-level dependency edges.** `.ex` and `.exs` files are parsed with tree-sitter-elixir, and real `calls` and `references` edges are built between symbols, so blast radius, dependents and constraint checks work on Elixir repos. The analysis is static, with no `mix xref` and no LLM, and an ambiguous reference produces no edge. Rare layouts can still mis-resolve or resolve nothing, such as an `alias` written between two clauses of one function, `__MODULE__.Sub.fun()` calls and `Mod.fun/1` arity globs (#614).
- **A decision re-recorded with `supersedes` set to its own id keeps its predecessor link.** The id comes from the title, so re-recording under the same title lands on the same id, and the stored link used to become the record's own id and drop the decision it really replaced. That now means no new predecessor. The nudge after an un-tokened write now says to re-record under the same title and pass `supersedes` only with a new title (#605).
- **Slightly faster hooks.** Co-change and sibling-fix reads share one `git rev-parse` per hook invocation, `rev-parse --show-prefix` is skipped at a repo toplevel, edit tools update just the edited files in the shell baseline, and the task-window `git log` is skipped when HEAD has not moved. In a paired agent benchmark on the bench VM (5 SWE-bench pairs x 3 reps), hook time per call went from 312 to 301 ms, with the median edit hook 16% faster before an edit and 21% faster after, identical hook output, and cost per session unchanged. A replay of one 7-event hook cycle (N=30) measured 2.2% less (#610).

## 1.51.0 — 2026-11-07

- **One memory home per repository.** Hunch now picks where memory lives from the repository's identity, not from the checkout you are in. Worktrees, second clones and local-path clones of one repository all write overlay-homed records to the same private overlay. A `repo_id` committed in `.hunch/config.json` gives clones with no network origin a stable identity. When the home can't be resolved, captures are refused with a message instead of falling back to a local `.hunch/`, and `hunch doctor` warns when the policy itself is not committed (#559).
- **Memory commits record the code they were captured against.** Every public `.hunch/` memory commit carries `Hunch-Code-Branch` and `Hunch-Code-Head` trailers, and `hunch log --json` reports them per move (#593). A revert of a Hunch commit now counts as a memory commit, so it is never named as the code head (#599).
- **`hunch log --for <commit|branch>` shows which memory led to which feature commit.** Memory captured before the next code commit on the branch's first-parent line belongs to that commit, which survives a rebase. Merges are expanded where they brought new commits to the line, and every case the attribution cannot cover is listed in `notes` (#594). The VS Code memory view can group by feature commit the same way (#595).
- **`hunch mcp` connects before its startup sync.** The server used to pull the overlay and rebuild the index before answering the handshake. With a large overlay that took 28–76 s on Windows, past the 30 s connect budget, and the session started with no Hunch tools. `initialize` now answers in 1.7–3.7 s. The pull and rebuild run 5 s after the client connects, or before the first tool call if that comes first, so no call answers from memory the sync would have refreshed (#596).
- **Faster hooks.** Stop no longer rebuilds the whole index for each finished task; it replaces that task's search row. A full rebuild still happens when another process changed `.hunch/` since the last one. `hunch hook` runs from a hook-only bundle without the rest of the CLI, and a delivery's served receipts are written in one transaction. On the benchmark VM, median hook time went from 2174 to 298 ms at Stop, 500 to 334 ms before an edit, 299 to 213 ms per prompt and 251 to 148 ms at session start, with identical hook output. In a paired agent benchmark, cost per session did not change (#602).
- **Two-capital acronyms count as task terms.** A prompt like "push to GitHub and open a PR" now matches a record about PRs. PR, CI and DB count on both the prompt and the record side; two-letter English words written in capitals (DO, NO) do not (#598).

## 1.50.0 — 2026-11-03

- **A rule correction can retire the rule it reverses.** `hunch_record_correction` takes `supersedes: [con_*]` (up to 16). Each target is marked retired with a `valid_to` in the same memory home, nothing is deleted, and the edit hook stops serving the reversed rule next to its replacement. The response also lists up to 8 other active rules on exactly the same scope, read only from the write's own home (#584).
- **The hook recalls a test failure Hunch has seen before.** When a Bash or PowerShell run fails and its output contains failing tests, the hook says which past bug matches, at failure time. The team store is opened only when failing tests are found (#589).
- **Review memory reads the whole PR conversation.** Automatic review memory now also reads PR conversation comments and review bodies, not only inline review comments. Discussions are fetched over GraphQL and analyzed per pull request; inline comments and their evidence hashes are unchanged (#587).
- **Go and Python calls through imports now resolve.** The indexer resolves Go package-qualified calls and Python module-attribute and aliased-import calls through import bindings, the way TypeScript already did. These calls produced no edges before, so dependents and blast radius were incomplete (#588).
- **`hunch eval --grounding` measures what the prompt hook delivers.** It replays each golden case through the same selection the prompt hook runs and reports precision and recall. The old selection test checked precision only and could not see a miss (#585).
- **Fewer git spawns per hook.** Commit identity is read only when a memory commit happens, the common-dir probe is skipped when no pointer can exist, and one `git status` covers all grounding docs. In a paired benchmark against 1.49.0, the prompt hook went from 490 to 438 ms, the pre-edit hook from 553 to 488 ms, and a no-op memory flush from about 210 to 130 ms (#591).
- **`task verify` fails fast instead of being backgrounded.** The default check budget is now 8 minutes, under the agent host's 10-minute shell cap; at 15 minutes a long check was backgrounded and waited on again. The hook and MCP hints take the number from the same constant (#582).
- **Upgrading an ineligible correction is refused before anything is written.** `hunch_policy_upgrade_correction` on a correction that is not active, is retired, or is not human-confirmed returned a non-error `legacy_only` after writing evidence. It now returns an error first (#582).
- **Evaluating all policies discloses stale shared memory.** `hunch_policy_evaluate` without a `policy_id` now runs the same throttled pull used for a miss, and says so when the refresh can't be confirmed, instead of returning a set that could silently miss a teammate's just-pushed policy (#583).
- **Fewer false sibling-fix lessons.** A name every variant directory implements in its same-named file (three or more) is treated as an interface override, not a copy, and a function written over another function's lines is no longer reported as a change to it (#590).

## 1.49.0 — 2026-11-02

- **`hunch derive-rules` turns rules written in markdown into constraints.** Mark a rule in any doc with `<!-- hunch:rule scope=<glob> [severity=…] [id=…] -->` and the sentence that follows becomes a constraint; the doc is the rule's source and the graph stays the authority. Markers in code blocks or example ranges are ignored, and an unclosed fence or bad attribute is reported, never guessed at. An edited or renamed rule is held until `--accept-changes`, a removed marker leaves its constraint reported as orphaned (never auto-retired), and an id collision is reported as a conflict. `--check` exits 1 whenever doc and graph disagree, for CI. `--propose <path>` drafts rules with your selected subscription CLI into a local review queue (`--proposals`, `--accept <id> --expect <hash>`, `--drop <id>`); drafts are capped at `warning` and must quote the doc verbatim (#570).
- **Faster hooks on large repos.** The compiled CLI is now bundled with esbuild and uses Node's compile cache, and context assembly skips loading edges when nothing needs them. On django, median hook time fell from 811 to 408 ms at session start, 1092 to 741 ms per prompt, 2099 to 1156 ms before an edit and 703 to 300 ms at stop, with identical hook output (#573).
- **Sibling-fix lessons no longer stall the pre-edit hook.** The hook serves lessons from a cache and, on a miss, starts a hidden background worker to compute them, instead of computing synchronously. On django a cold edit went from about 7 s to 1.6 s, and the next edit delivers the lesson every time (it never did before, because the hook ran out of time). `HUNCH_SIBLING_WARM=0` turns the worker off (#572).
- **The pre-edit hook delivers decisions the task already selected.** A lower-confidence decision that the prompt hook had picked for the task was withheld again at edit time, because a file-only target can't supply task context. It is now delivered; the 0.5 confidence floor still applies (#571).

## 1.48.1 — 2026-11-02

- **`task verify` hints parse in PowerShell and Git Bash.** On Windows the prompt hook printed the verify command as `& '<node.exe>' '<cli>' task verify …`, and a leading `&` is a parse error in Git Bash, the shell Claude Code's Bash tool runs. When the first `node` on `PATH` is the running Node, the hint is now `node '<cli>' task verify …`, which both shells read the same way; otherwise the previous form is kept. In a paired benchmark, Bash parse errors went from 6 to 0 and turns per session from 9.3 to 7.5 (#574).
- **Re-recording a human-confirmed decision is a no-op when only nested key order differs.** The substance check compared nested objects as raw JSON, so the same content with keys in another order counted as a change and the write was refused. It now compares canonical JSON (#575, fixes #460).
- **A missing or malformed `HUNCH_CLI_CONFIG` falls back to deterministic synthesis.** A bad `HUNCH_CLI_CONFIG`, `HUNCH_REVIEW_CLI_CONFIG` or `--cli-config` made synthesis fail with no adapter run. It now uses the deterministic local provider and `hunch doctor` prints why (#576, fixes #508).
- Fixed a macOS-only flake in the `task verify` output-hash test: the test's child process could exit before its own output was written (#577, fixes #514).

## 1.48.0 — 2026-10-29

- **Relicensed to the Functional Source License (FSL-1.1-ALv2).** You can use, modify and run Hunch for your own work, internal or commercial; you can't offer it to others in a commercial product or service that competes with Hunch. Each release converts to Apache-2.0 two years after it ships. Releases before this change keep the license they shipped with (Apache-2.0 from v0.15.2, MIT before that); `clients/python` stays Apache-2.0 and `vscode-extension` stays MIT. See `LICENSE` and `NOTICE` (#556).
- **Synthesized decisions no longer invent rejected alternatives.** A commit draft lists an alternative only when the commit or PR text names it or the diff replaces it with a different approach, and leaves the list empty otherwise. Where a commit body narrates earlier iterations (a squashed commit list or PR description), the draft follows the merged code. On 60 merged pull requests (30 open-source, 30 from private agent-authored repos), confirmed errors in commit drafts fell about 45%, with captured design points unchanged within judge noise (#567).
- **Commit drafts no longer fall back to the heuristic when the model echoes the output format.** About 1 in 5 `claude-cli` drafts came back as the JSON Schema from the prompt instead of an answer and were silently replaced by the heuristic draft. The prompt now lists the keys in plain words, an unusable answer gets one more try (timeouts and CLI failures do not), and any fallback that remains is reported: `backfill` and `sync` print the cause, `backfill` counts these commits apart from the ones it drafts with the heuristic on purpose, and the decision's `synth:` evidence records `fallback=<cause>` (#561, #564).
- **Third-party contributions rewritten clean-room.** Every line range attributed to a former contributor was replaced by an independent rewrite with the same behaviour and test coverage (#555).
- **Commit synthesis reads the merged PR's description.** Squash commits drop the why, so when a commit names its PR (`Title (#N)` or a GitHub merge commit), synthesis now gets that PR's description as a separate, bounded, labeled section. On the Critic-verified path (`--verify` / `--deep`) it also gets the PR's human review thread: bots are dropped, the thread is bounded, and the newest messages are kept. The text is fetched with your own `gh` CLI, never for local-only or private captures or on the deterministic fallback, and quietly skipped when `gh`, a GitHub `origin` or the network is missing. `HUNCH_PR_CONTEXT=0` turns it off. The decision's `synth:` evidence records `pr=#N` or `pr=#N+thread` (#563).
- **A superseded decision never outranks its live successor in retrieval.** Dead records (superseded, retired, rejected) now sink by a flat extra shift that old or non-human records could not absorb before, and a superseded decision's live successor is placed just above it, so the replaced rule no longer answers first. `HUNCH_DEAD_PRIOR_SHIFT` sets the extra shift (default 2; `0` restores the old behaviour). Search results tag a decision that is no longer accepted, for example `[decisions · superseded → dec_…]` (#566).
- **Dependency update for a security advisory.** `@hono/node-server` is now 2.1.5, which fixes GHSA-rmxm-3fg6-px4f (#565).

## 1.47.2 — 2026-10-25

- **Delegated agents are only told to call tools they have.** SubagentStart grounding names the `hunch_*` MCP tools only when the agent's role can use them; a role whose `tools` list leaves them out still gets the relevant components, decisions or constraints, without instructions it cannot follow (#551).
- **The prompt hook picks a task's memory from the human's words.** Host-injected blocks around a prompt (`<system-reminder>`, browser instructions, task notifications) no longer steer which records are selected for the task or make a prompt read as a bare follow-up (#551).
- Browser-extension instruction blocks (`<browser_instruction>`) no longer trigger the "this looks like a correction" nudge (#551).

## 1.47.1 — 2026-10-25

- **Edits in a linked git worktree are grounded.** When a session runs in the main checkout and edits a file in a linked worktree, the pre-edit and post-edit hooks and SubagentStart grounding now use that worktree's memory instead of dropping the edit as outside the repo. A worktree without `.hunch/` gets one "edit proceeds ungrounded" line, and a nested package `.hunch/` never displaces the checkout's own constraints (#549).
- **`hunch task verify` works across linked worktrees.** It finds a task opened in the main checkout (or the reverse), runs the check where you stand, and judges currentness against that worktree's source (#549).
- **No automatic memory commits on the default branch.** On `main`/`master` (or the branch `origin/HEAD` names), captures, the post-commit `hunch sync` and other automatic public memory commits are written to `.hunch/` but left uncommitted, with a one-line notice. Opt back in with `"autoCommitDefaultBranch": true` in `.hunch/local.json` or `HUNCH_AUTO_COMMIT_DEFAULT_BRANCH=1`; a typed `--commit`, feature branches and state-contract writes are unchanged (#549).
- Host-generated prompt blocks (`<task-notification>`, `<system-reminder>`, local command output) no longer trigger the correction nudge (#549).
- `hunch integrations check --probe` can probe a launcher that runs this same Hunch build, and the configured-MCP hint names the full probe command (#549).

## 1.47.0 — 2026-10-24

- **Clean-room rewrite.** The indexer, parser and language specs, the Helm and Kubernetes manifest extractors, CLI command wiring, MCP tool routing and root resolution, synthesis provider detection, the git hook, `.gitignore` and `CLAUDE.md` writers, grounding merge, escalations and human corrections, provenance repair, core helpers and the release tooling were rewritten from scratch. Behaviour is unchanged apart from the fixes below: the existing test suite and release matrix pass unchanged against the new code (#533–#545).
- **YAML grammar under an npm alias.** The YAML grammar now installs as `@tree-sitter-grammars/tree-sitter-yaml` under the name `tree-sitter-yaml`, like the other grammars, and native prebuild redirects are keyed on each package's own name, so the per-user grammar cache stays isolated for aliased packages too. A YAML grammar copy left in that cache by an earlier version is unused and harmless (#545).
- **Kubernetes and Helm extraction fails closed in two more cases.** A selector or labels line indented with non-ASCII whitespace now makes that map unknown instead of being silently dropped, and a Helm `define` whose quoted name is unterminated no longer produces a symbol (#533).
- Looking up a file's Helm chart root no longer recurses forever when it reaches the filesystem root (#538).
- Contributions now need a signed Contributor Assignment Agreement ([CLA.md](CLA.md)), checked on every pull request (#532).
- The Python grammar's lockfile entry is regenerated (#546).

## 1.46.0 — 2026-10-24

- **`hunch verify` runs only the tests a change needs.** It selects the tests that import a changed file or that the impact map (`hunch verify --refresh-map`) shows ran it, from the working tree, `--staged` or `--base <ref>`. Doubt always means more tests: a change it can't trace runs the full suite, and `--full`/`--ci` keep the whole suite for CI (#497).
- **Blast radius covers Helm, Kustomize and YAML.** `hunch_get_dependents`, `hunch_blast_radius`, `hunch impact` and `check --blast` now follow `references` edges, so a Helm helper lists the templates that include it. TS, Python and Go results are unchanged (#486).
- **More TS/TSX/JS dependency edges.** The indexer resolves namespace imports (`ns.fn()`, `<ns.Comp/>`), CommonJS `require` and literal dynamic `import()`. A call is linked only when exactly one symbol in the bound module matches (#504).
- **Timeouts kill the whole process tree.** A bounded child that times out now takes its own children with it, and `hunch push` has a 5-minute bound of its own (#489, #498).
- **`hunch migrate` never half-migrates a record.** A record that fails is kept on disk in its old shape, and the schema version is held back only while a rerun could still fix it (#509).
- **The opt-out gate checks the repository a command writes to**: `--root`, `serve --config`, partitions, the private/shared overlay, and `hunch init` from a linked worktree whose main checkout opted out. A bad DNA ref now reports `Git revision "<ref>" does not name a commit` (#488, #493).
- **Behaviour change: optimistic writes check the right version.** `nuryel_write` and the `hunch_record_*` tools refuse a non-null `expected_version` when no record exists yet (`0` asserts the id was never written), and on a supersede it is always checked against the record being superseded (#510).
- **Behaviour change: `serve init --grant` needs the partition to be served.** Granting a partition the config doesn't serve is refused before anything is written (#511).
- **Team memory:** `hunch_findings`, `hunch_policy_upgrade_correction`, `hunch_review_imported_adr` and `hunch_why` confirm a miss against a fresh pull before answering "not found" (#487, #493).
- **Devin Desktop and Cursor hooks.** Hunch writes `.devin/hooks.json`, the file Devin reads first, alongside `.windsurf/hooks.json`, and Cursor shell results reach the probe gate (#494, #496).
- **A faster pre-edit hook.** Commit reachability is checked in two batched git calls instead of two per capture commit, which brings it from 84 to 6 git processes at 40 capture commits (#485).
- **Better prompt memory selection.** Words from a pasted stack trace no longer pick records, and a common brand compound such as PowerShell counts once instead of once per part (#490).
- `hunch serve` no longer takes a write lock held by a live owner whose record has no nonce, and answers every 405 with an `Allow` header (#491, #503).
- Merge drivers set up from a source checkout run that checkout's own `tsx` instead of `npx tsx` (#492).
- `HUNCH_SIG_MIN_LINES` falls back to 12 when it isn't positive, and the VS Code extension opens `cmp_` component records (#507, #506).
- Dependency updates for security advisories in `zod` (now `^4.6.6`), `body-parser`, `fast-uri` and `ip-address` (#502).
- Test and CI: a test foundation with gates that fail CI when a new CLI command, MCP tool, hook cell or integration edge has no test, coverage gates, longer CI job limits, and argv checks in `tooling/verify-state-upgrade` (#500, #515, #522, #505).

## 1.45.2 — 2026-10-22

- **Faster pre-edit hook.** The hook no longer repeats the same git reachability checks for every capture commit; verdicts are remembered per process, cutting most of its time on large memories.
- **`hunch_why` and `hunch why` accept a record id** (`dec_`, `con_`, `bug_`, `fnd_`, `cmp_`), which every brief line already told agents to call.
- **Better memory selection for question-style prompts.** Whole identifiers such as `ShowInForms` or `dbo.GetOrders` count as terms, and rare terms outweigh common ones.
- **The opt-out gate checks the repository a command acts on** via `--root`, not the current directory.
- **A store lock left by a crashed process is taken over** when its process id was reused by a newer process on macOS and Windows.
- **Team memory:** policy tools no longer answer "not found" for a policy a teammate just pushed; they confirm against a fresh pull, or say they cannot confirm.
- **Windsurf hooks fire again.** Hunch reads the event and data from the fields Windsurf actually sends (`agent_action_name`, `tool_info`), and a before-edit probe no longer blocks edits on assistants that cannot report a command's outcome (Windsurf, Antigravity) (#484).

## 1.45.1 — 2026-10-22

- **`hunch init` from a source checkout keeps the published Windsurf pin.** Running init with a local `tsx` or `dist` launcher rewrote a tracked `.windsurf/hooks.json` so its four hook commands pointed at a path on one machine. When every Hunch entry in that file already holds the published `npx -y --package=…` pin, in the current spelling or the older fully quoted one, init now leaves the file untouched if all four events have it (it is still listed among the files it set up), and fills any missing event with the published pin, never the local path. Files with machine-local entries, or with no Hunch entries, are written as before (#466).
- **`hunch uninstall` in a linked worktree keeps the shared git hooks and merge drivers.** The git hooks and the `merge.hunch*` drivers are shared by every worktree and branch of a clone, while the `.hunch-removed` marker lands only where uninstall ran. In a linked worktree, uninstall now keeps them and names the main checkout to run it from. From the main checkout it warns which linked worktrees lose them too. In a bare clone with worktrees, where no main checkout exists, uninstall removes the shared hooks and drivers from the worktree it runs in and warns about the others. Off the default branch it reminds you that the marker is on this branch only (#459).

## 1.45.0 — 2026-10-22

- **Short `hunch init` output.** Init now prints a summary of what it set up and one next step, instead of about 60 lines. `hunch init --details` prints every step and the integration matrix as before. Warnings always print (#465).
- **Init configures only the assistants you have.** Init used to write settings for all six assistants into every repository. It now configures the ones it finds: a config already in the repository, a settings folder in your home directory, or the command on `PATH`. AGENTS.md and Claude Code are always written. If none is found, every assistant is configured as before, and `--all-assistants` forces that (#465).
- **Warning when `.gitignore` hides memory.** If the repository's ignore rules exclude `.hunch/`, captured records were never committed, shared or kept on a fresh clone, and init gave no sign. `hunch init` and `hunch doctor` now name the rule and the fix. Hunch's own private-only block, a later re-include and an overlay setup are not reported (#465).
- **Smaller MCP tool list.** `tools/list` no longer carries bytes that tell the host nothing: the draft-07 `$schema` marker, the default `execution` field and the safe-integer bounds on every integer. The default tool list drops from about 9.5k to 8.7k tokens. `hunch serve`'s MCP endpoint gets the same pass, and the server still validates every call against the full schema (#467).
- **Escalations are asked when the task touches them.** Session start no longer asks about every pending escalation. The prompt hook asks only the ones the prompt touches (by id, topic, a related path or the task's selected memory), once per session. Antigravity, whose hooks carry no prompt text, keeps the session-start ask. Every entry is still listed by `hunch escalations`, `hunch_escalations` and `hunch_now` (#469).
- **Agents record what the human decides.** Agent-facing text (hook reminders, MCP instructions, the `/fix` command and the generated grounding docs) no longer tells agents to record a decision after every non-trivial choice. Agents record what a person decides or corrects, and routine choices still come from commit synthesis (#469).
- Internal planning docs, research, benchmarks and curated memory records moved out of the public repository. The npm package no longer includes `tooling/competitive-watch.mjs` (#463).
- Dependency update for security advisories in `@modelcontextprotocol/sdk` (now `^1.32.1`) and `hono` (#464).
- Release gate fixes after the repository history rewrite: commit pins in the MD-1a benchmark and the v1.8.3 compatibility baseline now point to their rewritten commits, and the baseline package identity is pinned to the bytes the rewritten tag rebuilds (#468).

## 1.44.0 — 2026-10-11

- **`hunch uninstall`.** Removes everything Hunch installed in a repository: instruction blocks, MCP entries, agent and git hooks, the merge driver, slash commands and the CI workflow. It keeps `.hunch/` (your engineering memory) unless you pass `--purge`, and `--dry-run` shows the plan without writing. It writes `.hunch-removed`, and while that file exists no Hunch command sets Hunch up here again; commit it so every clone stays opted out. If any file it would edit can't be parsed, nothing is changed. Global Windsurf and Antigravity MCP entries are reported and left alone. Whitespace that `hunch init` normalized in JSON and docs is not restored byte for byte (#449).
- **Record provenance hardening.** Agent writes over MCP can no longer change a record a human confirmed. `hunch_record_correction` doesn't replace a human-confirmed constraint; `hunch_record_decision` refuses to change or supersede a human-confirmed decision unless the human confirms it in the client (re-recording the same decision changes nothing); approving an imported ADR needs the human's confirmation.
- **A PR can't disarm its own veto.** `hunch check --base <ref> --strict` (Hunch Guard CI), `--commit`, `hunch veto` and the MCP merge verdict judged whether a decision was stale at HEAD, so the PR's own commit turned a human-confirmed veto into a warning. Freshness is now judged where the change starts: the merge base, the parent commit, or HEAD for staged and working changes (#426).
- **First-time shared setup.** After `hunch shared --repo <url>` against a new, empty memory repository, the strict pre-commit hook refused the `.hunch/team.json` commit the command asked for. An empty remote with no local memory is now accepted, and the guard says it ran with no team rules (#427).
- **`hunch serve` recovers a lock held by a recycled process id.** On Windows and macOS, a write lock whose owner died and whose pid was reused by a newer process blocked writes forever. When the lock already looks stale, Hunch now checks when the process holding that pid started, and takes the lock over if that process started after the lock was taken. Linux was not affected (#287).
- **Ledger merges converge.** Merging two clones' state ledgers in opposite directions could order same-time events differently, so re-merging kept renumbering. The merge now gives the same result either way round, and orders events by the instant they name rather than by timestamp text (#361).
- **Runbook drafts leave out Hunch's own work.** `hunch runbook` no longer lists Hunch's capture commits (`hunch: …`) or its store and generated files as steps of the procedure. A grounding doc such as `CLAUDE.md` is kept when a person edited it (#425).
- **Topic markers inside code stay hidden, markers outside stay live.** The scanner that finds `<!-- hunch:topic … -->` markers in markdown now reads code the way a renderer does: indented code, fences inside quotes and list items, raw HTML blocks, lazy continuation lines, a BOM, a tab after `>` and setext headings. A code fence that never closes, and so hides the markers below it, is reported as the new advisory drift kind `doc-fence-unclosed`, with a fix in `hunch heal` (#381).
- **Kubernetes ids stay put.** Two resources with the same kind and name in one file (in different namespaces) got ids from their position, so reordering the file renamed them; they now get `kind/name@namespace` ids, and every other resource keeps its id. A document's hash no longer changes when it moves to or from the top of the file. A kustomization's `namespace:` is applied before references are resolved (#382, #451).
- **`hunch repair-provenance` proposes fewer wrong commits.** Scanning an old range (`--range C^..C`) flagged every decision citing a newer commit; a commit is now treated as orphaned only when HEAD doesn't reach it either. A candidate with the same `git patch-id` as the orphaned commit wins over a match by changed files, and the dry run labels each proposal as an identical change or a file match only. Note: while the merged feature branch is still checked out, HEAD reaches its commits, so detection waits until you switch away (#450).
- On Windows, the command Hunch tells you to run for an unregistered memory pointer now shows the path as `C:/…` instead of JSON-quoted with doubled backslashes (#454).
- Dependency refresh for advisories in `@modelcontextprotocol/sdk` (now `^1.31.0`), `proxy-addr` and `smol-toml` (#452).
- Test-suite fixes: retried temp-dir teardown everywhere (#384), a date-dependent constitution test (#453) and two tests that assumed a non-Windows checkout (#455).

## 1.43.0 — 2026-09-30

- **Task-scored memory on each prompt.** The prompt hook now picks the records it delivers by what the prompt actually names: repo paths it mentions (markdown links, backticks, quoted paths, with line ranges stripped) and its rarer terms, ranked by named paths covered, then shared terms, priority and id. It replaces the broad landscape delivery. On the Gate A v4 prompts this raised precision from 8% to 22% and recall from 12% to 34% while delivering 10% fewer characters. Set `HUNCH_TASK_SELECTION=0` to restore the previous delivery (#446).
- **Leaner SessionStart.** Session start no longer lists recent decisions and roadmap entries (measured at 7% precision); escalations and the decision count stay (#443).
- **Scoped verify hint.** The prompt hook and `hunch_task` start now ask the agent to verify with the tests covering the change and leave the full suite to CI (#443).
- **Accurate shell-write attribution.** A Bash or PowerShell call refreshes the shell-write baseline before it runs, so it is no longer blamed for a file written earlier by a parallel tool call or another process. Claude Code and Codex pre-tool matchers now include the shell tools (#443).
- **Memory commits reach protected `main` unattended.** A memory-only PR runs a reduced CI gate, and `tooling/ship-memory.mjs` pushes a hook's local memory commits to a `memory/host-*` branch for auto-merge, merging a diverged `origin/main` with the local merge drivers first (#437, #439).
- Dependency refresh for fast-uri and ip-address advisories (#445).

## 1.42.0 — 2026-09-26

- **Smaller MCP footprint.** Host-visible `hunch_context` on a file target shrinks from 8773 to 7035 chars: structured results carry drill-down IDs only, and recent tasks and project DNA are now opt-in (`include: ["recent_tasks","project_dna"]` over MCP, `hunch context --include recent-tasks,project-dna` on the CLI). `hunch_now` defaults to 5 recent decisions and 2 roadmap entries with a "+N more" tail (`roadmap_limit` is new). `hunch_task` finish results drop from 2200 to 568 chars and start from 1230 to 1146. Tool schemas are shorter with no parameter or behavior change. `hunch footprint` gains the `mcp.hunch_task.start`/`finish` surfaces (#368, #370, #371).
- **Shared stores require trust.** Hunch no longer clones or connects a team store advertised in `.hunch/team.json` until you confirm it once with `hunch shared --trust`; a failed `--trust` rolls back the pointers it wrote. The overlay is chosen from the pointer that setup registers in the Git common directory, so a per-worktree `local.json` naming another store is ignored with a warning, and symlinked `.hunch/` entries are not followed. **Action:** if you set up a private or shared overlay before this release, re-run `hunch private` (or `hunch shared --trust` / `hunch worktree`) once per repository (#432).
- **Sibling-fix lessons.** Before an agent edits a function, Hunch pairs it with same-shaped functions and reports a fix commit that changed a sibling copy but never the target, with the sibling's current body. Advisory only; delivered by the pre-edit hook and `hunch_context` (#310, #433).
- **Grounding for shell edits.** A file written by a shell command (`sed -i`, heredocs, `Set-Content`, …) now gets the same grounding as one edited with the host's edit tools (#433).
- **Faster cold start on macOS.** Native tree-sitter bindings are cached content-addressed per user instead of copied per process, avoiding ~2s of dylib assessment per addon (#433).

## 1.41.6 — 2026-09-23

- Five line-oriented scanners now use shared EOL helpers for CRLF-aware parsing. Kubernetes manifest extraction also handles lone CR while keeping offsets in the original source; managed `.gitignore` blocks preserve their existing line endings. A regression check guards against another scanner-specific CRLF workaround (#333).

## 1.41.5 — 2026-09-23

- Test runs disable automatic Git maintenance across temporary repository fixtures, including Git calls that sanitize runtime configuration. This reduces a possible teardown race while the broader fixture cleanup tracked in #384 remains open.

## 1.41.4 — 2026-09-23

- The EXP-01 test uses its declared Codex fixture even inside a Claude session, and the merge-range Git fixture disables background maintenance during teardown.

## 1.41.3 — 2026-09-23

- Provider setup now refuses to rewrite a JSONC config containing comments instead of silently erasing those comments. The file is left untouched with a manual-edit instruction; configs without comments, including those with trailing commas, still merge normally (#314).

## 1.41.2 — 2026-09-23

- Merging two clones' state ledgers no longer restores events both clones compacted away. The merge base still contributes history retained by either side, and the merged stream keeps its cursor resync rule (#360).

## 1.41.1 — 2026-09-22

- Valid TSX with bare or repeated ampersands in JSX text now indexes normally instead of reporting a project-blocking parse failure. Recovery preserves the original source text and import paths while genuine syntax errors still fail validation (#367, #401).
- The managed `.gitignore` block now keeps Hunch's local cache, event ledger, and pending or dropped commit-repair queues out of Git (#401).

## 1.41.0 — 2026-09-22

- Shared-memory operations reuse the most recent successful Git branch-name syntax check and avoid proving the identical nested publication boundary twice during one store open. This reduces Git process startup while keeping route validation fresh; Windows integration deadline verification is tracked in #398.
- `hunch retire-constraint <id> --reason <text>` closes an active constraint's validity window while retaining its history and storage home. Public grounding drops the retired invariant; missing and already-retired IDs are refused (#387).
- Task cards retain unresolved failed, cancelled, and timed-out checks when a different command passes. Only a successful rerun of the same command clears that failure. Long report hashes wrap on narrow screens (#394, #395).
- Timed-out or cancelled verification commands do not report Windows' forced-termination status as the command's own exit code (#397). Helper-process fixtures stop their helpers before deleting the working directory.
- Automatic pre-edit context no longer feeds its previous delivery for the same file back into task ranking, preventing an unchanged file from receiving repeated full context blocks (#375).
- Linked-worktree `init` preserves an installed shared hook's auto-commit default and reports when its explicit `--commit` still overrides a local opt-out (#357).
- Hunch's own local post-commit and post-merge grounding hooks use the main checkout's source build when available. Shared hook privacy, commit, and deterministic-provider options remain preserved; hook-manager snippets keep portable launchers (#386).
- MCP capture tools refuse writes when their file evidence is absent from the selected checkout and its history but present in a sibling worktree, identifying candidate `cwd` values. Deleted-file history accepts equivalent relative paths such as `./gone.ts`. This is a partial misroute backstop; files present in both checkouts do not identify the intended destination (#388).
- Test fixtures isolate inherited assistant identities, canonicalize workspace temporary paths, and share bounded directory cleanup for transient Windows handle lag. Persistent cleanup failures still fail the test (#377, #378, #384).

## 1.40.1 — 2026-09-22

- Indexing preserves the previous graph and exits with an error when every eligible file of any language fails to parse. Doctor reports the same condition; partial per-file failures and valid empty graphs retain their existing behavior (#391, fixes #380).
- State subscriptions request a resync when `after_seq` exceeds the current ledger head, including after a restore to an older ledger (#392, fixes #362).

- The contribution card (`hunch_task` finish, `hunch task finish`, `hunch report`, the Stop hook) no longer cuts lesson titles, the task title, the applied action or the check label mid-word with an ellipsis: an agent asked to copy the card verbatim read the "…" as a truncated tool result and refused to reproduce it. Every field is shown whole (each is schema-bounded), and the Recalled line names every delivered lesson up to eight instead of one title plus a count; beyond eight the rest are counted, never silently dropped. The one-line "Hunch recalled:" notice on a lesson's first delivery shows the whole title too. Measured 2026-09-21 on this repository's own graph: 220 of 330 decision titles were longer than the old 65-character Recalled clip and 327 longer than the 34-character Conformed/Violated clip.

## 1.40.0 — 2026-09-20

- The managed "Hunch" grounding block written into `CLAUDE.md`, `AGENTS.md`, `.github/copilot-instructions.md`, `.cursor/rules/hunch.mdc` and `.windsurf/rules/hunch.md` changes: the prompt hook now prints the `hunch task verify` launcher inline, so the block no longer asks the agent to call `hunch_task(action: "start")` just to obtain it, and `hunch_task(action: "finish")` is now asked for only when the task actually used Hunch — otherwise the host's stop hook closes the task and renders the evidence. On a host whose config wires a prompt hook but no stop event (Windsurf), finish stays mandatory, since nothing else would close the task. Measured 2026-09-19 in this repository's own sessions: the two round trips cost about 87 main-session model calls per day, nearly all returning an empty report. Existing docs are rewritten by `hunch grounding --refresh` (also run by the post-merge hook); until then the old block keeps working (#374).
- The pre-edit hook stops re-sending a full grounding block that nothing changed: deduplication now hashes the identity of the records behind the block rather than its rendered text, so delivery receipts, ranking warmth, slot labels and relative ages ("today" → "delivered today") no longer invalidate it, while a record entering, leaving or changing content still does. Measured 2026-09-19 in this repository's own sessions: 63 of 169 full pre-edit injections in subagents (about 3.8k characters each) were repeats for the same agent and file. Nothing is removed from what the agent sees, and an unexpected input still falls back to the old behaviour — a full block, never a wrong delta (#373).
- The native tree-sitter addons load on first parse instead of at import, so a CLI process that never parses no longer copies and `dlopen`s six native addons at startup. Measured over 5 interleaved runs (min/median): `hunch --version` 1.53/1.92s → 0.24/0.25s, `hunch now` 1.89/1.97s → 0.51/0.52s, `hunch doctor` 2.70/3.20s → 1.47/1.52s, and the Claude Code PreToolUse hook 2.16/2.60s → 0.79/0.89s. A parser that cannot load now fails loudly instead of quietly: `hunch index` and `hunch init` abort rather than marking every file unparseable and replacing the graph with empty symbols, edges and components while exiting 0; `hunch worktree` keeps the worktree and reports the skipped index; and `hunch doctor` gains a `parser:` check that says so (#366).
- Kubernetes manifest references resolve within a namespace: two same-named ConfigMaps in different namespaces no longer make every reference ambiguous, and a lone same-named resource in another namespace is no longer linked as if it were local. A missing, templated or unparseable namespace is unknown and matches anything; only two different literal namespaces block an edge. A `backendRefs[].namespace` sibling on an HTTPRoute overrides the document's namespace, and a document whose several `metadata.namespace` entries disagree (a Helm if/else) reads as unknown (closes #297).
- `hunch_why`, `hunch_structure`, `hunch_get_dependents`, `hunch_check_constraints`, `hunch_blast_radius`, the pre-edit hook, findings and task delivery share one definition of a known path, so a target can no longer pick up another file's records: a root `index.ts` no longer returns `a/index.ts`'s symbols, an absolute target resolves instead of matching nothing, and a real working-tree file with no symbols and no covering component is no longer matched by basename to a same-named indexed file. `hunch_structure` on a real file with no symbols says so instead of calling it "not a known file", and an in-repo symlink pointing outside the repository cannot report an outside file as a repo file (closes #334, #335).
- A `hunch init` run from inside a linked worktree keeps the repository's shared git hooks instead of re-pointing every checkout at a launcher that disappears with `git worktree remove`. A healthy shared block is kept as-is, a missing or stale one is rebuilt from a healthy sibling's launcher, and a kept block never loses its own option flags — so a strict guard is not silently downgraded to advisory. A re-run writes the union of what the block already carries and what the run asks for, so a requested `--private` lands instead of being reported as kept and never written, and a block with no closing marker is reported rather than passed off as unchanged (#356).
- A `<!-- hunch:topic … -->` marker shown as an example inside a code fence that is indented under a list item (`1. step`) is left alone: `hunch drift` and the pre-edit hook no longer read it as a live pinned anchor and report false `doc-anchor-stale` or `doc-anchor-dangling` drift. An unclosed fence now ends with its list item instead of swallowing every real anchor to the end of the file, and a line made of many list markers no longer takes seconds to scan (closes #331).
- Merging two clones' state ledgers no longer hides events from a subscriber: when the merge renumbers an event either side had already published, the floor is raised past both heads so every pre-merge cursor resyncs instead of sitting above an event that now carries a lower sequence number. A merge that renumbers nothing keeps its sequence numbers and its floor (closes #285).

## 1.39.3 — 2026-09-19

- `hunch supersede <old> --by <new>` resolves both decisions in whichever memory home holds them, so it no longer fails with "not found" in shared mode and can close an overlay decision in private mode (#294).
- `hunch_why`, `hunch_check_constraints`, `hunch_get_dependents`, `hunch_blast_radius` and the pre-edit hook no longer match the wrong file: an absolute path is resolved to its repo-relative form, a bare filename no longer matches a file that merely ends with it (`db.ts` vs `mongodb.ts`), and a nested same-named file (`index.ts`) no longer inherits records scoped to another file of that name (#296, #299, #300).
- A `<!-- hunch:topic … -->` marker shown as an example inside a code fence is left alone: on a CRLF checkout `hunch drift` and the pre-edit hook no longer report it as a stale or dangling anchor (#298), and wiki adoption no longer rewrites it or injects a callout into the fence (#332).
- Reindexing (`hunch index`, post-commit sync) replaces only the edges the scan can re-derive; `supersedes` edges and human-reviewed Landscape relationships are carried forward instead of deleted (#288).
- Merging two branches that each moved the same decision's lifecycle (a supersede on one side, a review or accept on the other) keeps both moves instead of silently dropping one (#290).
- A stray copy of a record file (a mergetool `_BASE_` leftover, an `.orig` backup, a cloud-sync `(1)` duplicate) no longer breaks the index rebuild: it is skipped with a warning when the canonical file exists, and kept with a warning when it is the record's only copy (#291).
- `hunch private migrate` refuses when the private overlay, not only the public store, holds a record it cannot load, instead of deleting it and pushing the loss (#289).
- `hunch serve compact` takes the partition's write lock and compacts the resolved state home, so it can no longer overwrite a concurrent writer's event or compact an empty ledger in shared mode (#286).
- Stale-lock takeover is serialized on both the partition write lock and the index file lock, so two contenders can no longer both judge a lock stale and remove each other's fresh lock; on the same host a recycled pid no longer vouches for a dead owner — ownership is decided by process identity (a boot, namespace and start-time token on Linux), not by comparing clocks. On macOS and Windows a different live process that recycled the owner's pid still blocks (known gap) (#287, #293).
- A lock release racing a waiter's read of the owner file no longer makes the waiter throw "unsafe or unreadable store artifact"; a vanished owner file reads as "no owner", and every other refusal (hardlink, oversize, symlink) is unchanged.
- A commit-lock handoff no longer waits out the full handoff timeout (up to 120s) when the lock is briefly owner-less during a normal acquire/release; a stranded owner-less lock is still reclaimed promptly, and a store directory that cannot be created is detected in about 60ms (#295).
- `hunch task verify` settles on the command's own exit: a command that succeeded but left a background helper holding its output pipes is no longer recorded as `timed_out` (#304), and a finished older check can no longer hide a still-running one and let the task report complete early (#302).
- Reads of the task ledger (`served.db`) no longer take the writer lock, so parallel hooks, the MCP server and `hunch task verify` stop colliding with "database is locked"; a verification result waits for a competing writer and retries instead of being lost (#303).
- A subagent's tool calls (deliveries, strict denials) report to the parent prompt's task instead of failing with "task not found" (#306).
- The PostToolUse hook skips edits to files outside the repository, matching PreToolUse (#305).
- `hunch init`'s Claude Code hook installer removes only Hunch's own commands: a user command sharing a `settings.json` hook entry with a Hunch command is kept, and an unrelated tool with a similar file layout is no longer taken for a Hunch hook (#310).
- `hunch doctor` reports a managed git hook as stale, not installed, when its command was rewritten to something foreign or points at a launcher that no longer exists, and shows where each hook points (#315).
- `hunch workspaces forget <machine>` refuses, with the manual `git rm` recipe, when the record lives in the public git-tracked store, instead of stranding an untracked deletion that broke later auto-commits; overlay records are forgotten as before (#292).
- A background workspace snapshot defers while a rebase, merge, cherry-pick, revert or bisect is in progress or HEAD is detached, instead of committing onto the checked-out branch and aborting the git operation with "untracked working tree files would be overwritten" (#313).
- Kubernetes manifest scanner: a script inlined as a `- |` list item under `args:` or `command:` is no longer scanned as manifest fields (a heredoc that mentions a Secret no longer yields a phantom reference), a value-less selector or label key no longer widens a selector match, and a tagged or anchored document separator (`--- !!map`) splits the document (part of #297; namespace-aware matching stays open).

## 1.39.2 — 2026-09-17

- State writes stay inside their partition. In a store shared by several partitions, a statement in one partition no longer blocks or supersedes another partition's current statement; a supersede target or record id that belongs to another partition is refused; decisions, constraints, bugs and findings are accepted only for the repository partition; and derived reads no longer name unrelated partitions in `denied_scopes` (#324).
- Capture tokens no longer grant human authority on their own. A decision recorded through MCP becomes human-confirmed only when the human accepts the client's confirmation prompt (where the client supports it) or runs `hunch review --confirm <id>`. A correction recorded through MCP stays agent testimony, capped below blocking, until a human runs `hunch review --confirm <id> --severity blocking`. Unconfirmed proposed decisions stay on the `hunch now` roadmap, marked with their confirm command (#325).
- `hunch serve` keeps lock paths, process ids, host names and internal error messages out of 5xx responses (they go to the server log), and an unauthenticated `/nuryel/v1/health` returns liveness and version only; served partition names need a credential (#326).
- Codex: a plain-text tool response with no exit status is recorded as unknown instead of success, so a failing command can no longer satisfy a required check (#326).
- Windows: arguments passed to `.cmd` and `.bat` launchers keep `%`, quotes and backslashes literal, and an argument containing a line break is refused (#326).
## 1.39.1 — 2026-09-17

- `hunch check`, the CI Constraint Guard, merge verdicts, veto and impact evaluate the complete diff instead of the first 60 KB, and fail closed when a diff cannot be read: an in-scope blocking content rule is reported as not evaluated and counts toward `--strict`. Files with non-ASCII or quoted names are content-checked, and sources under `build/`, `vendor/` or `out/` folders are no longer skipped. Only synthesis prompts keep the 60 KB cap.
- Codex `apply_patch` edits are evaluated per file, including `Move to` destinations; a patch that only removes a forbidden pattern is no longer denied, and every touched file is tracked for verification.
- Git hooks are no longer appended where they cannot run (husky, the pre-commit framework, a hook ending in `exec`/`exit`) or written with a machine path into a committed hooks directory. Hunch prints a snippet for the manager's own config instead, and `hunch doctor` reports an existing unreachable block (#311).
- Managed `.gitignore` blocks are upgraded in place on `hunch update`, `init`, `private` and `shared`: entries added in later releases (`.hunch/local.json`, `.hunch-cache/`, `events.log`, repair queues, and memory directories such as `tasks/`, `resources/`, `workspaces/`) are applied, and in private mode newly ignored memory directories are untracked (files stay on disk) (#312).
- State writes keep a record and its change event together: events are validated before anything is written (an over-long subject is left off the event), a retry repairs a missing event, and an identical retry replays before identity, visibility and link checks, so it can no longer be refused or create a duplicate commitment (#282, #283, #284).
- `hunch workspaces prune` is safe on the cases it got wrong: a relanded branch is no longer reported merged, untracked files count as local work even with `status.showUntrackedFiles=no`, ignored files are listed before deletion, a squash- or rebase-merged branch that `git branch -d` would refuse is skipped whole instead of losing only its worktree, a branch with no commits of its own is kept, and printed commands are shell-quoted (#307, #308, #309). A fast-forward-merged branch now shows "no commits" and is kept.
## 1.39.0 — 2026-09-17

- Writers of derived state get `readOrCompute` in `@davesheffer/hunch/state` and `read_or_compute` in the Python client: a current statement whose dependencies are unchanged is reused without computing; otherwise the content is computed once and written with a request-scoped idempotency key (content hash included, so new wording never collides with an old key), superseding its predecessor and keeping its audience. No retries; both clients hash byte for byte with the server.
- `hunch serve` speaks MCP over streamable HTTP at `POST /nuryel/v1/mcp`: the `nuryel_*` tools behind the same bearer/DPoP credential, grants, write lock and refusals as the REST routes, so an agent gateway or remote orchestrator adds the state layer as an MCP tool target without a stdio process. Stateless JSON responses; a refusal is a tool error carrying the REST problem body. REST and MCP share one dispatcher (`src/serve/app.ts`), so the two transports cannot diverge.
- ROADMAP: "Agent-gateway readiness" — two phases (reachable from a managed runtime; acceptable to a regulated organization), each item with named acceptance evidence.
- `hunch branches` answers "what can I delete?" deterministically: every local branch with the machines that hold it, its upstream state, and a merged verdict that distinguishes a merge commit (`ancestry`) from a squash or a rebase (patch-id equivalence against the default branch), plus the pull request its local merge commit names. A verdict git could not establish reads `unknown` and never `no`, so a branch is never proposed for deletion on a failed check.
- `hunch workspaces` shows which worktrees are open on which machine — this machine read live from git, other machines from memory with the age of their last report — so the question no longer costs an agent a round of `git worktree list`, `git branch -vv` and `git log` on every machine. `hunch_workspaces` gives an assistant the same rows read-only.
- Worktrees and branches sync across machines through the memory overlay you already have: each machine keeps one record, so two machines can never conflict over it. Records refresh on branch checkout, on `hunch worktree`, and whenever an agent reads the ledger; `hunch workspaces snapshot` records on demand. A machine is identified by a random id stored per user, never by its hostname or hardware, and the default `branches` publish mode shares branch verdicts without any local paths.
- `hunch workspaces prune` prints the exact `git worktree remove` / `git branch -d` commands per machine for branches provably merged with a clean, unlocked worktree, and names every merged branch it leaves alone and why. `--apply` runs only this machine's commands, only from a snapshot taken at that moment, without force flags and after confirmation; it never deletes a remote branch and never acts on another machine.
- `hunch now` and `hunch doctor` report the ledger (machines, worktrees, deletable branches; this machine's label and whether its record is in memory), and `hunch init` scaffolds a `/worktrees` command.
- Kubernetes manifests become a graph: a Deployment's ConfigMap/Secret/PVC references, a Service's label selector, Ingress and HTTPRoute backends and `ownerReferences` are indexed as `references` edges between the manifests, including Helm charts whose names go through a shared template helper, so blast radius and dependents answer "what breaks if I change this ConfigMap". Anything the scanner cannot account for emits no edge rather than a guess.
- Constitution source mutation splices text by string index instead of UTF-8 bytes, so a mutation target after non-ASCII source is no longer corrupted; Helm extractor offsets are named `*Char` to say what they are.
- The post-commit G2 shadow sweep skips retired policies instead of adding a new shadow receipt for them on every commit.

## 1.38.1 — 2026-09-16

- A prompt that ends without a Stop (the user interrupted it) no longer leaves its task open forever: the next prompt of the session, or its Stop, closes it as a host close and its evidence reaches the episode record (#263). A task still open counts as the session's current work whatever its age, so the next prompt continues it.
- An observation that names an older, host-closed task (the grounding says to reuse ids) lands on the session's newest task instead of reopening one no Stop would close again; verification keeps its own task and a task the agent closed stays closed (#266).
- A background-command notification turn continues the session's latest task instead of opening an empty `<task-notification>` row (#269).
- Task records no longer list the grounding files a capture rewrites (`CLAUDE.md`, `AGENTS.md`, the host rule files) or files from Hunch's own commits as the task's work; a user commit that edits them still counts (#264). When another session was open on the same checkout during the window, only commits anchor the record, never working-tree mtimes (#265).
- `hunch task verify` defaults to a 15-minute budget instead of two minutes, so a full suite records its real result rather than a timeout (#268). The seven-minute agent-farm season test runs in CI and under `HUNCH_SLOW_TESTS=1`, not in every local `npm test`.
- Two tests that assumed POSIX file modes and long ref paths are skipped on Windows, so a local full-suite verification there is no longer always red (#270).

## 1.38.0 — 2026-09-15

- A verification whose runner died no longer freezes its task: a check-start with no result stops blocking completion after its own timeout plus a minute of grace; no result is invented and the report still discloses that none was retained.
- One task record per episode: a prompt that follows another of the same session within 30 minutes continues its task, and the chain's graph record is written under the first task's id and refreshed as prompts finish. Follow-up prompts ("status", "next", "go") no longer leave empty rows; `hunch task list` shows what each prompt continues.
- The lifecycle Stop hook closes the prompt's task as a host close and keeps its graph record, so a task with observations becomes memory even when the agent never called finish. A continuation reopens the task and the next Stop refreshes the record; an explicit agent finish overrides the host close. Pending verification keeps the task open.
- Task records anchor to the files git saw change while the task was open (the user's commits in the window and fresh working-tree edits), so work done from a shell, a rebase or a release commit relates the task to later work on the same files.

## 1.37.1 — 2026-09-15

- The task-ranking kill rule applies itself: the leave-one-out evaluation is recomputed whenever a task record is written, delivery picks `ranked` or `latest` from it, `hunch now` and `hunch task stats` print the current verdict, and a verdict change is recorded as a finding. No command to run, nothing to configure; `taskRanking` in `.hunch/local.json` pins it if wanted.
- Fix the `verification_argv` launcher returned by `hunch_task start` from a source checkout on Windows: `--import` now receives a file URL, so `hunch task verify` actually runs and cards show the check.

## 1.37.0 — 2026-09-15

- Task records carry `supersedes`: a verified later task on the same file hides the older ones it re-checked; delivered task lines are receipts, so recency follows last delivery rather than finish time alone.
- Measure the RECENT TASKS selection: `hunch task rank-eval` replays task history leave-one-out and reports Hit@5/MRR against "latest 3 on the file" with a paired bootstrap interval; `hunch task stats` adds re-verification and repeat-violation rates computed from task records.
- Choose the RECENT TASKS lines by relevance, not recency alone: candidates are gated by structure (same file, dependent, co-change, shared rule), scored by file relation, IDF-weighted shared records, outcome, phrase match, recency and the current task's working set, then slotted as latest / problem / relevant with near-duplicates removed; each line states its reasons.
- Quieter commit output: Constitution policies that could not be evaluated for one shared reason render as one line at commit time (ids and receipts stay one `hunch policy evaluate` away), satisfied policies collapse to one line, and the repository's memory-hygiene constraint is scoped to the memory tree instead of every file, so it no longer prints on every commit.

## 1.36.0 — 2026-09-15

- Stop writing an HTML evidence file on every finished prompt. The graph record is the durable memory; the local evidence view is rendered on demand by `hunch report <id> --html`, `hunch_report(html: true)` or a click in the VS Code Contribution view. The card's Evidence line names that command.
- Deliver the three most recent graph tasks that touched a file as a RECENT TASKS supplement in `hunch_context`, the pre-edit hook and `hunch context`, so an agent sees what earlier work did and verified there before touching it.
- Run `hunch task verify` commands on Windows: `npm`/`npx` start as Node scripts and other `.cmd`/`.bat` launchers go through `cmd.exe`, so a check records a real exit code instead of a silent null; a command that cannot start now says so in the streamed output.

## 1.35.0 — 2026-09-14

- Keep finished tasks as graph memory. A task that delivered, saved, checked, applied or denied anything is written to `.hunch/tasks/<id>.json` through the same capture path as decisions and findings (public/private homing, one home per record, auto-commit, team routing). Empty tasks stay in the local ledger. Task records are searchable, `hunch_why` lists recent tasks that touched a file, and `hunch task list` and the VS Code Contribution view show graph tasks next to local observations, including tasks finished on another machine. Set `"taskRecords": false` in `.hunch/local.json` to opt out.
- Fix task scoping on Windows: the prompt hook and the MCP server could hash the same checkout under different drive-letter casing, so `hunch_task` reported "task not found" and the Contribution view saw half the ledger. Scopes now use the on-disk path; rows written by earlier releases stay readable.
- Opt in with `"taskTitles": "prompt"` in `.hunch/local.json` to title native tasks from the prompt's first line (72 characters; credential-looking prompts stay generic), so `hunch task list`, the Contribution view and graph records say what the task was. The default still retains no prompt text. A hook-opened task keeps its title when the model paraphrases it on `hunch_task start`.
- Retain the target of each context delivery in the task report, and record path-like targets as files the task touched, so `hunch_why <file>` also lists read-only tasks.
- Add `"taskRecordsFlush": "batch"` to `.hunch/local.json` for repositories that prefer one memory commit per real capture over one per prompt.

## 1.34.0 — 2026-09-14

- Show a quiet notice when a newer Hunch release is published. The check runs in a detached worker at most once per 24 hours, never delays a command, and is skipped for hooks, MCP, CI, servers, source checkouts and the documented opt-outs.
- Describe a fresh clone with committed hooks but no machine-local MCP setup as untested rather than broken in the aggregate health check.
- Route native task, context, report and capture calls to the exact worktree the prompt hook observed. A prompt in a linked worktree no longer lands a correctly followed capture on the primary checkout's branch; a foreign or malformed native `cwd` fails closed.
- Give native Claude and Codex task reports a host-neutral title while preserving reports opened by older releases.
- Return the product documentation (state contract, clients, upgrade guide, task reports, Project DNA, change proof) to this repository under `docs/`. Planning, pilot and competitive documents stay in the private overlay.

This release was tagged but superseded before npm publication; every change above ships in 1.35.0.

## 1.33.0 — 2026-09-14

- Inspect shared state in the read-only `/operator` browser view: current records, commitments, completed work, activity and exact writer-supplied field citations.
- Restrict individual records to explicit readers and writers, with owner-controlled audience changes and grants-first dependency and history checks. Protected partitions refuse older state readers; upgrade every server before enabling visibility.
- Record sourced user, team and organization conventions. Explicit review, source currentness and conflict checks keep advisory preferences separate from policy authority.
- Read, write, resolve records and subscribe through `hunch state`. Optional DPoP key-bound identities support live rotation, revocation and durable replay checks; all serving processes must be upgraded before enabling them.
- Build the typed Python client from this repository, with optional request signing, generated contracts and real-server wheel tests. It is not yet published to PyPI.
- Add a frozen state-recall evaluation and a pinned local-model measurement. Synthetic fixture results are separate from production accuracy and two-user pilot acceptance.
- Prepare one-task development runs with bounded execution and read-only PR evidence. No schedule or authority promotion is installed. Policy recovery guidance now distinguishes cache repair from human-approved replacement.
- Refuse reserved `__proto__` object keys in state hashing instead of silently omitting them; valid canonical encodings and string content remain unchanged.

See [the upgrade guide](docs/upgrade-1.33.md) for mixed-version deployments, client setup and the acceptance gates that remain open.

## 1.32.8 — 2026-09-13

- Updates repair legacy npm launchers and malformed `hunch mcp hook` commands while preserving unrelated settings, comments, and intentionally disabled hooks. Repeated repairs leave aligned configuration unchanged.
- Codex update instructions now explain renewed command trust through `/hooks` and starting a new session. Integration health distinguishes configuration checks from verified runtime delivery.
- npm, repository, documentation, and website copy now explain the shared-record product in plain language, distinguish the shipped engineering memory and self-hosted state server from the pilot vision, and keep the five homepage languages aligned.

## 1.32.7 — 2026-09-13

- Codex native command hooks cover Bash and PowerShell, while integration health accepts failure capture only from explicit failed-tool evidence. Commit handoff waits through the owner marker's transient release window. MCP finding captures remain advisory `agent_recorded` testimony unless an authenticated human capture path exists.

## 1.32.6 — 2026-09-13

- Codex native command hooks now observe `Bash` and `PowerShell`. Integration health accepts failure capture only from an explicit failed-tool result, so success-only `PostToolUse` delivery stays unverified.

This release was superseded before npm publication; its hook fixes are included in 1.32.7.

## VS Code 0.18.2 — 2026-09-13

- Include and require the Windows launcher's third-party license notice in both
  VSIX publication checks. Version 0.18.1 stopped before publication because the
  packaging allowlist rejected this required attribution file. ZIP-level
  regressions now exercise both gates, including missing attribution and private
  file rejection.

## 1.32.5 — 2026-09-13

- Concurrent memory updates now lock the actual shared store, refuse a busy
  index instead of writing without its lock, and preserve complete atomic writes
  and existing file permissions. Store artifacts reject unsafe links, special
  files, and oversized input before reading them.
- Integration updates preserve malformed user configuration instead of replacing
  it. JSONC parsing handles token boundaries and line endings correctly; TOML
  validation covers the whole existing file. Hook patch detection and managed
  launcher matching no longer mistake unrelated user commands for Hunch.
- VS Code extension 0.18.1 keeps views and actions attached to their originating
  workspace, discards stale responses after a workspace switch, and refreshes
  watchers as folders change. Windows CLI, streaming, and MCP launchers preserve
  literal arguments through command shims.
- Guard messages distinguish a scope requiring review from a demonstrated
  invariant violation. Missing behavior-policy dependencies now name the correct
  recovery command; restoring their reviewed evidence remains a separate step.

## 1.32.4 — 2026-09-13

- Tool calls no longer die silently around a release. `npm version` keeps
  machine-local (git-ignored) hook and MCP pins on the last release npm can serve
  until the new one publishes — a pin ahead of publication made every `npx`
  launcher fail with ETARGET, so hooks injected nothing and the MCP server never
  connected, which looked like the agent forgetting to call Hunch. `hunch doctor`
  now names such a pin explicitly (`pin … npm cannot serve`) instead of reporting
  it clean, and a pre-edit or session hook that fails inside Hunch emits one
  "grounding unavailable" context line rather than nothing (still exit 0, never a
  deny).
- The MCP server sends `instructions` at initialize: the per-task contract
  (`hunch_task` start, `hunch_context` first, `hunch_check_constraints` before
  shared edits, `hunch_task` finish) reaches every client, including hosts with
  no lifecycle hooks. AGENTS.md/CLAUDE.md now say which hosts get a prompt-hook
  task ID (Claude Code) and which must start the task themselves (Codex, Windsurf).
- The managed Codex block sets `startup_timeout_sec = 60`: a cold `npx` install
  exceeded Codex's 10 s default and dropped Hunch from the tool catalog.
- The contribution card has a home outside the Stop hook. `hunch task list [--json]`
  summarizes recent tasks (lessons, applied, saved, denied, last check) from the
  observation ledger; `hunch task status` renders one line for a terminal status
  line, naming the exact prompt task when Claude Code's status-line JSON arrives
  on stdin (`{"statusLine":{"type":"command","command":"hunch task status 2>/dev/null"}}`)
  and staying silent for a prompt with nothing observed. The VS Code extension
  (0.18.0) adds a **Contribution** view fed by `task list --json`, with the
  evidence view opened in a webview. Claude Code's Stop notice now prints the
  card only when a delivery, check, save, claim, or denial was observed; empty
  task rows stay in the ledger so "never touched Hunch" remains countable.
- Codex CLI has a native lifecycle adapter. `hunch init` writes `.codex/hooks.json`
  (Codex 0.153+ hooks share Claude Code's event names, stdin payload, and stdout
  contract): session orientation, a per-prompt task report from `turn_id`,
  `apply_patch` pre-edit grounding with strict denial, PostToolUse observation,
  compaction reset, and the Stop card. `hunch hook --provider codex` normalizes
  `apply_patch` patches to their first touched file and shell argv arrays to one
  command. Codex loads project-layer hooks only for a trusted project and asks
  once to trust them (`/hooks`); `hunch integrations check --harness codex` now
  reports the capabilities as configured (untested until a Codex-delivered event
  is observed) instead of unsupported.
- `hunch task stats [--days N] [--json]` reports adherence over a window from the
  ledger: tasks reached by memory, checked, claimed, saved, denied, or untouched.
- The MCP server exposes the everyday tool set by default. The seven `nuryel_*`
  state-partition tools and the nine Constitution G2/G3 experiment tools are
  registered only when the root stores nuryel state records or is served pinned
  (`hunch mcp --root`), when
  `.hunch/config.json` sets `mcp_tools` (`all`, `core`, or `core,nuryel`), or when
  `HUNCH_MCP_TOOLS` says so; the startup log names what is hidden. Fifty-seven
  tools with ~24 KB of descriptions were diluting tool choice on every host.

## 1.32.3 — 2026-09-12

- A subject holds one current derived statement per transform: a new current
  statement beside one of the same transform must name it in `supersedes`, or the
  write is refused `409 conflict` with the incumbent named
  (`one-current-derived-per-subject-transform`). The same identity written again
  updates or replays; a different transform is a different statement; observations
  are untouched; the human-correction guard still decides who may supersede a human's
  record. Found by the half-year agent farm: a writer that never named its
  predecessor had left 58 current summaries on one subject.
- A memory flush can no longer freeze a served write: every git call inside the
  flush is bounded (`HUNCH_COMMIT_GIT_TIMEOUT_MS`, default 60 s; a stopped call
  reports durability `local` and the next flush sweeps the same files up), commits
  run with `gc.auto=0`, and any call slower than 5 s is logged. One served write per
  long season had stalled the server for 8–15 minutes.
- `tooling/agent-farm/season.mjs`: the season — ten agent styles, a conductor, monthly
  compaction and restart, weekly audits, a replay of every partition; a 21-day
  season is asserted in CI.

## 1.32.2 — 2026-09-12

- The first time a lesson revision reaches a task, the delivery carries one line,
  `Hunch recalled: <lesson title>`: in `hunch_context` results, in
  `hunch context --task`, and as a `systemMessage` from Claude Code's pre-edit hook.
  Deduplicated per task and record revision; repeats stay silent; presentation
  opt-out silences the hook line.
- Executable-behavior policies name their failure precisely: a machine with no
  dependency-snapshot cache and a policy whose pinned snapshots predate the
  lockfile get distinct error codes with recovery hints, and `hunch check` groups
  identical non-evaluations into one block instead of one line per policy.
- `hunch drift --fail-on <kinds>` adds drift kinds to the exit-code gate; the
  release gate now fails on a live finding that cites a file which no longer
  exists.
- The unwired `.claude/pipeline/` prototype is removed.

## 1.32.1 — 2026-09-12

Task reports, hardened by the first day of dogfooding on this repository:

- `hunch task verify --timeout <seconds>` (default 120, ceiling six hours) and
  the engine API's `verify(…, { timeoutMs })` let a full test suite be retained
  as an observed check instead of being recorded as timed out.
- `hunch_task(finish)` and `hunch_report` return a bounded
  `hunch.task-report-summary/1` — exact identities, verdicts, counts and the
  card, within a 48 KB budget with explicit omitted counts — instead of the full
  document, which had exceeded a host's tool-result limit on an 18-delivery
  task and hidden the card. The full report remains `hunch report <id> --json`
  and the HTML view.
- `hunch integrations check` now marks hook capabilities verified from lifecycle
  events actually delivered to Hunch's hook on the expected version within 30
  days; configuration alone stays untested, and `mcp` still needs the probe.

## 1.32.0 — 2026-09-11

### See what Hunch contributed

Every task can now carry an inspectable contribution report. `hunch_task` over
MCP (or `hunch task start`) opens a report; `hunch_context` deliveries are retained
per task with exact record revisions; `hunch task verify <id> -- <command>` observes
a real local check bound to source snapshots; decision, correction and finding
captures record their save, commit and push proofs; the native edit gate's denials
are linked; and finishing prints a concise card with a link to a self-contained
local HTML evidence view (`hunch report <id> --html`). A public-only export omits
task prose and private memory. `hunch report --lesson` follows one lesson revision
across tasks.

Evidence grades stay separate: delivered, agent-reported application,
rule-supported application, observed command result, saved locally / committed /
pushed, and explicit unknowns. Rule support comes only from Hunch's own
deterministic evaluation of a delivered lesson's declared rule (a constraint's
forbids matcher or a decision's conformance predicate) on the files the task
changed (`hunch task conform`, automatic on finish). File overlap, agent prose and
a passing unrelated command never upgrade a claim; a tripped rule is shown.

Claude Code 2.1.196+ prompt hooks create the report natively and a nonblocking
Stop notice shows the card; Codex and other hosts use the managed MCP
instructions. A provider-neutral engine API (`createTaskReporter` from
`@davesheffer/hunch/reports`) lets any harness own lifecycle and presentation.
`hunch task presentation off` silences cards; observations expire after 90 days;
`hunch update` refreshes existing instructions through `integrations repair-pins`.
Automatic display is advertised only for the hosts exercised in
`docs/task-report-qualification.md`; interactive-terminal display and the user
acceptance sessions listed there remain open.

Also: the memory retrieval prior is recalibrated from 12 to 16 positions to repair
measured dilution, the served ledger gains a busy timeout, and the release
allowlists accept the packaged declaration closure.

## 1.31.0 — 2026-09-10

Agent launches now follow the initiating agent across synthesis, verification,
deep sampling, MCP requests and Git child processes. A Codex event stays with
Codex; Claude stays with Claude; Kimi uses its ACP adapter. Unknown or unavailable
origins never select another installed account. Additional CLIs can be configured
through explicit local stdin/ACP adapters. `--deep` samples one provider repeatedly.

`hunch review-memory auto` fetches complete GitHub review threads (or reads a local
export), proposes and verifies rules against current tracked code and existing
constraints, then saves advisory rules without a handwritten `rules.json`.
Uncertain cases remain in a JSON report. Local checkpoints avoid reanalyzing
unchanged dispositions; changed evidence/code and retired rules are never silently
overwritten or revived. `--dry-run` previews and `--retry` rechecks queued cases.

## 1.30.0 — 2026-09-10

### Scoped review memory from PR threads

`hunch review-memory prepare` imports local GitHub inline review-comment exports
into deterministic, source-linked thread packets. `capture` previews explicitly
selected rule wording and verification checks; `--apply --private|--public` stores
them through the existing Constraint and grounding pipeline. Imported prose never
activates a rule or gains blocking authority. Captures remain `agent_recorded`
warnings, with exact file scopes and review evidence, until the existing human
countersign flow is used.

Incomplete threads, mismatched repositories, stale selections, missing current
files and existing rule IDs are refused. A real-data trial on `infection/infection`
covered 102 comments from 11 PRs and exercised capture and delivery for two selected
rules in an isolated clone. See `docs/review-memory.md` and the inspectable JSON
trial report under `docs/evidence/`. Rule selection is manual; this release does
not claim automatic extraction or measured bug reduction.

### Replay determinism is a check, and a human correction outranks the agents

**`hunch serve replay`** (`nuryel.replay/1`). A partition's current state is a pure function of
its change ledger — and now that is a command, not copy. `hunch serve replay --partition
<kind:id>` (with a serve config) or `--root <dir>` (the partition a directory is) folds
`.hunch/changes/` into the state it implies (every record's hash after its last event) and
compares it, hash for hash, to the records on file; `stateHash` is sha256 over the canonical form,
so equal hashes are byte-equal canonical records. The report carries `replay_hash` and
`stored_hash` (they must agree) and typed divergences, each naming the record, the seq and both
hashes: `missing-record`, `hash-drift`, `orphan-record` (a state record the ledger never saw — the
crash-between-put-and-append the ledger promised the next writer could detect, now detected),
`idempotency-drift`, and `legacy-drift` (a decision / constraint / bug / finding moved by a path
older than the contract — reported, never a failure). Compaction keeps the property through the
idempotency table, which is kept whole; a closed record whose supersession fell below the floor is
`unverifiable` (counted), an open record that differs is drift. Exit 1 on any divergence, and
`hunch drift` runs the same check whenever its partition has a change ledger (`replay-*` findings
fail the gate), so the existing CI gate covers ledger≠records beside doc≠graph. `verifyReplay` / `foldLedger` / `formatReplayReport` in
`src/store/replay.ts`; the agent farm replays every served partition at the end of every run and
reports `replay` beside `contradictions`. `stateHomeFor` is exported from the binding so the check
reads exactly the home the write verb wrote.

**Subject identity by external reference** (`one-entity-per-external-ref`). Two agents over one
CRM record, thread or chat land on one subject, by explicit refs only. The contract freezes
`canonicalObjectKey` (NFC, trim, collapse whitespace, case preserved), `externalKey(ref)`
(`system/object_type/key`) and `subjectOfRef(ref)` (`object_type:key`, the receipt read's
convention). `writeState` refuses a second active entity in a partition that carries an external
key an incumbent already carries (`409 conflict`, incumbent named — write under it or retire it
first; merge and split stay explicit) and a commitment or derived statement whose subject is the
external key of a record an active entity carries (`422 identity`, entity id named — ids derive
from the subject, so the writer re-derives). A subject no entity claims stays a free-form key. On
read a subject resolves one explicit hop — the entity that carries the key and every key it
carries — so `site:7`, `customer:clinic-7` and the entity's thread key return the same state of
record. `test/state-entity-identity.test.ts`.

**Audited entity merge and split.** A merge is a write, not a rewrite: the entity that goes is
written `lifecycle: retired` with `merged_into: <survivor>` (additive field on `nuryel.entity/1`);
the survivor must be an active entity on record (`409 conflict` otherwise; merging into an entity
that was itself merged names the one that stands now); the ledger holds a `retired` change (the
enum's first writer) with the writer's provenance. Nothing filed under the retired id is touched —
reads resolve the old id and every key it carried, through chains of merges, to the survivor and
return both histories as one state of record with only the survivor `current`; new state under the
old name is refused `422 identity` naming the survivor; the survivor may then carry the retired
entity's keys. Split is the explicit reverse (re-key the survivor, write the entity active again),
refused while any active entity still carries its keys. `test/state-entity-merge.test.ts`.

**`human-correction-outranks-agent-writes`** — a new contract invariant, enforced at write time.
A record a human confirmed (`provenance.source` carries `human_confirmed`) is never overwritten or
superseded by an agent or service principal: the write is refused `409 conflict`, reason
`human-confirmed incumbent`, the differing fields named. Three agent moves stay open, each keeping
the human's provenance on the record: re-sending the human's facts is a `replayed` (the tier
downgrade aside, nothing differs), writing a derived statement back `stale` with the external
cause that moved (the writer's currentness duty), and closing a commitment with a receipt on
record (a fact that happened). A peer's reducer was observed to let a later LLM write override a
human correction (`fnd_f670868a8c`); this is the test that Hunch does not.
`test/state-replay.test.ts` covers both features, including the CLI's exit code.

## 1.29.0 — 2026-09-09

### The chain: incident → decision → change proof → closure

Gate 4's cross-domain chain is a contract feature, not a demo script. A receipt names what it
rested on — `ActionReceipt.rests_on` (additive): the decision it implements, the change proof
for the shipped revision (`external` ref, system `hunch`, object type `change_proof`, keyed by
`proof_id` + `content_hash`), the commitment or incident it answers; a `record` ref may carry a
`scope` to point into another partition (the repository decision from an organization drawer).
The binding verifies what it can see, grants first: a ref outside the grants is refused by
scope; a ref into a held partition must exist with the hash the writer saw (`rests_on target
absent` / `hash mismatch` / `scope mismatch`, each naming the way out); a ref into a partition
the store does not hold is a pointer for the reader. A closure names the receipt —
`Commitment.closed_by` (additive) must be a succeeded/verified receipt on record within the
grants, on a `done` commitment; the closure's change event has `cause: { kind: "receipt" }`.
The read answers the chain: `done` carries fulfilled commitments beside the receipts that
closed them, `depends_on` concatenates every done receipt's `rests_on`, and `nuryel_read`
renders `rests on record dec_… in repository/…` / `rests on hunch change_proof:hproof_…` and
`closed by nrc_…`. Write results and change events now hash the record ON FILE (a private-mode
decision is enriched on put), with the payload hash kept in the ledger journal for replay.
Older receipts and commitments are untouched. `hunch_record_decision` and `hunch_change_proof`
now hand back the ready-made `rests_on` ref (id + hash on file + repository partition; proof id +
content hash), so an engineering agent never rests a receipt on a pre-store hash; the contract
doc carries the five-step recipe for closing an incident from a repository.
`test/state-chain.test.ts`: three principals, one store, the whole chain and every refusal.

**The farm runs the chain.** `tooling/agent-farm` now serves a repository partition beside the
organization drawer; every other customer raises an incident and an escalation engineering owes
(shared keys, replayed by the second sofia), and the engineer closes each one through the chain —
union read, decision in the repository partition, proof pointer, `shipped` receipt resting on all
three, escalation closed by it — with the two chain refusals provoked once. Every sofia must see
the closure, the orc verifies all five links per incident and is refused the repository partition,
and the ledger replay finds each closure caused by its receipt; a missing link is a contradiction.
3 sofias × 5 customers: 3 incidents, 9 closures seen, 0 contradictions, 3.3 s. The Sofia emulation
(real Sofia code, 3 Sofias, 10-clinic year) runs the same chain against a served organization +
repository partition: Sofia's `summary()` now reads the drawer's state of record first and rests
on its receipts and fulfilled commitments as record dependencies, so every Sofia serving a closed
clinic re-derived and cited the engineer's receipt — 5 of 5, 0 contradictions — and the receipt
rests on a real `hunch prove` proof sealed from the engineer's commit, re-verified by the ORC
against its pointer and binding the decision hash for hash. Sofia's chat now reads the drawer
first too: a status question about an event is answered from held state (receipts done,
commitments in force, the current summary) under the read's receipt, marked as such when no
source was read — 12 of 12 in the emulation, 0 unsourced replies.

**The `changed` facet, written.** `WriteRequest.cause` (additive): `{ kind: "external", ref }` says why
a write happened when it is not the writer's doing. A current derived record written back as
`stale` is an `invalidated` change (`invalidates: [subject]`, the pointer as cause), never an
`updated` one. Sofia's source sweep is the first writer: it re-stamps what a current summary rests
on and invalidates it when a source moved, so the drawer is trustworthy between reads. New invariant
`derived-state-writer-owns-currentness`: the writer of a derived statement owns keeping its
dependencies true; an agent that will not do this must not write derived state.

### Merge lag is not a release blocker

Two branches that each capture one record both regenerate the very same "N+1 decisions"
counts line in the grounding docs; the forge merges identical lines with no conflict, the
merged store holds N+2, and the committed CLAUDE.md is one behind — no hook ran, nobody
erred, and the next capture heals it. Every red of that class (PR #128, #135, v1.26.2's first
tagged run, `fnd_c402046ac7`) was this lag, and each cost a manual regenerate-and-retag.

**Direction-aware freshness.** `test/grounding-freshness` now classifies the committed block
against the generated one (`src/core/groundingLag.ts`): byte-equal is `fresh`; a difference
confined to the counts sentence where no append-only count (decisions, bugs, constraints,
components, policies) exceeds the store is `lagging` — reported as a diagnostic, never red;
an append-only count AHEAD of the store is the never-committed-record defect
(`fnd_6391b4242f`, the only defect the counts ever caught) and still fails, as does any
difference outside the counts sentence. Open findings move both ways (resolved on one
branch, recorded on another), so a differing findings count alone is lag.

**`hunch grounding`.** One command for the five grounding docs: the verdict per doc, the
exact delta (`CLAUDE.md: counts lag the store (decisions 228 → 229)`), exit 1 only on
`ahead`/`diverged`; `--refresh` regenerates every existing doc from the PUBLIC store
(`HUNCH_PRIVATE_DIR` pinned to an empty overlay, so a dev machine with an overlay attached
can never write union counts into a committed public doc) and never scaffolds a doc the
project lacks; `--json` for scripts.

**Post-merge hook.** `hunch init` installs a `post-merge` hook that runs `hunch grounding
--refresh` when the merge or pull brought `.hunch/` changes in, so a local merge leaves the
docs re-synced for the developer's next commit (never auto-committed, loop-guarded via
`HUNCH_SYNC`, never fatal, existing hooks preserved). End-to-end in
`test/grounding-merge-lag.test.ts`: the silent merge, the lag verdict, the ahead refusal,
the refresh, the hook.

Also: `hono` (transitive, via the MCP SDK's optional HTTP transport) 4.13.0 → 4.13.7 in the
lockfile — `npm audit --omit=dev` reported three moderate advisories (GHSA-gqvv-2mrq-wpjv,
GHSA-g6gw-c38x-mqfc, GHSA-crvj-82cr-hjcx) fixed in 4.13.5, in range for both dependents, so
the production dependency audit passes again without a reviewed exception.

### Positioning: competing for the deterministic state layer, from the organizational side

Neotoma has called itself "a deterministic state layer for AI agents" since March 2026; the
dated comparison, a same-day sweep of the nearer peers (Jaybase, Zep/Graphiti, the memory
layers, durable execution, the receipts papers), and the peer material worth building are in
`docs/competitive-landscape.md` and the ROADMAP's landscape table. Hunch keeps competing for the
position and never claims to have named it (`dec_327dbd3c78`). The site hero is now the thesis
line with a "the moat" section (git as the source of truth, refusal not convergence, drawers with
a key per agent, receipts and commitments as facts, Never Twice, the code-conformance spoke) in
all five locales; the README top, its "Why Hunch, not another memory layer" section, the
state section (1.25.0–1.28.0 as shipped, install pins current) and the npm package description
speak the same language. No engine change.

## 1.28.0 — 2026-09-08

### Many agents, one subject

Three changes from running three Sofias over one emulated organization (ten clinics, a year of
mail, chat and CRM) and from the first two-drawer principal on the live pilot.

**Union read.** A key that opens several drawers reads them in one call: `ReadRequest.scopes`
(1..64) resolves every granted partition the server hosts and merges one `state_of_record` —
refs concatenate (each already carries its partition), `depends_on` concatenates,
`invalidated_by` and `denied_scopes` union, `records` merge by id. `ReadResponse.scopes` names
the partitions actually read and `ReadResponse.receipts` carries one delivery receipt per
partition; the primary's envelope and `receipt_id` lead. An ungranted extra scope is named in
`denied_scopes`, never described and never a refusal; only an ungranted primary refuses, as
before. Single-partition reads are byte-identical. Over MCP a single-root host declares
`scopes: [primary]` so it is never a silent union. Closes `fnd_a16aee3105`.

**A supersede target must still be open.** Two writers racing to replace the same incumbent
could both succeed and leave two current records for one subject (`fnd_eeb8bf3cb8`, found when
subjects became shared across Sofias). A `supersedes` that names an already-closed commitment or
derived record is now a `conflict` naming the record that is current for that subject, so the
loser re-reads and supersedes that one. The writer that closed the incumbent itself (same
derived id under a new key) is exempt and is an in-place update.

### State records are searchable and delivered by subject

The five `nuryel.state/1` kinds registered in 1.25 — receipts, commitments, derived, entities,
relationships — were stored and counted but neither indexed nor delivered: `hunch_query
("customer:Site:7")` could not surface a current summary, an open commitment or a verified
receipt, and `hunch_context("clinic elevator")` had nothing to say about state. Reindex now adds
every state record to the `search` index under its own kind (same FTS shape, no schema bump):
title = the subject key, body = the summary/title + actor/owner + status label + dates, so a
subject id, an action kind, a principal and a phrase from a summary all hit. History stays
indexed and findable but ranks below the state of record: a superseded summary, a done or
cancelled commitment, a failed receipt or a retired entity has its bm25 score scaled toward
zero (`HUNCH_STATE_HISTORY_SCORE_FACTOR`, default 0.5) on the raw path, and carries the same
bounded liveness prior a superseded decision does on the ranked/hybrid path; state kinds join
the memory-record prior so a subject query is answered by state, not by symbols that share its
words. `hunch_query` and `hunch query` render one line per kind — `[commitment/in_force]
customer:Site:7 — "send report" due 2026-09-11 (owner sofia)`, `[derived/current] customer:Site:7
— <first 120 chars>`, `[receipt/verified] event:10042 — events_add_actions by sofia@david
2026-09-08` — with the record id on the detail line. `hunch_context` and `hunch context` carry a
bounded **State** section when the target's tokens all match a subject or a record's text
(AND, prefix-tolerant, so a file path never drags in a summary that merely mentions "store"):
at most 3 current derived, 5 in-force commitments and 3 latest receipts, ordered by score, then
observed_at descending, then id, delivered as supplements that share the brief's budget and
receipt; state hits are no longer echoed as raw `search-*` lines. Time-travel briefs withhold the
section (state records have no as-of view). A store with zero state records is byte-identical.
New: `src/core/stateDelivery.ts` (liveness, search doc, one-line render, slice ordering,
supplements), `HunchStore.stateSlice(target)`, `formatSearchHit`; `test/state-kinds-search.test.ts`.

Also: public fixtures and docs use fictional organization, customer and CRM ids; a second
category post, *Knowledge is what's true. State is what happened.*, in five locales.

## 1.27.0 — 2026-09-08

### The contract learns from its first writers

Three additive changes to `nuryel.state/1`, each from a defect a real writer hit on the live
pilot. A write refused for a reused idempotency key now names the differing fields and the way
out: re-send the original payload to replay it, or use a new key; the record keeps its derived
id and is updated in place. `WriteResult.record` returns the record as stored, so a writer can
verify what landed. A `records` verb (`nuryel.state.records/1`, in the capability list) fetches
records by id, grants first: found with its facet, denied by scope (named, never described) or
missing. It is bound on the store, over MCP as `nuryel_records`, over HTTP as
`POST /nuryel/v1/records`, and in the typed client. Reads already carried the records behind
their refs; subscribe events only named them, and consumers had no way to the body.

The per-scope change ledger gains compaction (`hunch serve compact --partition kind:id --keep N`:
newest events kept, floor moved up, idempotency table kept whole), an explicit `resync` on
subscribe when a cursor is below the floor, and a three-way merge through the existing git merge
driver so two clones that appended to one partition merge to one re-sequenced ledger; a key used
for two records is a conflict the driver refuses to resolve silently. `tooling/agent-farm` runs
K sofia-like agents, an orc and an engineer against an in-process `hunch serve` on loopback and
reports writes, replays, refusals, reuse and contradictions (which must be zero) — a demo and a
benchmark for "many agents, one truth".

## 1.26.2 — 2026-09-08

### Served partitions commit, pin, and answer

Three defects found on the first live pilot after a real receipt, each fixed with a test.
Served writes now commit: `hunch serve` flushes inside its cross-process write lock, the lock
file was staged with the record, and the staged-memory backstop refused the commit quietly, so
every write reported durability `local`; `write.lock` is a derived artifact now and `serve init`
writes the partition's `.gitignore`. `hunch mcp --root <dir>` pins the MCP server to a served
partition and ignores the client's workspace roots and per-call `cwd` hints, so a second agent
opened on any repository reads the same drawer. A read carries the referenced records
(`ReadResponse.records`, additive) and `nuryel_read` renders the state of record — current
derived content, commitments with due and owner, receipts with action, target and verification —
so a consumer answers from the drawer without a second lookup. `nuryel_write` over MCP takes
the same partition write lock as `hunch serve`, so a second agent writing over stdio cannot race
the server.

## 1.26.1 — 2026-09-08

### `serve init` honors its own options

In 1.26.0, `hunch serve init --config <file> --port <n>` silently wrote the default
`hunch-serve.json` into the current directory with the default port: `serve` and `serve init`
both declare those options and the parent command claimed the values. `init` now reads both
levels; a regression test spawns the CLI from another directory and checks the file location and
the recorded port. No runtime code of the server, the store binding or the contract changed.

## 1.26.0 — 2026-09-08

### `hunch serve`: the state layer served, and Hunch Memory folded in

`hunch serve --config <file>` hosts organization, team, user and repository partitions over
HTTP on `127.0.0.1` with the contract's three verbs (`/nuryel/v1/read`, `/write`, `/subscribe`)
plus `/capabilities` and `/health`. A served partition is a directory whose
`.hunch/partition.json` names the scope it is, so user and organization state needs no overlay.
The bearer token resolves the principal; the request body never names one, and grants come from
the config only. `hunch serve init --partition user:david --root <dir> --principal sofia@david`
declares a partition and mints a token (printed once; only its sha256 is stored). Writes run
under a cross-process write lock per partition so a stdio MCP process on the same store cannot
race the server. A typed client ships as `@davesheffer/hunch/state`. This is the fold of the
separate Hunch Memory service into Hunch: its loopback-bind, bearer, problem+json, body-limit and
write-lock decisions carry over; its concurrency gate, consistency watermarks and intake routes
do not. Every rule still lives in the store binding; the transport only maps HTTP to it.

## 1.25.0 — 2026-09-08

### The state contract ships: nuryel.state/1 over the store and MCP

Hunch now exposes ONE contract every orchestrator and agent speaks to organizational state.
`nuryel.state/1` freezes three verbs — `read` (under the delivery envelope's receipt), `write`
(provenance and an idempotency key in, durability out) and `subscribe` (a strictly ordered change
stream after a cursor) — plus five new record facets: action receipts (what was done),
commitments (what someone owes by when), derived state that names what it rests on, external
entities and their relationships. Ids are derived from a record's facts, never chosen; a replay
returns the original; a second live decision on a topic is refused with the incumbent named;
derived state without dependencies is not state. The store registers the facets additively and
keeps a per-scope, git-native change ledger under `.hunch/changes/`. Organization, team and user
partitions never ride a repository: they are homed in an overlay only. Four client-agnostic MCP
tools bind the contract: `nuryel_capabilities`, `nuryel_read`, `nuryel_write`, `nuryel_subscribe`.
Legacy stores load unchanged; the JSON schema version is untouched. HTTP and CLI bindings, and
search or delivery ranking of the new kinds, are not in this release.

## 1.24.0 — 2026-09-06

### Update Hunch and every configured harness in one command

`hunch update` resolves the latest npm release, updates a standalone npm project's
Hunch dependency to an exact version in its existing dependency section, and repairs
all configured harness pins using the newly installed version. Without a repository
dependency it updates the global CLI. `--global` also updates the global CLI alongside
a local dependency; `--dry-run` previews the commands without changing files.
Generated agent instructions map “update Hunch” to this command. Existing hook settings
are preserved, failures stop the update, and active MCP sessions must reconnect afterward.

The newer DNA hero and its floating particles are now committed with the matching styles
and all five localized homepages. Automatic site deployments from `main` retain the
design that was previously present only in a manual Vercel deployment.

## 1.23.3 — 2026-09-05

### Harness coverage and version drift become visible

`hunch integrations check` reports repository-local MCP and lifecycle coverage for Claude,
Codex, Cursor, VS Code, Windsurf, and Antigravity. Configuration alone never counts as
verified delivery. Explicit capability requirements fail when support is advisory, missing,
or untested; an opt-in fresh-process MCP probe verifies version identity and a memory read.

`hunch integrations repair-pins` aligns existing exact npm launchers with the consuming
repository's Hunch dependency while preserving other settings. Setup, doctor, and supported
session hooks surface integration problems. This release does not add lifecycle support to
harnesses whose Hunch adapters lack it, or certify existing host sessions or model compliance.

## 1.23.2 — 2026-09-03

### The public site moves to hunchmemory.com

Hunch's public site now lives at https://www.hunchmemory.com; the package, plugin and MCP registry
manifests point there instead of the old Vercel preview host. Page titles use the two-word
"Hunch Memory" form, and the site ships a generated sitemap and robots.txt. No runtime code changed
since 1.23.1.

## 1.23.1 — 2026-09-03

### The change-proof contracts actually ship

The 1.23.0 tag never reached npm: the trusted release workflow refused the candidate tarball because
its package-path allowlist predated the `contracts/change-proof/*.json` fixtures and the change-proof
`.d.ts` entries that 1.23.0 added to `files`. The allowlist now admits exactly those paths, and
`npm test` executes the workflow's own allowlist against `npm pack --dry-run` so a `files`/allowlist
mismatch fails before a tag exists. No runtime code changed since 1.23.0.

## 1.23.0 — 2026-09-03

### Exact changes now carry native semantic proof

`hunch prove` and `hunch_change_proof` now emit the same canonical
`hunch.change-proof/1` artifact. The proof binds exact Git change identity, repository and Project
DNA revisions, base/result semantic graphs, relevant decisions and constraints, blast radius,
conformance, the strict Change Gate result, and explicit omissions/unknowns. Publication-safe
derivation excludes private-overlay records at the read boundary.

The package exports the seal validator and ships a versioned JSON Schema plus sealed fixture for
independent consumers. The proof is evidence only and explicitly grants no execution, CI,
deployment, merge, ranking, promotion, or policy authority.

## 1.22.3 — 2026-09-01

### Project DNA feedback keeps receipts

Project DNA now has a distinct, content-addressed usefulness-observation contract that binds the
exact Hunch Memory delivery receipt, profile and snapshot hashes, role-shaped trait projection,
downstream artifact and Project Match assessment. Project Match remains explicitly non-causal:
automatic outcomes can report only `unknown`, while every classified signal requires an exact
explicit-human or independent-review evidence reference.

Contradiction and staleness can create open advisory review work, but observations cannot mutate a
profile, change ranking, promote knowledge or grant authority.

## 1.22.2 — 2026-09-01

### Cold graph refresh stays inside the budget

Private/shared memory publication no longer repeats the same repository-publication and remote-contract
proofs twice after a successful merge when no mutation boundary exists between them. The push helper still
re-proves both boundaries immediately at the actual push seam, so source isolation, remote identity and
honest durability reporting remain fail-closed.

On the 1,011-file ORC checkout, Hunch Memory's 750-record cold pilot completed graph refresh in 8.85 seconds
and ORC's fresh-process live Project DNA retrieval completed in 7.80 seconds, both within the strict
10-second budget. All 45 overlay publication, sync, race, hook and ancestry guards remain green.

## 1.22.1 — 2026-08-31

### Cold graph refresh fits the strict budget

Exact-commit scans now validate immutable Git blobs once, then hydrate them through bounded
`git cat-file --batch` processes. Per-file type, size, UTF-8, content-hash and repeat-read guarantees
remain intact, while a 1,009-file ORC scan fell from 41.0 seconds to 3.0 seconds. The complete cold
path through a separate Hunch Memory server took 5.0 seconds, and ORC retrieval completed in 6.27
seconds—inside its strict 10-second budget.

The repository integration also includes native Windsurf lifecycle hooks so Hunch context and
learning follow the same install, prompt, failure and shutdown moments as the other supported
agents.

## 1.22.0 — 2026-08-31

### Project DNA learns from authorized collaboration evidence

Hunch can now derive repository-native vocabulary and contribution guidance from bounded,
caller-supplied pull-request and review evidence. Every evidence batch is canonical, sealed, tied to
an exact Git revision and validated before use; raw collaboration text never enters the Project DNA
profile, while each derived trait retains an explainable evidence reference.

The public `@davesheffer/hunch/project-dna` library surface now includes the typed evidence contract,
validator and stable TypeScript declarations needed by cross-repository consumers. Existing callers
that provide no host evidence keep the same deterministic code-and-memory-only profile.

## 1.21.1 — 2026-08-31

### The agent speaks the repository's language

Project DNA gives Hunch an evidence-bound, revision-specific view of how a repository communicates
and works. Normal `hunch_context` delivery can now include a compact DNA supplement, while new CLI,
MCP and library surfaces expose the sealed profile, explainable Project Match checks and profile
deltas. The result is repository-native terminology and contribution guidance without turning
observed style into policy or impersonating a maintainer.

This patch also makes 1.21 upgrades safe for installed clients: generated Claude hooks keep a
portable exact npm pin, legacy Hunch hooks are replaced instead of duplicated, and unrelated user
hooks remain untouched.

## 1.20.2 — 2026-08-29

### Snapshot deletion is durable without risking source

Private and shared memory sync now carries stale JSON record deletions after first proving that the
memory overlay is a standalone Git repository distinct from the protected code repository. This
closes the durability gap where a graph snapshot was correct on disk but an obsolete per-record
component remained in remote history and left the local memory repository dirty.

The boundary stays fail-closed: public-repository deletion, `local.json`, derived artifacts,
non-JSON paths, copies, type changes, and anything outside the exact Hunch subtree are still
refused. Snapshot ID churn is inspected as an exact add plus delete instead of trusting Git's
heuristic rename presentation.

## 1.20.1 — 2026-08-29

### Reviewed landscapes stay current safely

A reviewed Engineering Landscape can now be re-reviewed at a newer exact Git revision without
weakening the no-overwrite guard. `hunch landscape adopt --all --refresh-reviewed` replays the prior
full review from immutable history, proves the exact stored bytes and repository identity, and then
replaces only those proven adoption records.

Partial selections, hand edits, forged review IDs, missing history, same-revision conflicts, and
foreign repositories remain fail-closed.

## 1.20.0 — 2026-08-28

### One verified memory path from reason to result

Stable 1.20 promotes the complete release-candidate line to npm's `latest` channel. Reviewed
repository landscapes and role-shaped context travel in Hunch's native, content-addressed delivery
envelope; an exact code change can then be bound to later usefulness evidence without allowing that
evidence to grant ranking, promotion, policy, or enforcement authority.

PHP repositories and existing ADR corpora now enter the same graph and lifecycle model as the rest
of the codebase. Bulk graph snapshots make that practical on production-sized repositories, while
source, provenance, currentness, omissions, and review state remain explicit throughout delivery.

### Assistant instructions now use the real context argument

Generated grounding now documents `hunch_context(target)`, matching the MCP schema, so an agent can
copy the signature without sending an invalid `target_or_task` argument. Existing managed grounding
files self-heal on refresh. Fixed #95.

### Config safety checks now cover config writers, not local Git hooks

The raw-write guard remains blocking for the modules that merge user MCP, provider, and grounding
configuration, but no longer flags the marker-based local Git hook installer. Fixed #94.

### Shared decisions no longer disappear behind a transient pull backoff

An already-running MCP process now rechecks shared team memory before claiming that an exact topic
has no current decision. A transient Git failure may still leave known local decisions readable,
but an unconfirmed miss is an explicit error rather than a false “never captured” answer; once the
store recovers, the same client bypasses backoff and receives the teammate's decision without a
restart.

## 1.20.0-rc.6 — 2026-08-28

### Delivery adapts to the work without changing authority

Hunch now seals `builder`, `reviewer`, and `architect` delivery profiles into every native receipt.
Profiles only reorder and cap nonblocking material; blocking constraints remain first and mandatory,
and provenance, currentness, abstention, and authority rules are identical across roles. The CLI,
MCP surface, hooks, and Hunch Memory bridge share the same versioned policy.

### Outcomes bind to the exact tree change

The new `hunch.change-identity/1` receipt hashes Git's raw tree delta, including paths, modes,
whitespace, and binary changes, while ignoring commit messages, authors, and squash metadata.
Usefulness observations may carry that independently validated receipt, giving downstream outcome
analysis an exact change boundary without granting ranking, promotion, or execution authority.

## 1.20.0-rc.5 — 2026-08-28

### Outcome evidence can return without silently becoming authority

Hunch now owns the strict, content-addressed `hunch.usefulness-observation/1` contract. One terminal
episode, exact Hunch Memory receipt, and delivered record identity produce one deterministic key;
changed content under that key conflicts instead of becoming a second observation. The seal binds
the episode, provider-native receipt hash, graph/source revision, record revision/content hash,
bounded evidence references, and retention window while excluding transcripts and provider output.

Every usefulness signal declares zero ranking, promotion, policy, or enforcement effect. Only
contradiction and staleness can be converted into a new open advisory Finding, so outcome evidence
creates review work without rewriting trusted knowledge. The contract is independently exercised
through Hunch Memory's store-scoped issuance proof before that service enables its intake capability.

### Infection evidence is signed and the next validation is blind

The pinned Infection audit now has one content-bound final receipt covering the real ADR corpus,
PHP graph, retrieval order, behavioral probes, Git-history participation, and explicit remaining
limitations. The 13-record corpus is human-signed, all 10 live imported ADRs carry hash-bound human
approval, and the 3 historical records remain historical. Corpus templates are also excluded
without the former false "malformed filename" warning.

The roadmap now requires the next Infection checkpoint to run on a fresh real Issue/PR whose target
and expected answer were not used to build the feature. This separates implementation fixtures from
transfer evidence and prevents a polished replay from being presented as independent validation.

## 1.20.0-rc.4 — 2026-08-27

### PHP repositories enter the production graph

PHP now uses the existing native Tree-sitter graph pipeline instead of a parallel index. Hunch
extracts namespaces, classes, interfaces, traits, enums, functions and methods; resolves safe
Composer PSR-4 identities, namespace imports, includes, conservative calls and type relationships;
and reports per-language eligible, parsed and skipped coverage. Type relationships now participate
in path and impact queries, whose bounded BFS avoids the exponential simple-path enumeration exposed
by Infection's 45,792-edge graph. The correction-source scan also includes production PHP while
keeping exact-owner claims disabled.

Pinned acceptance receipts cover Infection (1,822/1,823 PHP files parsed, with one tracked external
symlink rejected) and Composer (622/622), including graph behavior and explicit uncertainty.

### ADR import preserves corpus lifecycle and provenance

ADR import now handles nested Markdown sections, safe `@` filenames, reference links, prose
alternatives and explicit successor references without confusing issue numbers for ADRs. Corpus
templates are excluded, source bytes and first-introduction commits are recorded, and successor
dates close historical validity windows deterministically. The complete 13-record Infection receipt
is checked in and intentionally remains pending human sign-off.

Imported live ADRs now enter the graph as advisory memory and surface as plain approve/decline
questions during normal assistant sessions, one at a time. The answer is bound to both the exact
source bytes and the complete mapped decision meaning: approve adds human-confirmed authority,
decline records review while keeping the memory advisory, silence changes nothing, and changed
source or importer semantics reopen the question. CLI and MCP use the same review state.

## 1.20.0-rc.3 — 2026-08-27

### Exact graph snapshots no longer rewrite dense indexes once per record

Snapshot producers can now replace one routed capture kind in a validated bulk operation while
preserving Hunch's single-home collision rules. This removes quadratic JSON work for array-backed
symbols and edges without weakening immutable-source scanning, atomic writes, shared-store routing,
or fail-closed currentness. On the 667-file ORC production tree, the Hunch Memory pilot derived and
persisted 5,247 symbols plus 16,051 edges in 28.1 seconds locally; the previous production path
spent about 55 minutes repeatedly rewriting those arrays.

## 1.20.0-rc.2 — 2026-08-27

### The release candidate reports what actually happened

When the selected synthesis provider exits successfully without returning a draft, Hunch can fall
back to its deterministic local synthesis. The result now names that fallback as the provider that
actually produced the draft instead of incorrectly crediting the silent provider. The release also
removes a dependency-audit exception automatically once its formerly vulnerable package is no
longer present, so an obsolete allowlist cannot linger unnoticed.

The reviewed engineering-landscape transport introduced in rc.1 is otherwise unchanged.

## 1.20.0-rc.1 — 2026-08-26

### Reviewed engineering landscapes become a transportable contract

Hunch can now discover bounded, credential-free landscape candidates from an exact Git revision,
show them for review, and adopt only an explicit human-confirmed fragment. Replaying the same
fragment is idempotent; changed content requires a new review; candidate, stale and retired records
never become delivery authority. Reuse compares the complete reviewed record with the
candidate-derived value, so copied review metadata cannot hide changed resource bytes.
Bounded selection now reserves a reviewed repository-root slot when one exists and records the
displaced task match as an omission, allowing consumers to bind source identity without increasing
the selection cap. The later hard token budget remains authoritative and may still omit items.

`hunch.delivery-envelope/1` now carries a deterministic, token-budgeted
`hunch.landscape-fragment/1` with exact resources, relationships, review/discovery provenance,
currentness and a content-addressed `hdr_*` receipt. The exported validator recomputes the native
receipt and fragment hashes and rejects altered scope, ranks, selections, omissions, evidence or
budget accounting. It also proves a unique one-to-one mapping from every landscape record to its
exact delivery rank, reason, provenance status and token charge. CLI and MCP review/adopt surfaces
use the same contract.

This release candidate is the first package version that Hunch Memory can feature-detect for the
reviewed landscape transport. Hunch still owns durable reviewed structure; Memory only transports
one authenticated store's native envelope; ORC/Nuryel validates and freezes it before use. No layer
may turn discovery candidates or provider prose into authority.

## 1.19.0 — 2026-08-26

### The release evidence is visible where people install

The GitHub and npm README now put the preregistered correction-search results near the install path:
changed-declaration coverage moved from 3/12 to 6/12, correct-file coverage from 8/12 to 10/12,
and the progressive plan retained the same five hits while inspecting 41.9% fewer declarations.
The copy keeps the evidence boundary explicit: these are narrow transfer results, evidence remains
annotation-only, and Hunch does not claim universal 2× accuracy or an exact correction owner.

The public site now carries the same measured release card, the stable installation path, and
localized v1.19 release/changelog surfaces. Version 1.19.0 promotes the tested rc.1 implementation
to npm's `latest` channel without changing its frozen algorithms or experiment receipts.

## 1.19.0-rc.1 — 2026-08-25

### Evidence-bounded correction search

`hunch shortlist` now preserves its flat top five while adding repository-adaptive correction-stage
ranking, file-anchored semantic declaration families, and a bounded progressive inspection queue.
On a preregistered 12-case transfer, the supplemental cluster view found 6/12 changed declarations
versus 3/12 for the flat shortlist (+25 percentage points) and raised correct-file coverage from
8/12 to 10/12. On a separate 12-case transfer, the progressive queue retained all 5 full-cluster
hits with zero losses while reducing mean inspection from 18.9 declarations to 11 (41.9% less).

`hunch evidence-map` compiles authenticated red/green probe, execution, and intervention receipts
into a read-only map. Fresh transfers did not establish execution or intervention influence as a
reliable exact-owner signal, so evidence remains annotation-only: it cannot reorder the shortlist,
and exact-owner and per-case confidence output remain disabled. The preregistrations, frozen
predictions, positive receipts, and rejected follow-ups are retained under `bench/external/results`.

### Reasoning that must meet evidence

Delivery now abstains from low-confidence or task-irrelevant memory and emits at most two testable
hypotheses. The agent pipeline can compile bounded executable obligations across runtime, static,
serialization, and compatibility contracts, normalize tool outcomes, require a real pre-edit
baseline, and track proof closure after edits. These controls fail open when no valid proof plan is
provided and do not turn advisory memory into blocking authority.

## 1.18.1 — 2026-08-22

### Deprecated ADRs no longer invent successors

`hunch import-adr` now distinguishes a bare `deprecated` lifecycle from an explicit replacement.
A named successor still closes the decision window; without one, Hunch keeps the imported record
visible as advisory accepted memory, preserves the raw lifecycle in provenance, and emits a warning
asking for an explicit successor or rejection instead of silently fabricating history.

## 1.18.0 — 2026-08-22

### YAML and Helm enter the graph

YAML anchors are now symbols and aliases are reference edges, so configuration dependencies
participate in blast radius without pretending to be function calls. Helm helper definitions and
`include` / `template` uses are extracted only inside the nearest `Chart.yaml` scope; duplicate
names in separate charts and unrelated languages do not fabricate edges. `.tpl` files and
Helm/Jinja-templated YAML remain indexable before rendering, while invalid ordinary YAML still
fails closed and GitHub Actions `${{ }}` expressions are not mistaken for Helm syntax.

The merge also fixes two graph-integrity seams surfaced by YAML: root-level files now belong to an
exact-file component instead of a repository-wide `./**` glob, and call attribution keys on a
symbol's stable array position so overlapping synthetic YAML/Helm symbols cannot collapse at byte
zero. YAML and Helm support was reconciled with the current Go,
HLG, and schema-generation contracts before release.

### A repository becomes a versioned landscape fragment

The Engineering Landscape Graph begins as an additive view over the existing source of truth.
Stable kind-qualified resource IDs, directional relationship IDs, lifecycle, credential-free
locators, provenance/currentness, forward migration, and rebuildable SQLite projections now have
an executable contract. The first bounded discovery slice reads an exact Git revision and emits
reviewable package/workspace and canonical Git-remote candidates with field-level evidence; it
does not write authority, retain credentials or local paths, or make Hunch an orchestrator.

Retrieval benchmark floors now run against a disposable fresh graph, publication vocabulary caches
are store-scoped, and effective private/team memory routing is explicit in diagnostics. These close
silent-regression and cross-repository contamination paths without changing enforcement authority.

## 1.17.0 — 2026-08-18

### The projection notices when it rots

Exported ADR corpora can now adopt a content-hash manifest and participate in normal drift and
healing. Hunch distinguishes a decision that moved (`madr-stale`), a generated file changed by a
human (`madr-edited`), and an artifact whose public decision disappeared (`madr-orphan`), with a
separate repair path for each. Adopted corpora refresh during post-commit sync, and edit protection
is keyed by content so renumbering cannot erase a hand edit.

Retrieval also gives recorded intent a bounded ranking prior over code symbols that only share the
query vocabulary. The prior improved the curated Recall@10 result from 70% to 90% and remains
reversible with `HUNCH_MEMORY_PRIOR_SHIFT=0`.

## 1.16.0 — 2026-08-18

### The MADR bridge

`hunch import-adr` deterministically imports MADR and Nygard corpora into the graph, preserving
accepted, superseded, and rejected semantics without duplicating records on rerun. `hunch
export-adr` emits a standard, regenerable MADR projection with Backstage metadata, refuses to
overwrite a hand-written corpus, and excludes private-overlay records. The graph remains the source
of truth.

## 1.15.0 — 2026-08-18

### Go support

Go repositories now enter the same symbol and dependency graph as TypeScript and Python through the
language registry. Structs, interfaces, type specifications, aliases, imports, and package-qualified
calls are indexed conservatively: module paths resolve exact package directories, standard-library
calls are filtered, and ambiguous edges are not invented. Prebuilt grammar support ships across the
supported platform matrix.

## 1.14.0 — 2026-08-18

### Context arrives with its graph neighborhood

Context delivery can walk a bounded, deterministic graph neighborhood with depth decay, node and
token caps, and external-hub exclusion. This raised the curated Recall@10 result from 81.8% to
90.9% without changing the response contract. The release also excludes retired constraints from
grounding, resolves MCP auto-commit roots per call, and fixes unstaged-only release-gate drift.

## 1.13.1 — 2026-08-15

### MCP delivery receipts arrive as structured data

`hunch_context` now advertises an MCP output schema and returns the canonical delivery envelope in
`structuredContent` while preserving the existing text response for older clients. Orchestrators
can consume exact delivered and omitted record IDs, rank, delivery reason, provenance/currentness,
token cost, budget use and blocking overflow without parsing prose.

Every record actually returned by MCP is also appended to the same machine-local served ledger used
by agent hooks. Budget-omitted or stale records are never receipted, and receipt persistence remains
best-effort so telemetry failure cannot block context delivery.

## 1.13.0 — 2026-08-13

### Truthful, provenance-checked delivery envelopes

CLI, MCP, and edit-hook context now share a deterministic ranked headline envelope. It checks
record anchors and decision-commit reachability, withholds definitively stale records, packs to the
requested context budget, and returns the exact delivered IDs used by the machine-local receipt
ledger. Active blocking constraints are never silently discarded when a requested budget is too
small; the envelope reports that exceptional overflow explicitly.

Edit-hook decision, documentation, and retired-code grounding now competes inside that same hard
budget instead of overflowing after packing. Delivery receipts add rank, delivery reason,
provenance/currentness status, and estimated token cost, with an additive migration for existing
machine-local ledgers and the fields available from `hunch served --json`.

## 1.12.2 — 2026-08-12

### Grounding that reliably reaches Windows agents

Generated hook commands now execute correctly under PowerShell, cmd, and sh, and rerunning
`hunch init` replaces the broken form instead of installing a duplicate. Architectural Conformance
also tolerates the exact tagged-template escape shape that TypeScript accepts but the underlying
grammar rejects, without weakening fail-closed handling for real syntax errors.

The release gate now includes public-only memory drift, so it verifies the same graph and grounding
a fresh contributor clone receives. See the [complete release history](https://hunch-pi.vercel.app/changelog)
for v1.12.1 delivery receipts and v1.12.0 delegation/compaction coverage.

## 1.9.0 — 2026-07-22

### One living engineering memory for the whole team

Hunch can now connect a codebase to a dedicated private Git repository that holds the team's
decisions, corrections, constraints, policies, and proofs. Commit the generated
`.hunch/team.json` pointer once; a fresh clone running `hunch init` validates and connects its own
ignored local memory clone, and connected MCP sessions refresh at tool-request boundaries.

Shared captures commit and synchronize automatically by default. Concurrent structured records
merge deterministically, public-only checks exclude the shared graph, and strict checks refuse to
pass on a stale or unverified team route. Corrections can be upgraded into proof-backed proposals,
but those correction proposals remain mechanically non-activatable until source-currentness safety
lands. Other policy types still gain no authority unless a human explicitly accepts them.

Release artifacts now hold the same line. The package and VS Code extension are tested before any
publisher receives credentials, the exact tested bytes are carried forward unchanged, and the
registries are checked after publication. npm releases prove the tagged source across supported
runtimes and Windows/macOS Matrix safety; VS Code v0.17.2 publishes the same VSIX to the Visual
Studio Marketplace and Open VSX.

To move an existing code repository's public Hunch records into the shared store, use
`hunch shared --repo <separate-private-memory-repo> --migrate`. Omit `--migrate` for a new setup.
Upgrade with `npm i -g @davesheffer/hunch@1.9.0`; the documented rollback keeps the memory
repository intact while disabling enforcement and automatic publication before pinning a previous
package version.

The complete release history remains available on the
[Hunch changelog](https://hunch-pi.vercel.app/changelog).
