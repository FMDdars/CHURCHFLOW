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
if(!callbackBlock.includes(".finally(()=>scheduleNextFrame())")) problems.push('The next decoded video frame must be scheduled only after the current output render completes.');
const timerBlock=app.slice(app.indexOf("backgroundRefreshTimer=window.setTimeout"),app.indexOf("},33);",app.indexOf("backgroundRefreshTimer=window.setTimeout"))+6);
if(!timerBlock.includes(".finally(()=>scheduleNextFrame())")) problems.push('Fallback video frames must be serialized with the current output render.');
if(problems.length){console.error(problems.join('\n'));process.exit(1);}
console.log('ChurchFlow smooth video rendering checks passed.');
