---
name: telegram-reply
description: "Set up or diagnose Telegram alerts and lock-screen replies with bb telegram-reply."
---

# Telegram reply

Use `bb telegram-reply status --json` to check the token, pairing, and polling state before changing anything. Use `bb telegram-reply --help` for commands.

- `pair` prints a one-time code to send to the bot as `/start <code>`; `unpair` clears the paired chat; `test` sends a test message.
- The bot token is set by the user with `bb plugin config telegram-reply set botToken <token>`. Never print, log, or paste the token, and do not pass it in chat.
- `status` reporting `unauthorized` means the token is wrong; `conflict` means another process polls the same bot.
- Do not pair or unpair unless the task asks for it.
