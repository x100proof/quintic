# Quintic: polynomial roots viewer

An interactive viewer for the roots of complex polynomials. It was inspired by
2swap's video [*Mystery of the Quintic*](https://www.youtube.com/watch?v=9HIy5dJE-zQ).

It has two modes:

- **Roots**: a domain-coloring plot of `p(z)`. Each point of the complex plane is
  colored by the value of `p` there: hue = arg p(z), and brightness falls off with
  |p(z)|, so roots glow white. You can drag the numbered **roots** and the
  coefficients follow, or drag a lettered **coefficient** and the roots follow.
  Roots are tracked continuously, so if you loop a coefficient around and back you
  can watch the roots come home permuted. Every root and coefficient leaves a
  **ghost** at its fixed position. Drag a handle back near its ghost and it snaps
  exactly home. *Fix roots/coefficients* moves the ghosts to the current
  positions. The panel shows the permutation that takes the roots onto their
  ghosts in cycle notation, so you can try the commutator tricks from the video.
  Trails show where things have been: solid colored lines for roots, white dashed
  lines for coefficients.
  While you drag a coefficient, ✕ marks show its **bad spots**: the values at
  which two roots collide (for the constant term, where p'(z) = 0). Each ✕ is
  labelled with the two roots that would collide if the coefficient went straight
  there, and looping once round it swaps them. Only which ✕s a loop goes round,
  and in what order, decides the permutation. *Bad spots for d* keeps the constant
  term's spots on screen.
  **Shift-click** roots to put them in a cycle group (selection order = cycle
  order). Dragging any grouped root moves the whole group along arcs around its
  centre: each root heads for the next one's position, the direction you drag
  sets the way round, and landing one root lands them all. The group's sum, and
  therefore coefficient *b*, is held fixed throughout, and the drag keeps
  cycling as long as you keep going round. While you drag, the dragged root's next landing
  spot glows and a dotted arc previews the way there. *Random roots* and *Random coefficients*
  generate a fresh polynomial either way round.
- **Fractal**: the roots of *every* polynomial of degree *n* whose coefficients come
  from a small set of allowed values (±1 by default, as in Littlewood
  polynomials, whose roots form the *Littlewood fractal*), drawn as a log-density heatmap. You can drag the allowed values
  around the plane, use 2–5 of them, and go up to degree 24. When the number of
  combinations exceeds the root budget, a uniform random sample is drawn instead.

The full state lives in the URL hash, so *Copy link* shares the exact
configuration. *Export PNG* saves the view at 1×, 2× or 4× resolution.

## How it works

- `src/solver.ts`: Aberth–Ehrlich root finding. While you drag, roots follow the
  coefficients through small warm-started steps, which keeps their labels
  continuous.
- `src/fractal.worker.ts`: a pool of Web Workers enumerates the coefficient
  combinations (in a scrambled order, so partial results already look like the
  whole fractal) and streams roots back.
- `src/gl.ts`: WebGL2. The domain coloring is a fragment shader. The fractal
  splats points additively into a float texture, finds the maximum density with a
  reduction chain, and maps log-density through a perceptual colormap.

It needs a browser with WebGL2 (any current desktop or mobile browser).

## Develop

```sh
npm install
npm run dev      # local dev server
npm test         # solver unit tests (Node 22+)
npm run build    # static site in dist/
```

## Deploy

`npm run build` produces a fully static site in `dist/`. It makes no network
requests and uses relative asset paths, so it can be served from any path on any
static host, for example GitHub Pages, Netlify, Cloudflare Pages, S3, or a plain
web server:

```nginx
server {
    server_name roots.example.com;
    root /var/www/quintic;   # contents of dist/
    location / { try_files $uri $uri/ =404; }
}
```

The hashed files under `assets/` can be cached forever. Serve `index.html` with
`Cache-Control: no-cache`.

## License

MIT
