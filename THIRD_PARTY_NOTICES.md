# Third-party software

These libraries are included in `web/vendor/`. Everything else in the app is this project's own code, including the icons and the 3D shapes.

| Software | Version | Files | Licence |
|---|---|---|---|
| [three.js](https://threejs.org) | r187 | `three/three.module.js`, `three/three.core.js`, `three/addons/` (OrbitControls, GLTFLoader, BufferGeometryUtils, SkeletonUtils) | MIT, copyright 2010-2026 three.js authors |
| [marked](https://github.com/markedjs/marked) | 18.4.2 | `marked.esm.js` | MIT, copyright 2018-2026 MarkedJS, 2011-2018 Christopher Jeffrey |

Optional, not included: [pypdf](https://github.com/py-pdf/pypdf) (BSD 3-Clause), installed from `requirements.txt` if you want text from uploaded PDFs.

## MIT licence, as it applies to both

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
