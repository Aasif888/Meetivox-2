// Real local Silero inference + FFmpeg. No provider calls or microphone access.
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),os=require('node:os');
const {execFileSync}=require('node:child_process');
const {createServer}=require('node:http');
require('ts-node').register({transpileOnly:true,project:path.join(__dirname,'../tsconfig.json')});
const {LocalSpeechDetector}=require('../src/transcription/local-speech-detector');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'meetivox-vad-tests-'));
const ffmpeg=process.env.FFMPEG_PATH||'ffmpeg';
const source=name=>path.join(__dirname,'fixtures',name+'.wav');
function make(name,args){const file=path.join(root,name+'.wav');execFileSync(ffmpeg,['-y','-v','error',...args,file],{windowsHide:true});return file;}
const wavDuration=file=>{
 // FFprobe supports the fixtures and also tests the real decoded duration check.
 const probe=process.env.FFPROBE_PATH||'ffprobe';
 return Number(execFileSync(probe,['-v','error','-show_entries','format=duration','-of','csv=p=0',file],{windowsHide:true}).toString().trim());
};
(async()=>{
 const vad=new LocalSpeechDetector();
 const fixtures=[
  ['silent',make('silent',['-f','lavfi','-i','anullsrc=r=16000:cl=mono','-t','3']),false],
  ...Array.from({length:8},(_,i)=>[
   `background noise ${i+1}`,
   make(`noise${i}`,['-f','lavfi','-i',`anoisesrc=d=5:c=${i%2?'white':'pink'}:a=0.03:r=16000:s=${i+10}`]),false,
  ]),
  ['short answer',source('short'),true],
  ['conversation',source('conversation'),true],
  ['quiet conversation',make('quiet',['-i',source('conversation'),'-af','volume=0.005']),true],
  ['late speech',make('late',['-i',source('short'),'-af','adelay=10000:all=1']),true],
  ['overlapping voices',make('overlap',['-i',source('conversation'),'-i',source('short'),'-filter_complex','[0:a][1:a]amix=inputs=2:normalize=1']),true],
 ];
 for(const [name,file,expected] of fixtures){assert.equal(await vad.detectFile(file,wavDuration(file),AbortSignal.timeout(60000)),expected,name);console.log('PASS '+name);}
 const broken=path.join(root,'broken.wav');fs.writeFileSync(broken,'bad audio');
 await assert.rejects(vad.detectFile(broken,3,AbortSignal.timeout(60000)),e=>e.code==='INVALID_AUDIO');
 await assert.rejects(vad.detectFile(source('short'),60,AbortSignal.timeout(60000)),e=>e.code==='INVALID_AUDIO');
 console.log('PASS corrupt/truncated-duration audio is an error, never silence');
 const bytes=fs.readFileSync(fixtures[0][1]);let status=200;
 const server=createServer((_req,res)=>{res.writeHead(status);res.end(bytes);});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
  const url=`http://127.0.0.1:${server.address().port}/audio`;
  const temporary=()=>new Set(fs.readdirSync(os.tmpdir()).filter(n=>/^meetivox-vad-[A-Za-z0-9]+$/.test(n)));
  const before=temporary();
  assert.equal(await vad.detect(url,bytes.length,3),false);
  await assert.rejects(vad.detect(url,bytes.length+1,3),e=>e.code==='STORAGE_UNAVAILABLE');
  status=503;await assert.rejects(vad.detect(url,bytes.length,3),e=>e.code==='STORAGE_UNAVAILABLE');
  status=200;await assert.rejects(vad.detect(url,bytes.length,3,AbortSignal.abort()),e=>e.code==='INTERRUPTED');
  assert.deepEqual(temporary(),before);assert.equal(process.env.ORT_DISABLE_TELEMETRY,'1');
  console.log('PASS verified local download, size mismatch, storage errors, abort cleanup and telemetry opt-out');
 }finally{await new Promise(resolve=>server.close(resolve));}
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{
 const resolved=fs.realpathSync(root);assert.equal(path.dirname(resolved),fs.realpathSync(os.tmpdir()));assert.ok(path.basename(resolved).startsWith('meetivox-vad-tests-'));fs.rmSync(resolved,{recursive:true});
});
