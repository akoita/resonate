# Vision Sprint 63

A DJ you can talk to: a listener can steer the AI DJ in their own words, ask about what is playing and get answers from Resonate's own data with their sources, and see the rules the DJ follows.

- **One selection path:** the AI DJ runs on one model runtime with the deterministic fallback; the extra runtime adapters are retired.
- **Steer in a sentence:** "slower", "fewer vocals" or "more like this artist" changes the session that is playing, shown as a chip you can remove, with undo.
- **About this track:** credits, release, measured features, the pick reason and next actions, each with its source, and "not known yet" where Resonate has no data.
- **Ask the DJ:** one box to start, steer, ask, save a playlist or remember a taste, with a rules fallback when the model is off and a daily limit.
- **How your DJ picks:** the DJ's rules in plain words, one tap from the AI DJ page.
- **Quality numbers:** steer success, Ask the DJ use and grounding on the quality dashboard.
- **Voice input:** optional, through the browser's own speech recognition.
- **Catalog genre coverage:** the share of the catalog the DJ can place in a genre family, which answers when to revisit retrieval from audio. The first reading did not meet the trigger.

Application milestone: [#62](https://github.com/akoita/resonate/milestone/62). All eight items shipped. This is a changelog for the milestone, not a software version or deployment event.

## Shipped work

- [#2754](https://github.com/akoita/resonate/issues/2754): one production selection path.
- [#2772](https://github.com/akoita/resonate/issues/2772): steer a live session in a sentence.
- [#2771](https://github.com/akoita/resonate/issues/2771): About this track from sourced facts.
- [#2773](https://github.com/akoita/resonate/issues/2773): Ask the DJ.
- [#2775](https://github.com/akoita/resonate/issues/2775): How your DJ picks.
- [#2776](https://github.com/akoita/resonate/issues/2776): steer and Ask the DJ numbers on the quality dashboard.
- [#2774](https://github.com/akoita/resonate/issues/2774): voice input for Ask the DJ.
- [#2777](https://github.com/akoita/resonate/issues/2777): catalog genre coverage report and first reading.

## Merged pull requests

[#2778](https://github.com/akoita/resonate/pull/2778), [#2779](https://github.com/akoita/resonate/pull/2779), [#2783](https://github.com/akoita/resonate/pull/2783), [#2784](https://github.com/akoita/resonate/pull/2784), [#2785](https://github.com/akoita/resonate/pull/2785), [#2786](https://github.com/akoita/resonate/pull/2786), [#2787](https://github.com/akoita/resonate/pull/2787), [#2788](https://github.com/akoita/resonate/pull/2788), [#2789](https://github.com/akoita/resonate/pull/2789), and the closure pull request.

## Carry-over and owner decisions

- None. The next milestone is [Vision Sprint 64: Artists inside the DJ](../2026-12-01-vision-sprint-64-artists-inside-the-dj.md) (milestone 63).
