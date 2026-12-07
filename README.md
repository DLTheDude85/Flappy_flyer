# Flappy Flyer

> Tap, click or press Space to flap through the gates without touching a pillar.

![Flappy Flyer screenshot](screenshot.webp)

**Play it live:** <https://devinleetech.com/games/flappy-flyer/index.html>  
Part of my [browser games collection](https://devinleetech.com/games.html) · Category: Arcade action · Build level: Intermediate

## How to play

- Tap, click or press **Space** to flap. Gravity pulls you down all the time.
- Fly through the gap between each pair of pillars to score a point.
- Touch a pillar or the ground and the run is over.

| Difficulty | Gap size | Scroll speed |
|---|---|---|
| Easy | 180 | 130 |
| Normal | 155 | 150 |
| Hard | 135 | 175 |

## Features

- Three difficulties
- Best score per difficulty, runs and gates-passed stats
- One-button play that suits phones and keyboards
- Night-sky look

## What I built and what it shows

- Wrote the gravity-and-flap physics with a fixed time step so it feels the same on every device.
- Generated an endless stream of gates and recycled them as they leave the screen.
- Made a single input (tap / click / Space) drive the whole game.
- On a laptop or desktop the menus and buttons move into one side column so the play area can use most of the screen; on a phone held upright everything stacks.

## Tech

Everything is drawn in code on an HTML5 `<canvas>` with a fixed logical size that is scaled to the screen, so the same game logic works on a phone and on a big monitor. There are no image or sound files: the art is drawn with canvas commands and the sounds are generated with the Web Audio API. It is a static site: no server, no build step and no external libraries, so it runs from any static host (I use GitHub and Cloudflare Pages).

## Files

```text
index.html  Page layout
style.css   All styling
script.js   Physics, gates, drawing, input, scoreboard
```

## Run it on your own computer

Open `index.html` in a browser. Nothing else is needed. (Optional: run `python3 -m http.server 8000` in this folder and open <http://localhost:8000/index.html>.)

## Customising

The `DIFFS` table (gap, speed and spacing) at the top of `script.js`. Each file starts with comments explaining how it is organised.

## Saved data

Preferences and the scoreboard, in `localStorage`. If the browser blocks storage (for example in private mode) the game still works, it just won't remember anything.

## Notes

- The **Back to Games** link in `index.html` points to `../../games.html`, the Games page of my website. If you run this folder on its own, change or remove that link.
- Works with mouse, touch and keyboard where the game allows it, on both phones and desktops.
