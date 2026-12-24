import { test } from "node:test";
import assert from "node:assert/strict";
import { isReadOnlyCommand } from "../src/core/readOnlyCommand.js";

test("read-only command: commands that only look", () => {
  for (const c of ["ls", "ls -la src | head -5", "cat a.ts; echo ---; cat b.ts", "cd app && git status --short", "git diff --stat 2>/dev/null", "git -C ../x log --oneline -5", "git --no-pager show HEAD:a.ts",
    "git log --format=\"%h %s\" -3", "grep -rn \"a > b\" src 2>&1 | wc -l", "rg -n 'foo|bar' src", "find . -name \"*.ts\" -type f | sort -u", "sed -n '1,40p' src/a.ts", "sed -n 5p a.ts 2>/dev/null", "cat a &>/dev/null || true", "echo \"$HOME\" >&2", "cat a.ts\nls"]) assert.equal(isReadOnlyCommand(c), true, c);
});

test("read-only command: anything that may write is measured", () => {
  for (const c of ["", "npm test", "rm a", "ls > a", "ls >> a", "echo x >a 2>&1", "ls | tee a", "ls && rm a", "ls\nrm a", "ls & rm a", "echo \"$(rm a)\"", "echo `rm a`", "cat <(rm a)", "(rm a)", "{ rm a; }", "cat <<EOF\nx\nEOF",
    "sed -i s/a/b/ f", "sed -n 'w out' a", "sed -n 1p a -i", "sed -n '1p;w x' a", "find . -delete", "find . \"-delete\"", "find . -de\"lete\"", "find . -exec rm {} +", "find . $X", "sort -o a a", "sort -ro a a", "sort --output=a a", "rg --pre ./x a", "git checkout a", "git diff --output=a", "git -c alias.x=y x", "git stash", "git branch x",
    "X=1 ls", "\\ls", "\"rm\" a", "'l's a", "xargs rm", "ls() { rm a; }", "python3 -c 'x'", "cat a >\"b\"", "echo ${x:=1}", "echo $'a'"]) assert.equal(isReadOnlyCommand(c), false, c);
});
