# Attachments

Read this file when a project or task needs files or image references.

## Choose the owner

A task key adds a file to the task. A comment ID adds a file to that comment.
`--project <prefix>` instead of a positional adds a file to the project, for
material that covers the whole project, such as specs and mockups:

```sh
bb tomato attachment add --project ABC --file ./spec.pdf
bb tomato attachment list --project ABC
```

For a comment attachment, create the comment as JSON and use its ID:

```sh
comment_id=$(
  bb tomato comment ABC-12 \
    --body "Screenshot of the failing step." \
    --json | jq -r '.comment.id'
)
bb tomato attachment add "$comment_id" --file ./screenshot.png
bb tomato attachment add "$comment_id" --file ./trace.log
```

Use JSON output when another command needs returned attachment data.

## Add and remove files

Use repeatable `--attach <path>` with `bb tomato create` for initial files.

List IDs with `bb tomato attachment list <key>` (the task and its comments)
or `bb tomato attachment list --project <prefix>`. Remove a file with
`bb tomato attachment remove <attachment-id>`.

The remove command deletes the row and the stored file. It rejects a file
referenced by its task or project description unless `--remove-references`
confirms description cleanup.

## Files inside descriptions

Files live inside the project or task description Markdown. A dropped or
pasted image shows inline as `![caption](download-url)`; any other file shows
as a file link `[caption](download-url)`. The caption is the alt or link text.
The paperclip button inserts the file at the caret.

A dispatch prompt lists each attachment by name and ID. For a file referenced
in the description it also shows the caption and the nearest heading above it,
and for text files the first line of the file. A file the description does not
reference (for example a comment attachment) is listed by name only. Agents use
this to decide which files to fetch.

A file removed from the description text stays stored; find it with
`bb tomato attachment list`.

## Replace generic captions

When you open an image or file whose caption is generic (a file name such as
`Screenshot 2026-12-09 at 10.12.png`, `image.png`, or `notes.md`), replace
that caption in the description with a short real caption. Change only that
caption text and nothing else in the description.

For a task:

```sh
bb tomato show ABC-12 --json | jq -r '.task.description' > "$TMPDIR/desc.md"
# edit only the caption text in $TMPDIR/desc.md
bb tomato update ABC-12 --description-file "$TMPDIR/desc.md"
```

For a project (`project update` has no file flag, so pass the text):

```sh
bb tomato project show ABC --json | jq -r '.project.description' > "$TMPDIR/desc.md"
# edit only the caption text in $TMPDIR/desc.md
bb tomato project update ABC --description "$(cat "$TMPDIR/desc.md")"
```

Keep the download URL unchanged.

## Select a machine

The invoking machine owns `--file`, `--attach`, `--out`, `--description-file`,
and `--body-file` paths. In a thread, this is the thread machine.

Outside a thread, these paths use the server machine. Use
`--machine <id-or-name>` for another enrolled machine.
