/**
 * The entry of build/vnc.js (tools/esbuild.mjs, kind "lazy", format esm; docs/TOOL_TASKS.md §20): the compatible stream of a
 * desktop task, noVNC's RFB client (@novnc/novnc 1.7.0, MPL-2.0, pinned in package.json; its files are bundled unchanged; the
 * notice below is kept in the built file, and their source is the published package) behind the KasmVNC adapter
 * (src/adapters/stream/kasmvnc.ts). noVNC is an ES module with a top-level await (its check of the browser's H.264 decoder), so
 * this piece is built as a module and build/tools.js loads it with import() the first time a desktop task needs KasmVNC (or
 * Test my connection tries it), never on another page. It hands its client over as the module's default export and on
 * globalThis.__noemaVncPiece.
 */
/*! noVNC 1.7.0 (c) the noVNC authors (https://github.com/novnc/noVNC/blob/v1.7.0/AUTHORS), @license MPL-2.0
    (https://mozilla.org/MPL/2.0/); its source, unchanged: https://github.com/novnc/noVNC/tree/v1.7.0 and the npm package
    @novnc/novnc@1.7.0. Its vendor/pako, @license MIT:
    (The MIT License)

    Copyright (C) 2014-2016 by Vitaly Puzrin

    Permission is hereby granted, free of charge, to any person obtaining a copy
    of this software and associated documentation files (the "Software"), to deal
    in the Software without restriction, including without limitation the rights
    to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
    copies of the Software, and to permit persons to whom the Software is
    furnished to do so, subject to the following conditions:

    The above copyright notice and this permission notice shall be included in
    all copies or substantial portions of the Software.

    THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
    IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
    FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
    AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
    LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
    OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
    THE SOFTWARE. */
import RFB from '@novnc/novnc';
import { kasmvncClient, type RfbClass } from '../adapters/stream/kasmvnc.ts';
import type { StreamClient } from '../ports/stream.ts';

export const vncPiece: { readonly client: StreamClient } = Object.freeze({ client: kasmvncClient(RFB as RfbClass) });
(globalThis as { __noemaVncPiece?: typeof vncPiece }).__noemaVncPiece = vncPiece;
export default vncPiece;
