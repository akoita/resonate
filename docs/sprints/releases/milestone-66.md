# Vision Sprint 67

A model agents can read: an assistant connected to Resonate now names the right artist on every answer, is checked against what listeners actually ask, and can read what Resonate's values mean.

- **One credited artist everywhere:** search, playlists, Resonance, playback, reports, storefront and About this track name the artist a track is by, never the account that uploaded it. A repository-wide test fails when new code reads the account's name directly.
- **Assistant scenario suite:** listener requests, in their own words, each tied to the automated test that proves it, with a parity table by surface. A real-endpoint suite runs them through the MCP server in CI. Requests that don't work yet are listed as gaps and tracked.
- **Published vocabulary:** what each release and track status, rights route, visibility and artist choice for agents means, readable by assistants without sign-in and documented for contributors. Release edits now refuse unknown statuses.
- **About this track:** answers only for releases a listener can open.

Application milestone: [#66](https://github.com/akoita/resonate/milestone/66). All three items shipped. This is a changelog for the milestone, not a software version or deployment event.

## Shipped work

- [#2849](https://github.com/akoita/resonate/issues/2849): one credited artist on every surface, with a guard.
- [#2850](https://github.com/akoita/resonate/issues/2850): the assistant scenario suite.
- [#2851](https://github.com/akoita/resonate/issues/2851): published meanings for model values, readable by assistants.

## Merged pull requests

[#2852](https://github.com/akoita/resonate/pull/2852) (plan and #2849), [#2854](https://github.com/akoita/resonate/pull/2854), and [#2857](https://github.com/akoita/resonate/pull/2857), which also closes the sprint.

## Carry-over

- Requests listed as gaps in the scenario suite (mood search, year in review, listening stats, artist page, now playing) are tracked in [#2853](https://github.com/akoita/resonate/issues/2853).
