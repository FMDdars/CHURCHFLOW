'use strict';

const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const display = fs.readFileSync(path.join(root, 'display.html'), 'utf8');
const app = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');
const remoteHtml = fs.readFileSync(path.join(root, 'website/remote-controller.html'), 'utf8');
const remoteJs = fs.readFileSync(path.join(root, 'website/remote-controller.js'), 'utf8');

const required = [
  ['fade transition styling', /transition-fade/.test(display)],
  ['left and right slide transitions', /transition-slide-left/.test(display) && /transition-slide-right/.test(display)],
  ['zoom transition styling', /transition-zoom/.test(display)],
  ['reduced-motion support', /prefers-reduced-motion:\s*reduce/.test(display) && /matchMedia\('\(prefers-reduced-motion: reduce\)'\)/.test(display)],
  ['transition allowlist', /\['fade', 'slide-left', 'slide-right', 'zoom'\]\.includes\(data\.transition\)/.test(display)],
  ['display synchronization uses route-change transitions', /\.\.\.\(transition \|\| \{\}\)/.test(app) && /getDisplayTransition\(display, routeKey\)/.test(app)],
  ['blank output clears prior frames', /data\.blank[\s\S]{0,400}querySelectorAll\('body > img'\)/.test(display) && display.includes("querySelector('body > video.churchflow-live-video')?.remove()") && display.includes("querySelector('body > canvas.churchflow-video-overlay')?.remove()")],
  ['transition preferences persisted', /transitionDuration/.test(app)],
  ['per-display transition override', /__churchflowTransition/.test(app) && /transitionSelect/.test(app)],
  ['global transition updates every inheriting display', /filter\(\(display\) => !display\.closed && !display\.__churchflowTransition\)/.test(app)],
  ['duration clamped before display animation', /Math\.max\(100, Math\.min\(1200, Number\(data\.transitionDuration\)/.test(display)],
  ['outgoing frame uses selected duration', /oldImage\.style\.transitionDuration = duration \+ 'ms'/.test(display) && /duration \+ 20/.test(display)],
  ['transition controls available in settings', /id="slideTransition"/.test(fs.readFileSync(path.join(root, 'index.html'), 'utf8')) && /id="slideTransitionDuration"/.test(fs.readFileSync(path.join(root, 'index.html'), 'utf8'))],
  ['incoming frame is decoded before previous slide is removed', /image\.decode\(\)\.then\(revealDecodedFrame\)/.test(display) && /ChurchFlow could not decode the incoming audience slide; keeping the previous frame visible/.test(display)],
  ['stale remote slide decodes cannot replace newer output', /__churchflowRenderRequest/.test(display) && /renderToken !== window\.__churchflowRenderRequest/.test(display)],
  ['internet controller has grouped service, editor, search and output panels', /Service, slides and library/.test(remoteHtml) && /Song editor and typography/.test(remoteHtml) && /Find lyrics online/.test(remoteHtml) && /Output and connected devices/.test(remoteHtml)],
  ['remote commands are serialized through a queue', /let commandQueue=Promise\.resolve\(\)/.test(remoteJs) && /commandQueue=commandQueue\.then\(run,run\)/.test(remoteJs)],
  ['remote polling does not overwrite active edits', /!songForm\.contains\(document\.activeElement\)&&!document\.querySelector\("\.remote-output-settings"\)\?\.contains\(document\.activeElement\)/.test(remoteJs)]
];
const failures = required.filter(([, passed]) => !passed).map(([name]) => name);
if (failures.length) {
  console.error('Slide transition checks failed:', failures.join(', '));
  process.exitCode = 1;
} else {
  console.log('Slide transition checks passed.');
}
