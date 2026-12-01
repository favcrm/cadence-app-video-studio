---
title: "Video storyboard brief: {{topic}}"
goal: "One brand-safe plain-text multi-scene short-form video storyboard brief grounded in pasted offer and format constraints"
label: New video storyboard brief
inputs:
  topic: { ask: "Product, offer, or topic for the short video", example: "Autumn Cold Brew Bottle 250ml Launch" }
  format: { ask: "Aspect ratio, duration target, and language", example: "9:16 Reels, 15s (4 scenes), zh-HK captions" }
  writer: { ask: "Registered writer in the owner PM group" }
---

One text-only multi-scene video storyboard brief for a person to review in Video Studio.
No step reads external URLs, triggers paid generation, or publishes media externally.

## Draft storyboard brief: {{topic}}
agent: {{writer}}
size: S
action: local.text.produce

Draft one plain-text 3-to-5-scene storyboard brief using only the quoted topic and format constraints:
TOPIC: {{topic}}
FORMAT: {{format}}

Follow `rubrics/video-brand-policy.md`: keep the Scene 1 hook concise (at most 40 characters)
and captions scannable (at most 90 characters per scene), suggest whether each scene fits
HyperFrames motion graphics or cinematic B-roll, include decisecond durations (`duration_ds`),
and avoid unverified superlatives or invented metrics. Do not claim any video was rendered or published.

Return only the brief as one text/plain artifact through the authenticated
local run result envelope in the kickoff. At most 1,800 Unicode characters.
No fetching URLs, files or records, and no platform calls.

### Acceptance
- [ ] one bounded plain-text 3-to-5-scene storyboard brief
- [ ] exact topic facts preserved with Scene 1 hook <= 40 chars and captions <= 90 chars
- [ ] no unverified superlatives and no claim of live render or publish
