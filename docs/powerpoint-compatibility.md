# PowerPoint and PDF import compatibility

## Import pipeline
ChurchFlow accepts `.pptx` and `.pdf` files. PDFs are copied into the local presentation store. PPTX files are retained locally, speaker notes are extracted from OOXML notes-slide relationships, and the deck is converted to PDF using Microsoft PowerPoint automation when available or LibreOffice Impress as fallback. ChurchFlow renders PDF pages as slides.

Imported slides are page-backed content, not editable PowerPoint shape/text objects. Editing original slide objects, themes, masters, or individual text boxes is not supported by this import path.

## Compatibility matrix

| Content | Current support | Notes |
|---|---|---|
| PPTX slide order | Supported through converted PDF page order | Verify representative decks on Windows. |
| Text and fonts | Best-effort conversion | Font substitution and line wrapping may differ if fonts are unavailable or converters differ. |
| Images | Best-effort conversion | Embedded images are rendered into the converted page. |
| Tables and charts | Best-effort conversion | Visual output depends on the installed converter. |
| Speaker notes | Extracted from PPTX notes-slide XML | Notes are associated through slide relationships. |
| Transitions and animations | Not preserved as editable effects | Slides display as static converted pages. |
| Embedded audio/video | Not guaranteed | Media playback and animation timelines are not represented by PDF page rendering. |
| PDF input | Supported | PDF pages are rendered as slides. |
| Editable PowerPoint objects | Not supported | Import is PDF/page-backed. |

## Presenter and audience behavior
Presenter View has a separate preview selection. Previous/Next change the selected preview and update current/next canvases and speaker notes without publishing to audience displays. **Send selected live** explicitly copies the selected slide into live output and sends it to configured audience displays. Audience output remains controlled by ChurchFlow live presentation state and display routing.

## Validation status
Automated source-level checks verify the import bridge, conversion fallback, notes extraction, conversion error handling, presenter preview navigation, and explicit Send selected live action. These checks do not prove rendering fidelity for arbitrary files.

Representative Windows test decks are still required: one deck with custom fonts, high-resolution images, tables/charts, speaker notes, transitions, and embedded audio/video. Record Windows and converter versions, page count/order, visual differences, note mapping, and media/animation limitations. Do not close the physical/fixture acceptance task until those results are attached.
