# refine --check

`refine --check <nr…> --result <file>` (one session for the whole set) is read-only. For every PBI or Bug run `SKILL.md` `## Reading an issue` and check it against its list in `references/ready.md`, which says what is a gap and what a hint. Ask nothing; change no body, label or comment; add no line; create no issue; never run `ready-mark.mts set`. The caller sets the labels and comments.

Write `<file>` as `{"items":[{"number":<nr>,"ready":true|false,"questions":["…"]}]}`, one item per number, `questions` empty when ready; one decision per question (facts the code answers are looked up). An item with a hint also has `"hints":["…"]`, one without has no `hints`; a hint does not change `ready` and is no question. Large set: one subagent per PBI, merge the answers.
