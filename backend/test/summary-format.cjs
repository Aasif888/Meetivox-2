// Validates the summary contract and provider request without external AI calls.
const assert = require('node:assert/strict'), path = require('node:path');
require('ts-node').register({transpileOnly:true,project:path.join(__dirname,'../tsconfig.json')});
const {parseSummary, SummaryProvider} = require('../src/recaps/summary-provider');
const segments = [{start:7,end:12,text:'We discussed analog electronics and assigned a CMOS op-amp exercise.',speaker:0,confidence:1}];
const legacy = {overview:[{text:'Discussed analog electronics.',source:0}],decisions:[],actions:[{text:'Design a CMOS op-amp.',source:0}]};
const headline = 'Discussion on analog electronics and a CMOS op-amp assignment.';
const invalid = error => error.code === 'INVALID_RESPONSE';
async function main() {
  assert.equal(parseSummary(legacy,segments).headline,undefined);
  assert.equal(parseSummary({...legacy,headline:`  ${headline}\n `},segments).headline,headline);
  assert.equal(parseSummary({...legacy,headline:'एनालॉग इलेक्ट्रॉनिक्स और अगला अभ्यास'},segments).headline,'एनालॉग इलेक्ट्रॉनिक्स और अगला अभ्यास');
  for (const value of ['', ' ', null, {}, 'x'.repeat(241)]) assert.throws(()=>parseSummary({...legacy,headline:value},segments),invalid);
  assert.throws(()=>parseSummary({...legacy,overview:[{text:'Unsupported claim',source:99}],headline},segments),invalid);
  const previousFetch=global.fetch;
  Object.assign(process.env,{GEMINI_API_KEY:'fixture-only',GEMINI_MODEL:'gemini-fixture',AI_SUMMARIES_ENABLED:'true'});
  let output={...legacy,headline};
  global.fetch=async (_url,options)=>{
    const body=JSON.parse(options.body);
    assert.ok(body.generationConfig.responseSchema.required.includes('headline'));
    assert.equal(body.generationConfig.responseSchema.properties.headline.type,'STRING');
    assert.match(body.systemInstruction.parts[0].text,/main discussion|main.*outcome|specific sentence/);
    return new Response(JSON.stringify({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(output)}]}}]}),{headers:{'Content-Type':'application/json'}});
  };
  try {
    const provider=new SummaryProvider();
    assert.equal((await provider.summarize(segments)).headline,headline);
    output=legacy;
    await assert.rejects(provider.summarize(segments),invalid);
  } finally {global.fetch=previousFetch;}
  console.log('PASS topic headline generation contract, multilingual/legacy content, length/type validation, and source references');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
