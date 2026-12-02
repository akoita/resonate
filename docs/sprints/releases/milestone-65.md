# Vision Sprint 66

Resonate as a plugin: a listener adds Resonate to Claude or Codex from one plugin that carries the server, a listening skill and the agent rules. People who work with an assistant can start a focus session that plays on their own Resonate, and artists say how agents may use their music.

- **Paying tools on their own endpoint:** producer tools that can charge live on a separate, unlisted endpoint; the listener endpoint keeps free tools only.
- **Ready for directory review:** every tool has a title, clear hints, a structured result and a description that names its permission, checked by a test.
- **One plugin for Claude and Codex:** a public plugin with both manifests, the Resonate server and a listening skill, published in its own repository.
- **Focus sessions:** an assistant starts a session of a chosen length, with or without vocals and at a chosen energy. It plays on the listener's own Resonate after one confirmation there, never repeats an artist back to back, and a banner above the player shows the time left with Stop. Refused assistant calls now show in the admin numbers.
- **Artist choices for agents:** Settings → Artist gains "Agents and my music": focus sessions (on by default), licensing search (requests only) and AI use (never by default). Every agent can read the choices on About this track.
- **Optional focus hooks:** a focus skill, and an opt-in Claude Code hook that ends a focus session when the coding session ends.

Application milestone: [#65](https://github.com/akoita/resonate/milestone/65). All six items shipped. This is a changelog for the milestone, not a software version or deployment event.

## Shipped work

- [#2821](https://github.com/akoita/resonate/issues/2821): paying producer tools on their own endpoint.
- [#2822](https://github.com/akoita/resonate/issues/2822): a server ready for directory review.
- [#2823](https://github.com/akoita/resonate/issues/2823): the Resonate plugin for Claude and Codex, with a listening skill.
- [#2824](https://github.com/akoita/resonate/issues/2824): focus sessions started from an assistant.
- [#2825](https://github.com/akoita/resonate/issues/2825): the focus skill and optional focus hooks.
- [#2826](https://github.com/akoita/resonate/issues/2826): artist choices for agents.

## Merged pull requests

[#2827](https://github.com/akoita/resonate/pull/2827) (plan and #2821), [#2828](https://github.com/akoita/resonate/pull/2828), [#2829](https://github.com/akoita/resonate/pull/2829), and [#2831](https://github.com/akoita/resonate/pull/2831), which also closes the sprint. In the plugin repository: [resonate-plugin#1](https://github.com/akoita/resonate-plugin/pull/1) and [resonate-plugin#2](https://github.com/akoita/resonate-plugin/pull/2).

## Carry-over and owner decisions

- Directory listings wait until production opens.
- The plugin has been checked against its validator; a full run in Codex and of the focus hook against a signed-in server is a follow-up check, not new work.
