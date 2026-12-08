# Import fixtures

## `goodnotes-shapes.notes`

Real Goodnotes data, cut byte for byte: the header and body records of the ten
strokes with shape geometry (field 9) in two Goodnotes notebooks published as
examples with [Document Parser for GoodNotes](https://github.com/Kaih1825/parser-for-goodnotes)
(`assets/ex1.goodnotes` and `assets/ex3.goodnotes`, commit `ca169c8`), in
their order, as a `notes/<page>` stream. Nothing in them was changed.

What Goodnotes drew of them is in the same repository (`assets/ex1.jpg`, the
row of small purple shapes; `assets/ex3.jpg`, the line, the arc and the green
highlighter line). The tests' expected positions, sizes and turns were checked
against those pictures (2026-12-08, FineNotes#442).

Those files are under the MIT License:

> Copyright (c) 2025 Document Parser for GoodNotes contributors
>
> Permission is hereby granted, free of charge, to any person obtaining a copy
> of this software and associated documentation files (the "Software"), to deal
> in the Software without restriction, including without limitation the rights
> to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
> copies of the Software, and to permit persons to whom the Software is
> furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all
> copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
> IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
> FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
> AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
> LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
> OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
> SOFTWARE.
