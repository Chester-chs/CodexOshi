const zlib=require('node:zlib');
const {pipeline}=require('node:stream/promises');
const CHUNK_BYTES=256*1024,MAX_DECODED_BYTES=16*1024**3;
const MIN_BUDGET=128*1024**2,MAX_EXPANSION=256;

// Data errors stick to an unchanged archive. Never persist a transient I/O,
// native allocation or decoder-availability failure as damaged content.
class ArchiveError extends Error {}
const DATA_ERRORS=new Set([
  'ZSTD_error_prefix_unknown','ZSTD_error_frameParameter_unsupported','ZSTD_error_frameParameter_windowTooLarge',
  'ZSTD_error_corruption_detected','ZSTD_error_checksum_wrong','ZSTD_error_literals_headerWrong',
  'ZSTD_error_dictionary_corrupted','ZSTD_error_dictionary_wrong','ZSTD_error_srcSize_wrong',
  'ZSTD_error_tableLog_tooLarge','ZSTD_error_maxSymbolValue_tooLarge','ZSTD_error_maxSymbolValue_tooSmall'
]);
const isArchiveError=error=>error instanceof ArchiveError||DATA_ERRORS.has(error?.code);

// Node 24 can silently accept a truncated last block and stop at the first
// frame in a multi-frame write. Feed complete blocks, never crossing a frame
// boundary in one write. The native decoder handles the actual decompression,
// content size and checksum. See RFC 8878 sections 3.1.1 and 3.1.2.
async function* zstdBlocks(fd,size,onRead){
  let input=Buffer.alloc(0),position=0,frames=0;
  async function ensure(count){
    if(input.length>=count)return;
    const available=input.length+size-position;
    if(count>available)throw new ArchiveError('truncated-session-frame');
    const buffer=Buffer.allocUnsafe(Math.min(available,CHUNK_BYTES));
    let length=input.copy(buffer);
    while(length<count){
      const {bytesRead}=await fd.read(buffer,length,buffer.length-length,position);
      if(!bytesRead)throw Error('short-session-read');
      length+=bytesRead;position+=bytesRead;onRead?.(bytesRead);
    }
    input=buffer.subarray(0,length);
  }
  while(input.length||position<size){
    await ensure(5);
    const magic=input.readUInt32LE(0);
    if(magic>=0x184d2a50&&magic<=0x184d2a5f){
      await ensure(8);
      const skip=8+input.readUInt32LE(4);
      if(skip>input.length+size-position)throw new ArchiveError('truncated-session-frame');
      position+=Math.max(0,skip-input.length);input=input.subarray(skip);continue;
    }
    if(magic!==0xfd2fb528)throw new ArchiveError('invalid-session-frame');
    const descriptor=input[4],single=Boolean(descriptor&32);
    const dictBytes=[0,1,2,4][descriptor&3],sizeBytes=[single?1:0,2,4,8][descriptor>>6];
    let header=5+(single?0:1)+dictBytes+sizeBytes;
    for(;;){
      await ensure(header+3);
      const block=input.readUIntLE(header,3),last=Boolean(block&1),type=(block>>1)&3,length=block>>3;
      if(type===3||length>128*1024)throw new ArchiveError('invalid-session-block');
      const end=header+3+(type===1?1:length)+(last&&(descriptor&4)?4:0);
      await ensure(end);
      yield input.subarray(0,end);
      input=input.subarray(end);header=0;
      if(last)break;
    }
    frames++;
  }
  if(!frames)throw new ArchiveError('missing-session-frame');
}

// The caller owns the read-only FileHandle. No decompressed file or complete
// session buffer is created. Await each callback to propagate backpressure.
async function readZstd(fd,size,onChunk,{onRead,maxOutputBytes=MAX_DECODED_BYTES}={}){
  const windowParam=zlib.constants.ZSTD_d_windowLogMax;
  if(typeof zlib.createZstdDecompress!=='function'||!Number.isInteger(windowParam))throw Error('zstd-unavailable');
  if(!Number.isSafeInteger(size)||size<=0)throw new ArchiveError('invalid-session-size');
  if(!Number.isSafeInteger(maxOutputBytes)||maxOutputBytes<=0)throw Error('invalid-output-limit');
  const decoder=zlib.createZstdDecompress({chunkSize:CHUNK_BYTES,params:{[windowParam]:26}}); // 64 MiB window
  let decoded=0;
  await pipeline(zstdBlocks(fd,size,onRead),decoder,async chunks=>{
    for await(const chunk of chunks){
      decoded+=chunk.length;
      // Use actual compressed bytes processed, not the advertised file size:
      // trailing padding or skippable metadata must not inflate the budget.
      const budget=Math.max(MIN_BUDGET,decoder.bytesWritten*MAX_EXPANSION);
      if(decoded>Math.min(MAX_DECODED_BYTES,maxOutputBytes,budget))throw new ArchiveError('session-output-limit');
      await onChunk(chunk);
    }
  });
}
module.exports={readZstd,ArchiveError,isArchiveError};
