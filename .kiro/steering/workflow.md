---
inclusion: always
---

# Workflow rules

1. To read, list or search files, use your built-in file read and search tools. Do not use PowerShell scripts (Get-Content, Get-ChildItem, Select-String) for this.
2. To check an external API, use your web fetch tool and read the result directly instead of saving it to a temp file and parsing it with a script.
3. Only use the terminal for: npm, npx, node, and git status, git diff, git add, git log.
4. Never run git push, git reset, or delete commands without asking me first.