Get agent alerts in a private Telegram bot chat and reply from the iOS lock screen. A reply goes into the thread the alert came from.

## Setup

1. Create a bot with @BotFather and copy its token.
2. `bb plugin config telegram-reply set botToken <token>` (stored as a secret, never printed).
3. `bb telegram-reply pair` prints `Send /start <code> to @<botusername>`. The code is single use and expires after 10 minutes; five wrong guesses invalidate it.
4. Send that message to the bot from your private chat. The bot answers "Paired".

Only one chat can be paired. Updates from any other chat or user are ignored. `bb telegram-reply unpair` clears the pairing; changing the token also clears it.

## Alerts

Each alert starts with the thread title, then a preview. Questions and approvals include buttons where the choice fits a button. Events arriving together for one thread within about 2 seconds are combined, with questions taking priority. Main threads, side chats, and other hidden threads all send alerts. Muted, read-state-suppressed, archived, and deleted threads are skipped. When the push-notifications plugin is running, its per-thread level also applies: muted threads are skipped and input-only threads skip finished turns.

## Replying

- Reply to an alert for a pending question or approval: the text answers it.
- Reply to any other alert, or to an alert whose question was already answered: the text is sent to the thread as a user message.
- Tap a button: the choice is submitted and the message is edited to show the outcome.
- Send a plain message (for example from the iOS notification banner, which shows no bot buttons and does not mark the text as a reply): it answers the newest alert whose question or approval is still pending, else it goes to the newest alert's thread. A number such as `1` picks that option, and `yes` or `no` approves or denies.
- A message starting with `/`, or any message before the first alert, gets a help reply. Every successful send is confirmed with "Sent to <thread title>", and an answered question's alert loses its buttons.

Alert-to-thread mappings are kept for 7 days.

## Settings

- `botToken` (secret): BotFather token.
- `enabled`: send alerts and poll for replies. Default: true.
- `notifyFinished`: also alert when a turn finishes. When off, only questions, approvals, and errors are sent. Default: true.

## CLI

- `bb telegram-reply status [--json]`: enabled, token set, bot username, paired, polling state, last error.
- `bb telegram-reply pair [--json]`: mint a pairing code.
- `bb telegram-reply unpair [--json]`: forget the paired chat.
- `bb telegram-reply test [--json]`: send a test message to the paired chat.

Polling stops on an invalid token (`unauthorized`) or when another consumer polls the same bot (`conflict`); fix the cause and change a setting or reload the plugin to resume. Network errors back off and retry.
