'use strict';
const fs=require('node:fs');
const app=fs.readFileSync('src/app.js','utf8');
const display=fs.readFileSync('display.html','utf8');
const problems=[];
if(!app.includes('video.dataset.churchflowSourceUrl !== activeBackground.url') && !app.includes('video.dataset.churchflowSourceUrl!==activeBackground.url')) problems.push('Background videos must use a stable source key.');
if(!app.includes('video.dataset.churchflowSourceUrl!==videoUrl')) problems.push('The frame pump must load a background video only when its source changes.');
if(!app.includes('createImageBitmap(frame)')||!app.includes("type:'renderVideoFrame',bitmap")) problems.push('Audience output must receive transferable decoded ImageBitmap frames.');
if(!app.includes('ndiFrameBusy')||!app.includes('publishNdiFrame(frame).catch')) problems.push('NDI publishing must not block the audience frame loop.');
if(!display.includes('data.bitmap')||!display.includes('bitmap.close?.()')||!display.includes('canvas.churchflow-output-frame')) problems.push('Audience windows must draw and release transferred bitmaps on a persistent canvas.');
if(app.includes('frame.toBlob((blob)')&&app.includes("'image/jpeg',0.94")) problems.push('The live frame loop must not JPEG-encode every frame.');
const callbackBlock=app.slice(app.indexOf("backgroundVideoFrameCallback=frameSource.requestVideoFrameCallback"),app.indexOf("return;",app.indexOf("backgroundVideoFrameCallback=frameSource.requestVideoFrameCallback")));
if(!callbackBlock.includes('scheduleNextFrame();') || callbackBlock.indexOf('scheduleNextFrame();') > callbackBlock.indexOf('renderFrame()') || callbackBlock.includes('.finally(()=>scheduleNextFrame())')) problems.push('The next decoded frame must be queued immediately so slow compositing cannot throttle video playback.');
const timerBlock=app.slice(app.indexOf("backgroundRefreshTimer=window.setTimeout"),app.indexOf("},33);",app.indexOf("backgroundRefreshTimer=window.setTimeout"))+6);
if(!timerBlock.includes('scheduleNextFrame();') || timerBlock.indexOf('scheduleNextFrame();') > timerBlock.indexOf('renderFrame()') || timerBlock.includes('.finally(()=>scheduleNextFrame())')) problems.push('Fallback frame scheduling must not wait for compositing to finish.');

if(!app.includes('function getOutputVideoSource(item)')||!app.includes("type: 'renderVideoSource'")||!app.includes("type: 'renderVideoOverlay'")||!display.includes('video.churchflow-live-video')||!display.includes('video.play().catch')) problems.push('Audience displays must decode video sources directly and composite only the transparent overlay, avoiding per-frame video re-encoding.');
if (!app.includes("type:'renderVideoOverlayFrame',bitmap") || !display.includes("data.type === 'renderVideoOverlayFrame'") || !display.includes("canvas.churchflow-video-overlay")) problems.push('Live camera overlays must be transferred as independent frames over persistent audience video sources.');
if (!app.includes('if((videoUrl||directVideoPlaying)&&cameraOverlay&&targets.length)')) problems.push('The audience frame pump must refresh camera overlays while a video source is decoded independently.');
const mainProcess=fs.readFileSync('main.js','utf8');
if((mainProcess.match(/backgroundThrottling:\s*false/g)||[]).length<2) problems.push('Operator and audience BrowserWindows must disable background throttling so media and frame callbacks continue while another app is focused.');
if(!app.includes("track.contentHint='motion'")) problems.push('Camera capture must request motion-oriented frame handling.');
if(!app.includes("ctx.imageSmoothingQuality='high'")) problems.push('Camera overlay compositing must use high-quality image smoothing.');
const presentationOutput = app.slice(app.indexOf("if (item?.type === 'presentation')"), app.indexOf("const isSong", app.indexOf("if (item?.type === 'presentation')")));
if (!presentationOutput.includes('const presentationBackground = getActiveBackground()') || !presentationOutput.includes('!skipVideoSource') || !presentationOutput.includes("getContext('2d', { alpha: true })")) problems.push('Imported presentation slides must composite over the current background without baking an opaque canvas behind the slide.');
if (app.includes("if (item?.type === 'presentation') return null;")) problems.push('Presentation output must not disable the active background video source.');
if (!presentationOutput.includes('ctx.drawImage(video, 0, 0, 1920, 1080)')) problems.push('The live presentation compositor must sample the active background video frame.');
if(problems.length){console.error(problems.join('\n'));process.exit(1);}
console.log('ChurchFlow smooth video rendering checks passed.');
