// Durations stay on the device. Reopening the library keeps the first observation.
const result={};
let boot=performance.now(),selected=0;
export function beginLibrary(){boot=performance.now();selected=0;for(const key of Object.keys(result))delete result[key];}
export function markLibrary(key){if(result[key]==null)result[key]=Math.round(performance.now()-boot);}
export function beginPlayback(){selected=performance.now();delete result.frame;}
export function firstFrame(){if(selected&&result.frame==null)result.frame=Math.round(performance.now()-selected);}
export const readTimes=()=>Object.entries({row:'İlk satır',art:'İlk afiş',frame:'Seçimden ilk kareye'})
  .map(([key,label])=>label+' · '+(result[key]==null?'ölçülmedi':result[key]+' ms')).join('\n');
