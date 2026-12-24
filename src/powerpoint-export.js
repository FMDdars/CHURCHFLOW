'use strict';
const AdmZip = require('adm-zip');
const esc = (value) => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
const DESIGN_PRESETS = Object.freeze({
  midnight: Object.freeze({ background: '101B35', title: 'FFFFFF', body: 'E8EEF8', accent: '48D6C5', muted: '91A4C4', secondary: '6C8CF5' }),
  light: Object.freeze({ background: 'F4F7FB', title: '172033', body: '344054', accent: '2563EB', muted: '667085', secondary: '7C3AED' }),
  royal: Object.freeze({ background: '10132B', title: 'FFFFFF', body: 'E8EAF6', accent: 'B69CFF', muted: 'A9B3D0', secondary: '5B8DEF' }),
  warm: Object.freeze({ background: '2B1D1A', title: 'FFF7ED', body: 'FDEBD0', accent: 'F59E0B', muted: 'D6BFA7', secondary: 'EA6A47' }),
  forest: Object.freeze({ background: '10251F', title: 'F2FFF8', body: 'D6EEE3', accent: '65D6A6', muted: 'A6C9B9', secondary: '7EB5D8' })
});
function resolveDesign(value) {
  const input = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  if (Object.keys(input).some((key) => key !== 'theme')) throw new Error('PowerPoint design contains unsupported options.');
  const theme = input.theme || 'midnight';
  if (!Object.prototype.hasOwnProperty.call(DESIGN_PRESETS, theme)) throw new Error('Choose a supported ChurchFlow PowerPoint theme.');
  return Object.freeze({ theme, ...DESIGN_PRESETS[theme] });
}

function textShape({ id, name, x, y, width, height, text, size, fill = 'FFFFFF', bold = false, align = 'l' }) {
  const paragraphs = String(text || '').split(/\r?\n/).slice(0, 24).map((line) =>
    `<a:p><a:pPr algn="${align}" marL="0" indent="0"><a:buNone/></a:pPr><a:r><a:rPr lang="en-US" sz="${size}" b="${bold ? 1 : 0}" dirty="0"><a:solidFill><a:srgbClr val="${fill}"/></a:solidFill><a:latin typeface="Aptos"/></a:rPr><a:t xml:space="preserve">${esc(line)}</a:t></a:r><a:endParaRPr lang="en-US" sz="${size}"/></a:p>`).join('');
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${esc(name)}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${width}" cy="${height}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></p:spPr><p:txBody><a:bodyPr wrap="square" anchor="ctr"><a:spAutoFit/></a:bodyPr><a:lstStyle/>${paragraphs}</p:txBody></p:sp>`;
}

function slideXml(title, body, index, cover = false, design) {
  // Keep transitions native to PowerPoint so they remain editable in Slide Show.
  const transitions = ['fade', 'push', 'wipe', 'cover'];
  const transition = transitions[index % transitions.length];
  const transitionXml = transition === 'fade'
    ? '<p:transition spd="med" advClick="1"><p:fade/></p:transition>'
    : transition === 'push'
      ? '<p:transition spd="med" advClick="1"><p:push dir="l"/></p:transition>'
      : transition === 'wipe'
        ? '<p:transition spd="med" advClick="1"><p:wipe dir="r"/></p:transition>'
        : '<p:transition spd="med" advClick="1"><p:cover dir="u"/></p:transition>';
  const shapes = cover
    ? textShape({ id: 2, name: 'Presentation title', x: 914400, y: 1450000, width: 10363200, height: 1900000, text: title, size: 3600, fill: design.title, bold: true, align: 'ctr' })
      + textShape({ id: 3, name: 'Created with ChurchFlow', x: 1800000, y: 3650000, width: 8500000, height: 600000, text: 'WORSHIP PRESENTATION  ·  CHURCHFLOW', size: 1400, fill: design.accent, bold: true, align: 'ctr' })
    : textShape({ id: 2, name: 'Slide heading', x: 760000, y: 430000, width: 10600000, height: 1050000, text: title, size: 2800, fill: design.title, bold: true })
      + `<p:sp><p:nvSpPr><p:cNvPr id="3" name="Accent rule"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="760000" y="1500000"/><a:ext cx="1600000" cy="42000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="${design.accent}"/></a:solidFill><a:ln><a:noFill/></a:ln></p:spPr></p:sp>`
      + textShape({ id: 4, name: 'Slide content', x: 800000, y: 1850000, width: 10400000, height: 4300000, text: body, size: 2100, fill: design.body })
      + textShape({ id: 5, name: 'Slide number', x: 10500000, y: 6250000, width: 600000, height: 300000, text: String(index), size: 1000, fill: design.muted, align: 'r' });
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="${design.background}"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>${shapes}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>${transitionXml}</p:sld>`;
}

function createPowerPointBuffer(request) {
  const title = String(request?.title || '').trim();
  const slides = request?.slides;
  const design = resolveDesign(request?.design);
  if (!title || title.length > 100) throw new Error('PowerPoint title must contain 1–100 characters.');
  if (!Array.isArray(slides) || slides.length < 1 || slides.length > 12) throw new Error('A PowerPoint presentation must contain 1–12 content slides.');
  const cleanSlides = slides.map((slide) => {
    const heading = String(slide?.title || '').trim();
    const body = String(slide?.body || '').trim();
    if (!heading || heading.length > 100 || !body || body.length > 700) throw new Error('Each PowerPoint slide needs a title (up to 100 characters) and original body text (up to 700 characters).');
    return { title: heading, body };
  });
  const zip = new AdmZip();
  const add = (name, content) => zip.addFile(name, Buffer.from(content, 'utf8'));
  const count = cleanSlides.length + 1;
  const slideOverrides = Array.from({ length: count }, (_, i) => `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`).join('');
  add('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>${slideOverrides}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`);
  add('_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>`);
  const ids = Array.from({ length: count }, (_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 2}"/>`).join('');
  const rels = [`<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>`, ...Array.from({ length: count }, (_, i) => `<Relationship Id="rId${i + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${i + 1}.xml"/>`)].join('');
  add('ppt/presentation.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${ids}</p:sldIdLst><p:sldSz cx="12192000" cy="6858000" type="wide"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`);
  add('ppt/_rels/presentation.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}</Relationships>`);
  add('ppt/slideMasters/slideMaster1.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld><p:clrMap accent1="48D6C5" accent2="6C8CF5" accent3="F0B35A" accent4="FFFFFF" accent5="91A4C4" accent6="101B35" bg1="FFFFFF" bg2="101B35" tx1="101B35" tx2="FFFFFF" hlink="6C8CF5" folHlink="91A4C4"/><p:sldLayoutIdLst><p:sldLayoutId id="1" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>`);
  add('ppt/slideMasters/_rels/slideMaster1.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/></Relationships>`);
  add('ppt/slideLayouts/slideLayout1.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="blank" preserve="1"><p:cSld name="Blank"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`);
  add('ppt/slideLayouts/_rels/slideLayout1.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/></Relationships>`);
  add('ppt/theme/theme1.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="ChurchFlow"><a:themeElements><a:clrScheme name="ChurchFlow"><a:dk1><a:srgbClr val="${design.background}"/></a:dk1><a:lt1><a:srgbClr val="${design.title}"/></a:lt1><a:dk2><a:srgbClr val="${design.muted}"/></a:dk2><a:lt2><a:srgbClr val="${design.body}"/></a:lt2><a:accent1><a:srgbClr val="${design.accent}"/></a:accent1><a:accent2><a:srgbClr val="${design.secondary}"/></a:accent2><a:accent3><a:srgbClr val="${design.muted}"/></a:accent3><a:accent4><a:srgbClr val="${design.title}"/></a:accent4><a:accent5><a:srgbClr val="${design.muted}"/></a:accent5><a:accent6><a:srgbClr val="${design.background}"/></a:accent6><a:hlink><a:srgbClr val="${design.secondary}"/></a:hlink><a:folHlink><a:srgbClr val="${design.muted}"/></a:folHlink></a:clrScheme><a:fontScheme name="ChurchFlow"><a:majorFont><a:latin typeface="Aptos Display"/></a:majorFont><a:minorFont><a:latin typeface="Aptos"/></a:minorFont></a:fontScheme><a:fmtScheme name="ChurchFlow"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`);ts></a:theme>`);nts></a:theme>`);/a:theme>`);/a:theme>`);/a:theme>`);ts></a:theme>`);</a:theme>`);a:theme>`);/a:theme>`);/a:theme>`);nts></a:theme>`);`);
  add('ppt/slides/slide1.xml', slideXml(title, '', 0, true, design));
  add('ppt/slides/_rels/slide1.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/></Relationships>`);
  cleanSlides.forEach((slide, index) => {
    const number = index + 2;
    add(`ppt/slides/slide${number}.xml`, slideXml(slide.title, slide.body, index + 1, false, design));
    add(`ppt/slides/_rels/slide${number}.xml.rels`, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/></Relationships>`);
  });
  const timestamp = new Date().toISOString();
  add('docProps/core.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(title)}</dc:title><dc:creator>ChurchFlow AI</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${timestamp}</dcterms:created></cp:coreProperties>`);
  add('docProps/app.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>ChurchFlow</Application><PresentationFormat>On-screen Show (16:9)</PresentationFormat><Slides>${count}</Slides></Properties>`);
  return zip.toBuffer();
}
module.exports = Object.freeze({ createPowerPointBuffer });
