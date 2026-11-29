---
title: Ask about words
emoji: 🎹
colorFrom: green
colorTo: yellow
sdk: static
app_file: index.html
pinned: false
models:
  - actuallywolverine/toney-soprano
short_description: Ask a 23 MB word model questions, right in your browser
---

# Ask about words

A playground for [Toney Soprano](https://huggingface.co/actuallywolverine/toney-soprano), a small calibrated scorer
for questions about words. Give it a state, a question and some options: it returns a probability for each, and
spreads them out when there's no right answer.

The model runs in your browser with onnxruntime-web, so nothing you type leaves your device. The page is built from
`space/` in the [Semantic Keyboard](https://github.com/justinleeirizarry/semantic-keyboard) repository, which plays the same
model with a melody.
