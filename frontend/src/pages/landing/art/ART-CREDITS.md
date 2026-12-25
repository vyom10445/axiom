# Art credits

Downloaded on 2026-12-25 from Wikimedia Commons; checksums matched the ones Commons publishes. Not legal advice.

| | The Creation of Adam | Melencolia I |
|---|---|---|
| Artist, date | Michelangelo, c. 1511–12, fresco | Albrecht Dürer, 1514, engraving |
| Where | Sistine Chapel, Vatican | The Metropolitan Museum of Art, object 336228. Harris Brisbane Dick Fund, 1943 |
| Photograph | Jörg Bittner Unna, 16 August 2011 | The Metropolitan Museum of Art (DP820348) |
| Source | https://commons.wikimedia.org/wiki/File:%27Adam%27s_Creation_Sistine_Chapel_ceiling%27_by_Michelangelo_JBU33cut.jpg | https://commons.wikimedia.org/wiki/File:Melencolia_I_MET_DP820348.jpg and https://www.metmuseum.org/art/collection/search/336228 |
| Licence | Public domain (PD-Art, PD-old-100-expired). No attribution required; credited anyway | CC0 on Commons; the Met marks the object public domain |
| Original | 4492 × 2000, `originals/creation-of-adam-jbu33.jpg` | 2820 × 3561, `originals/melencolia-i.jpg` |
| Used in | Hero, final call to action | Run history |
| Files | `web/hand-adam-*`, `web/hand-god-*` | `web/melencolia-i-*` |

The first version used a photograph of the whole ceiling, where the arms were small and soft. A 14,090 px file on Commons (*A Criação de Adão*) was rejected: it is an AI enlargement, with invented lines and texture.

PD-Art rests on the view that a faithful photograph of an old flat artwork gets no new copyright. That holds in the US, but not in every country.

## What was changed

Only crops, transparency masks, tone curves, noise reduction and downsampling. Nothing was generated, repainted, retouched or enlarged in the exported files.

- **Hands:** two layers cut along the painted outline, edges softened, the arms fading out before the shoulders. Contrast raised, blacks set to `#0B0A09`, saturation down 32%, highlights warmed. The camera's grain is reduced with a standard filter that averages similar pixels (OpenCV non-local means), mixed with a quarter of the untouched photograph. Orientation kept: Adam on the left. `web/hands-layout.json` holds their original positions, where the fingers don't touch.
- **Melencolia I:** cropped to the figure, compass and polyhedron. Its darks go to `#0B0A09` and its paper to ivory `#EDE6D8`; all four edges fade.

To rebuild: `tools/hands.py <original> <workdir>`, then `tools/export.py <art dir> <workdir>` (needs pillow, numpy, opencv-python-headless).
