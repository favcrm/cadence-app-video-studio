# Storyboard format

Produce exactly the fields shown below: no identifiers, asset references, paths, costs, provider options, or renderer fields. The contract is `video-storyboard/v1`. The aspect is one of `9:16`, `16:9`, and `1:1`. The project title is nonempty after trimming and at most 160 characters. Supply 1–12 scenes in playback order; for the brief, use 3–5. Each scene title is nonempty after trimming and at most 120 characters. Prompt, hook, and caption are strings of at most 1200, 48, and 120 characters respectively; the brief's hook and caption limits are stricter. Strings cannot contain control characters. Durations are integer deciseconds from 15 through 100 in increments of 5. The entire pasted input, including any fence, is at most 8 KiB in UTF-8.

Example (synthetic):

```json
{
  "contract": "video-storyboard/v1",
  "title": "週末茶時光",
  "aspect": "9:16",
  "scenes": [
    {"title":"開場", "prompt":"茶杯在晨光中出現，柔和動態文字。", "hook":"慢下來，喝杯茶", "caption":"留一點時間給自己", "duration_ds":30},
    {"title":"沖泡", "prompt":"近鏡拍攝熱水注入茶杯。", "hook":"", "caption":"享受沖泡的片刻", "duration_ds":35},
    {"title":"結尾", "prompt":"簡潔文字卡和茶杯靜物。", "hook":"", "caption":"週末見", "duration_ds":25}
  ]
}
```
