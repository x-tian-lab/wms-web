// UTF-8 decoding is done by the caller in streaming mode. Retain incomplete frames.
export function createSseParser(onEvent){
  let pending='';
  return (text)=>{
    pending+=text;
    let match;
    while((match=/\r?\n\r?\n/.exec(pending))){
      const frame=pending.slice(0,match.index);pending=pending.slice(match.index+match[0].length);
      const data=frame.split(/\r?\n/).filter(x=>x.startsWith('data:')).map(x=>x.slice(5).trimStart()).join('\n');
      if(data) onEvent(JSON.parse(data));
    }
  };
}
