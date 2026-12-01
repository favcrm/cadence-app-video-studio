---
name: hyperframes-template
description: Select and populate a brand-aware HyperFrames motion template in Video Studio for product launches, listicles, or Social Radar recaps.
---

# HyperFrames Template Selector

Use this skill when the user wants clean motion-graphics scenes (kinetic typography, price/spec cards, before/after ads, or radar recaps) without heavy manual timeline editing.

## Guidelines

1. Match format to channel:
   - `9:16` (`1080x1920`) for Instagram Reels / Shorts (`caption_pos: "safe"`).
   - `1:1` (`1080x1080`) for Meta/IG Feed Ads.
   - `16:9` (`1920x1080`) for YouTube / Explainer recaps.
2. Ground all colors, watermarks, and copy in `brands.show` (the Workspace Brand Kit visual palette, brand voice, and guardrails).
3. Populate `video_projects` (`engine: "HyperFrames"` or `"Seedance 2.5 + HyperFrames"`) + `video_scenes` via `records.batch`, then call `canvas_open` (`app: "video-studio"`, `view: "project"`, `params: { id }`).
