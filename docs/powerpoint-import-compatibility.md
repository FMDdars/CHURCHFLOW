# PowerPoint and PDF import compatibility

This document describes the import path currently implemented in ChurchFlow. It is an implementation/acceptance matrix, not a claim that every Microsoft PowerPoint feature renders identically.

## Import pipeline

| Input | Conversion path | What ChurchFlow retains |
|---|---|---|
| PDF | Copies the selected PDF into the presentation's app data folder | The original PDF is used for slide rendering |
| PPTX on Windows with Microsoft PowerPoint automation available | Opens the original presentation read-only and exports a PDF | Original `.pptx`, rendered `slides.pdf`, and speaker notes extracted from the PPTX package |
| PPTX when native PowerPoint conversion is unavailable or fails | LibreOffice Impress headless PDF export | Original `.pptx`, rendered `slides.pdf`, and speaker notes extracted from the PPTX package |

ChurchFlow renders the PDF pages as slide canvases. Imported PowerPoint objects are therefore not editable as native text boxes, shapes, or image objects inside ChurchFlow. To edit the source deck, edit the original PowerPoint file and import it again.

## Feature compatibility

| PowerPoint feature | Current support | Notes / acceptance requirement |
|---|---|---|
| Slide order and page navigation | Supported through PDF page order | Verify first, middle, and final slide against the source deck |
| Text, shapes, images, tables | Rendered as part of converted slide pages | Exact layout depends on the converter and installed fonts |
| Speaker notes | Extracted from PPTX package and displayed in Presenter View | Notes are not available from a PDF-only import; verify note-to-slide mapping on representative decks |
| Current and next slide preview | Supported in Presenter View | Current/next canvases are rendered from the converted PDF |
| Presenter navigation | Supported | Previous/Next controls move the selected slide; if that presentation is live, navigation updates audience output |
| Separate presenter and audience state | Supported by implementation | Opening Presenter View is read-only; selecting another library item does not replace a live presentation; only “Send selected live” replaces the audience presentation |
| Native object editing after import | Not supported | Import is a rendered-page workflow, not a PPTX object editor |
| Animations and transitions | Not guaranteed | PDF conversion exports static pages; animation sequences and timing are not represented as editable playback |
| Embedded audio/video | Not guaranteed | Media playback and synchronization are not part of the PDF-page rendering path |
| Fonts and advanced layout | Best effort | Missing fonts, PowerPoint/LibreOffice differences, SmartArt, charts, effects, and unusual layout features can render differently |
| Password-protected, damaged, or unsupported PPTX files | Not guaranteed | Import reports a conversion error; test with a representative file and installed converter |

## Acceptance test matrix

Before calling PowerPoint import production-accepted on a target Windows machine, run a representative deck containing:

1. A title slide and a text-heavy slide.
2. Images, shapes, and a table.
3. A chart or SmartArt graphic.
4. At least two slides with speaker notes.
5. A custom font not guaranteed to be installed.
6. A slide with embedded audio or video, if the source deck uses it.
7. A transition or animation, if the source deck uses it.

For each deck, compare the source in Microsoft PowerPoint with the imported ChurchFlow pages. Record the Windows version, PowerPoint/LibreOffice version and availability, installed fonts, page count, notes mapping, and any visual or media differences.

Also verify presenter/audience separation during a live rehearsal:

- Send a presentation live.
- Open Presenter View and confirm the audience output does not change.
- Move between slides and confirm current/next previews and notes.
- Select a different library item while the presentation is live; Presenter View should continue following the live presentation.
- Use “Send selected live” only when intentionally replacing the audience presentation.

## Automated checks

`npm run check` runs `scripts/check-powerpoint-import.cjs`, which guards the import bridge, supported file types, converter discovery and fallback, source/PDF retention, notes extraction, Presenter View controls, live/preview labels, and the explicit action boundary between presenter preview and audience output.

Automated source checks do not replace visual comparison of real PPTX fixtures or a physical live-output rehearsal. Those results must be recorded separately before closing the acceptance issue.
